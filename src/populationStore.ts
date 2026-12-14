import {populationLimit, species, validResidentNumber, type Species} from './species'
import {highestObservedNumber} from './observationJournal'

export {populationLimit}
export type Resident={kind:Species, number:number}
export type PopulationEdit={kind:Species, delta:1|-1, selected?:number}
export class InvalidPopulationError extends Error {}
export class PopulationNumberLimitError extends Error {}
export type PopulationOperation=PopulationEdit|'recover'
type Population={residents:Resident[], lastNumber:number}

const initialKinds:Species[]=['blue','blue','blue','dancer','leaf','dragon','anna','exoptata','verconis']

function validResidents(value:unknown):value is Resident[] {
  if (!Array.isArray(value) || value.length>populationLimit) return false
  const seen=new Set<number>()
  for (const resident of value) {
    if (typeof resident?.kind!=='string' || !Object.hasOwn(species,resident.kind) ||
        !validResidentNumber(resident.number) || seen.has(resident.number)) return false
    seen.add(resident.number)
  }
  return true
}

function validPopulation(value:unknown):value is Population {
  if (!value || typeof value!=='object' || !('residents' in value) || !('lastNumber' in value)) return false
  const {residents,lastNumber}=value
  // A saved counter must leave room for one more valid ID on the next read.
  return validResidents(residents) && validResidentNumber(lastNumber,1) &&
    residents.every(resident=>resident.number<=lastNumber)
}

export function defaultResidents():Resident[] {
  return initialKinds.map((kind,index)=>({kind,number:index+1}))
}

function highestUsableNumber(value:unknown) {
  let highest=0
  if (Array.isArray(value)) {
    for (const resident of value) {
      if (validResidentNumber(resident?.number,populationLimit)) highest=Math.max(highest,resident.number)
    }
  }
  return highest
}

function readLegacy(recover=false) {
  const raw=localStorage.getItem('umiushi-population-v1')
  if (raw===null) return {residents:defaultResidents(),lastNumber:initialKinds.length}
  let saved:unknown
  try { saved=JSON.parse(raw) } catch { /* Preserve even a truncated record for recovery. */ }
  const lastNumber=Math.max(initialKinds.length,highestUsableNumber(saved))
  if (validResidents(saved) && saved.every(({number})=>validResidentNumber(number,populationLimit))) {
    return {residents:saved,lastNumber}
  }
  if (!recover) throw new InvalidPopulationError()
  return {residents:[],lastNumber,backup:raw}
}

export function initialResidents():Resident[] {
  // Only the read-only scene may fall back when storage is inaccessible.
  try { return readLegacy().residents } catch { return defaultResidents() }
}

function applyEdit(state:Population,{kind,delta,selected}:PopulationEdit) {
  if (delta===1) {
    if (state.residents.length>=populationLimit) return false
    state.residents.push({kind,number:++state.lastNumber})
  } else {
    const matches=state.residents.filter(resident=>resident.kind===kind).reverse()
    const removed=matches.find(resident=>resident.number!==selected) ?? matches[0]
    if (!removed) return false
    state.residents.splice(state.residents.indexOf(removed),1)
  }
  return true
}

// IndexedDB serializes read/write transactions on this store across tabs.
function transact(db:IDBDatabase,edit?:PopulationOperation,seed?:Population,legacyBackup?:string) {
  return new Promise<Population|undefined>((resolve,reject)=>{
    const tx=db.transaction('population',edit ? 'readwrite' : 'readonly')
    const store=tx.objectStore('population')
    // A stored undefined value is invalid too. Only a missing key should trigger migration.
    const read=store.openCursor('tank')
    let state:Population|undefined
    read.onsuccess=()=>{
      const cursor=read.result
      const saved=cursor?.value
      const repair=cursor && !validPopulation(saved)
      if (repair) {
        if (edit!=='recover' || !seed) {
          reject(new InvalidPopulationError())
          return
        }
        // Back up and replace in one transaction. Another tab may already have repaired it.
        if (validResidentNumber(saved?.lastNumber,populationLimit)) seed.lastNumber=Math.max(seed.lastNumber,saved.lastNumber)
        seed.lastNumber=Math.max(seed.lastNumber,highestUsableNumber(saved?.residents))
        state=seed
      } else {
        state=saved ?? seed
      }
      if (!state) return
      if (edit==='recover' && (repair || !cursor)) {
        // Allocate only after reading the latest record under the write lock.
        state.residents=defaultResidents()
        for (const resident of state.residents) resident.number=++state.lastNumber
      }
      const changed=edit && edit!=='recover' && applyEdit(state,edit)
      if (!validPopulation(state)) {
        reject(new PopulationNumberLimitError())
        return
      }
      if (repair) store.add(saved,['backup',Date.now()])
      else if (!cursor && legacyBackup!==undefined) store.add(legacyBackup,['backup',Date.now()])
      if (changed || repair || !cursor) store.put(state,'tank')
    }
    tx.oncomplete=()=>resolve(state)
    tx.onabort=()=>reject(tx.error)
  })
}

export async function readPopulation(edit?:PopulationOperation,onLegacyRead?:()=>void):Promise<Resident[]> {
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open('umiushi-population',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('population')
    open.onsuccess=()=>resolve(open.result)
    open.onerror=()=>reject(open.error)
  })
  try {
    let state=edit==='recover' ? undefined : await transact(db,edit)
    if (!state) {
      const {residents,lastNumber,backup}=readLegacy(edit==='recover')
      // Viewing a legacy tank doesn't allocate IDs or require reading its journal.
      if (!edit) return residents
      // Older rosters only kept living animals. Their journal may still identify removed ones.
      onLegacyRead?.()
      const highest=Math.max(lastNumber,await highestObservedNumber())
      state=await transact(db,edit,{residents,lastNumber:highest},backup)
    }
    return state!.residents
  } finally {
    db.close()
  }
}
