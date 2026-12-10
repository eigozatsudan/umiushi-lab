import {populationLimit, species, type Species} from './species'
import {highestObservedNumber} from './observationJournal'

export {populationLimit}
export type Resident={kind:Species, number:number}
export type PopulationEdit={kind:Species, delta:1|-1, selected?:number}
type Population={residents:Resident[], lastNumber:number}

const initialKinds:Species[]=['blue','blue','blue','dancer','leaf','dragon','anna','exoptata','verconis']

export function initialResidents():Resident[] {
  try {
    const saved=JSON.parse(localStorage.getItem('umiushi-population-v1') ?? 'null')
    if (Array.isArray(saved) && saved.length<=populationLimit && saved.every(resident=>
      resident && typeof resident.kind==='string' && Object.hasOwn(species,resident.kind) &&
      Number.isSafeInteger(resident.number) && resident.number>0 && resident.number<Number.MAX_SAFE_INTEGER) &&
      new Set(saved.map(resident=>resident.number)).size===saved.length) return saved
  } catch { /* The tank can still be viewed when storage is unavailable. */ }
  return initialKinds.map((kind,index)=>({kind,number:index+1}))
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
function transact(db:IDBDatabase,edit?:PopulationEdit,seed?:Population) {
  return new Promise<Population|undefined>((resolve,reject)=>{
    const tx=db.transaction('population',edit ? 'readwrite' : 'readonly')
    const store=tx.objectStore('population')
    const read=store.get('tank')
    let state:Population|undefined
    read.onsuccess=()=>{
      state=read.result ?? seed
      if (!state) return
      const changed=edit && applyEdit(state,edit)
      if (changed || !read.result) store.put(state,'tank')
    }
    tx.oncomplete=()=>resolve(state)
    tx.onabort=()=>reject(tx.error)
  })
}

export async function readPopulation(edit?:PopulationEdit,onLegacyRead?:()=>void):Promise<Resident[]> {
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open('umiushi-population',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('population')
    open.onsuccess=()=>resolve(open.result)
    open.onerror=()=>reject(open.error)
  })
  try {
    let state=await transact(db,edit)
    if (!state) {
      const residents=initialResidents()
      // Viewing a legacy tank doesn't allocate IDs or require reading its journal.
      if (!edit) return residents
      // Older rosters only kept living animals. Their journal may still identify removed ones.
      onLegacyRead?.()
      const lastNumber=Math.max(initialKinds.length,await highestObservedNumber(),...residents.map(({number})=>number))
      state=await transact(db,edit,{residents,lastNumber})
    }
    return state!.residents
  } finally {
    db.close()
  }
}
