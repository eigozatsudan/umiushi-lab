type Observation = {
  view?:'specimen'|'waterline'|'overview'
  specimen:string
  lighting:string
  time:number
  image:Blob
}

export type CaptureObservation = () => Required<Omit<Observation,'image'>>

function isReadableCard(card:Partial<Observation>|null):card is Observation {
  return card?.image instanceof Blob && typeof card.specimen==='string' && typeof card.lighting==='string' &&
    typeof card.time==='number' && Number.isFinite(new Date(card.time).getTime())
}

function openJournal(upgrade:boolean): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request = upgrade ? indexedDB.open('umiushi-observations',2) : indexedDB.open('umiushi-observations')
    request.onupgradeneeded = event=>{
      const cards=event.oldVersion===0 ? request.result.createObjectStore('cards',{autoIncrement:true})
        : request.transaction!.objectStore('cards')
      if (request.result.version>=2) cards.createIndex('time','time')
    }
    request.onsuccess = ()=>resolve(request.result)
    request.onerror = ()=>reject(request.error)
  })
}

async function useCards<T>(mode:IDBTransactionMode, operation:(cards:IDBObjectStore)=>IDBRequest<T>, upgrade=true):Promise<T> {
  const db = await openJournal(upgrade)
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
      const match=/^#(\d+)\s/.exec(cursor.value?.specimen ?? '')
      if (match && Number.isSafeInteger(Number(match[1]))) highest=Math.max(highest,Number(match[1]))
      cursor.continue()
    }
    return request
  },false)
  return highest
}

type PagePosition = { time:IDBValidKey, id:IDBValidKey }

async function readPage(before?:PagePosition) {
  const records:{id:number,card:Observation}[]=[]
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
      if (isReadableCard(cursor.value)) records.push({id:Number(cursor.primaryKey),card:cursor.value})
      else skipped++
      cursor.continue()
    }
    return request
  })
  return {records,next,hasMore,skipped}
}

export function setupObservationJournal(canvas:HTMLCanvasElement, capture?:CaptureObservation) {
  const button = document.querySelector<HTMLButtonElement>('#capture')!
  const gallery = document.getElementById('observation-cards')!
  const status = document.getElementById('journal-status')!
  const more=document.querySelector<HTMLButtonElement>('#journal-more')!
  const historyStatus=document.getElementById('history-status')!
  const captureLabel = button.textContent
  let feedbackTimer = 0
  const formatter = new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'short'})

  const displayed=new Set<number>()
  function display(card:Observation, id?:number) {
    if (id!==undefined && displayed.has(id)) return
    // Older cards recorded the selection but not what the camera was showing.
    const title = card.view==='specimen' ? card.specimen : card.view==='waterline' ? '水面の観察' : '水槽の観察'
    const figure = document.createElement('figure')
    const image = new Image()
    image.alt = title+'の写真'
    image.loading = 'lazy'
    const caption = document.createElement('figcaption')
    const heading = document.createElement('strong')
    heading.textContent = title
    caption.append(heading)
    if (card.view!=='specimen') {
      const selection = document.createElement('span')
      selection.textContent = '撮影時の選択個体　'+card.specimen
      caption.append(selection)
    }
    const details = document.createElement('span')
    const time = document.createElement('time')
    time.dateTime = new Date(card.time).toISOString()
    time.textContent = formatter.format(card.time)
    details.append(time,' · '+card.lighting)
    caption.append(details)
    image.addEventListener('error',()=>{
      URL.revokeObjectURL(image.src)
      image.remove()
      const notice=document.createElement('span')
      notice.textContent='写真を読み込めませんでした。'
      caption.append(notice)
    },{once:true})
    image.src = URL.createObjectURL(card.image)
    figure.append(image,caption)
    figure.dataset.time = String(card.time)
    const oldest=gallery.lastElementChild
    if (!oldest || Number(oldest.getAttribute('data-time'))>=card.time) gallery.append(figure)
    else {
      let next = gallery.firstElementChild
      while (next && Number(next.getAttribute('data-time'))>card.time) next = next.nextElementSibling
      gallery.insertBefore(figure,next)
    }
    if (id!==undefined) displayed.add(id)
  }

  let before:PagePosition|undefined, skipped=0
  async function loadPage() {
    more.disabled=true
    try {
      const page=await readPage(before)
      for (const {id,card} of page.records) display(card,id)
      before=page.next
      skipped+=page.skipped
      more.hidden=!page.hasMore
      more.textContent='過去の記録を表示'
      historyStatus.textContent=skipped ? skipped+'件の観察カードを読み込めませんでした。' : ''
      if (!capture) status.textContent=gallery.childElementCount || skipped ? '' : '保存された観察カードはありません。'
    } catch {
      historyStatus.textContent='保存された観察カードを読み込めませんでした。'
      more.hidden=false
      more.textContent='読み込みを再試行'
    } finally {
      more.disabled=false
    }
  }
  more.onclick=loadPage
  void loadPage()

  if (!capture) return
  button.disabled = false
  button.onclick = async ()=>{
    window.clearTimeout(feedbackTimer)
    button.classList.remove('saved')
    button.textContent = '保存中…'
    button.disabled = true
    try {
      // Copy immediately after rendering, before WebGL clears its drawing buffer.
      const metadata = capture()
      const snapshot = document.createElement('canvas')
      const scale = Math.min(1,960/canvas.width,720/canvas.height)
      snapshot.width = Math.max(1,Math.round(canvas.width*scale))
      snapshot.height = Math.max(1,Math.round(canvas.height*scale))
      snapshot.getContext('2d')!.drawImage(canvas,0,0,snapshot.width,snapshot.height)
      const image = await new Promise<Blob|null>(resolve=>snapshot.toBlob(resolve,'image/jpeg',.85))
      if (!image) throw new Error('Empty snapshot')
      const card = {...metadata,image}
      let id:number|undefined
      try {
        id=Number(await useCards('readwrite',cards=>cards.add(card)))
        status.textContent = '観察カードをこの端末に保存しました。'
        button.textContent = '✓ 保存しました'
        button.classList.add('saved')
      } catch {
        status.textContent = '端末に保存できませんでした。カードはページを閉じるまで表示されます。'
        button.textContent = '一時表示のみ'
      }
      display(card,id)
    } catch {
      status.textContent = '撮影できませんでした。水槽が表示されてからもう一度お試しください。'
      button.textContent = '撮影できません'
    } finally {
      button.disabled = false
      feedbackTimer = window.setTimeout(()=>{
        button.textContent = captureLabel
        button.classList.remove('saved')
      },2400)
    }
  }
}
