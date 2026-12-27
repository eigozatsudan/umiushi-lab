import {populationLimit,validResidentNumber} from './species'

export type Observation = {
  view?:'specimen'|'waterline'|'overview'
  specimen:string
  lighting:string
  time:number
  image:Blob
}

function isReadableCard(card:Partial<Observation>|null):card is Observation {
  return card?.image instanceof Blob && typeof card.specimen==='string' && typeof card.lighting==='string' &&
    typeof card.time==='number' && Number.isFinite(new Date(card.time).getTime())
}

function openJournal(upgrade:boolean,onBlocked?:()=>void): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request = upgrade ? indexedDB.open('umiushi-observations',2) : indexedDB.open('umiushi-observations')
    request.onupgradeneeded = event=>{
      const cards=event.oldVersion===0 ? request.result.createObjectStore('cards',{autoIncrement:true})
        : request.transaction!.objectStore('cards')
      if (request.result.version>=2) cards.createIndex('time','time')
    }
    request.onblocked = ()=>onBlocked?.()
    request.onsuccess = ()=>{
      const db=request.result
      db.onversionchange=()=>db.close()
      resolve(db)
    }
    request.onerror = ()=>reject(request.error)
  })
}

async function useCards<T>(mode:IDBTransactionMode, operation:(cards:IDBObjectStore)=>IDBRequest<T>, upgrade=true,onBlocked?:()=>void):Promise<T> {
  const db = await openJournal(upgrade,onBlocked)
  try {
    const transaction = db.transaction('cards',mode)
    const request = operation(transaction.objectStore('cards'))
    return await new Promise<T>((resolve,reject)=>{
      transaction.oncomplete = ()=>resolve(request.result)
      transaction.onabort = ()=>reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export async function highestObservedNumber() {
  let highest=0
  await useCards('readonly',cards=>{
    const request=cards.openCursor()
    request.onsuccess=()=>{
      const cursor=request.result
      if (!cursor) return
      const specimen=cursor.value?.specimen
      if (typeof specimen==='string') {
        const number=Number(/^#(\d+)\s/.exec(specimen)?.[1])
        if (validResidentNumber(number,populationLimit)) highest=Math.max(highest,number)
      }
      cursor.continue()
    }
    return request
  },false)
  return highest
}

export type PagePosition = { time:IDBValidKey, id:IDBValidKey }

export async function readPage(before:PagePosition|undefined,onBlocked:()=>void) {
  const records:{id:IDBValidKey,card:Observation}[]=[]
  let next:PagePosition|undefined, hasMore=false, skipped=0, seen=0
  await useCards('readonly',cards=>{
    const index=cards.index('time')
    if (!before) {
      // Records without an indexable timestamp are absent from the time index.
      const total=cards.count(), indexed=index.count()
      indexed.onsuccess=()=>{skipped+=total.result-indexed.result}
    }
    const request=index.openCursor(before && IDBKeyRange.upperBound(before.time),'prev')
    request.onsuccess=()=>{
      const cursor=request.result
      if (!cursor) return
      if (before && indexedDB.cmp(cursor.key,before.time)===0) {
        const order=indexedDB.cmp(cursor.primaryKey,before.id)
        if (order>0) { cursor.continuePrimaryKey(before.time,before.id); return }
        if (order===0) { cursor.continue(); return }
      }
      if (seen===24) { hasMore=true; return }
      seen++
      next={time:cursor.key,id:cursor.primaryKey}
      if (isReadableCard(cursor.value)) records.push({id:cursor.primaryKey,card:cursor.value})
      else skipped++
      cursor.continue()
    }
    return request
  },true,onBlocked)
  return {records,next,hasMore,skipped}
}

export function saveObservation(card:Observation,onBlocked:()=>void) {
  return useCards('readwrite',cards=>cards.add(card),true,onBlocked)
}
