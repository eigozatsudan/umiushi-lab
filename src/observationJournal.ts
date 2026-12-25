import {populationLimit,validResidentNumber} from './species'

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

type PagePosition = { time:IDBValidKey, id:IDBValidKey }

async function readPage(before:PagePosition|undefined,onBlocked:()=>void) {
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

export function setupObservationJournal(canvas:HTMLCanvasElement, capture?:CaptureObservation) {
  const button = document.querySelector<HTMLButtonElement>('#capture')!
  const gallery = document.getElementById('observation-cards')!
  const status = document.getElementById('journal-status')!
  const more=document.querySelector<HTMLButtonElement>('#journal-more')!
  const historyStatus=document.getElementById('history-status')!
  const preview=document.querySelector<HTMLDialogElement>('#journal-photo')!
  const fullPhoto=preview.querySelector('img')!
  const photoFrame=preview.querySelector<HTMLElement>('.photo-frame')!
  const photoScale=document.querySelector<HTMLButtonElement>('#photo-scale')!
  const photoTitle=document.getElementById('photo-title')!
  const photoDetails=document.getElementById('photo-details')!
  preview.addEventListener('close',()=>{
    if (!preview.open) fullPhoto.removeAttribute('src')
  })
  function updatePhotoScale() {
    if (!preview.open) return
    photoScale.hidden=!preview.classList.contains('original-size') &&
      fullPhoto.clientWidth>=fullPhoto.naturalWidth && fullPhoto.clientHeight>=fullPhoto.naturalHeight
  }
  fullPhoto.addEventListener('load',updatePhotoScale)
  window.addEventListener('resize',updatePhotoScale)
  photoScale.onclick=()=>{
    const original=preview.classList.toggle('original-size')
    photoScale.setAttribute('aria-pressed',String(original))
    if (original) {
      photoFrame.scrollLeft=(photoFrame.scrollWidth-photoFrame.clientWidth)/2
      photoFrame.scrollTop=(photoFrame.scrollHeight-photoFrame.clientHeight)/2
    }
    updatePhotoScale()
  }
  const captureText = button.querySelector('span')!
  const captureLabel = captureText.textContent
  let feedbackTimer = 0
  let captureNumber=0, encodedNumber=0, migrationBlocked=false
  const waitLabel='撮影する（履歴更新待ち）'
  function showMigrationWait() {
    migrationBlocked=true
    historyStatus.textContent='この画面は開いたまま、旧版の水槽を開いている他のタブを閉じてください。'+
      (capture ? '撮影は続けられます。閉じると写真を自動で保存します。' : '閉じると観察履歴を表示します。')
    if (capture && encodedNumber===captureNumber) {
      button.disabled=false
      captureText.textContent=waitLabel
    }
  }
  const formatter = new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'medium'})

  // Preserve key types. Structured keys are cloned on each read, so object
  // identity alone cannot detect a duplicate after a retry.
  const displayed=new Set<number|string>()
  const structured:IDBValidKey[]=[]
  function markDisplayed(id:IDBValidKey) {
    if (typeof id==='number' || typeof id==='string') {
      if (displayed.has(id)) return false
      displayed.add(id)
    } else {
      if (structured.some(key=>indexedDB.cmp(key,id)===0)) return false
      structured.push(id)
    }
    return true
  }
  let temporaryCount=0, importedCount=0
  function recordLabel(id:IDBValidKey) {
    return typeof id==='number' ? '記録'+id : '記録（旧形式）'+(++importedCount)
  }
  async function saveCard(card:Observation) {
    const id=await useCards('readwrite',cards=>cards.add(card),true,showMigrationWait)
    if (migrationBlocked) {
      migrationBlocked=false
      historyStatus.textContent=''
    }
    return id
  }

  function offerRetry(card:Observation,figure:HTMLElement,caption:HTMLElement,enlarge:HTMLButtonElement,label:string) {
    const notice=document.createElement('span')
    notice.className='unsaved'
    notice.setAttribute('role','status')
    notice.textContent='未保存です。ページを閉じると写真が消えます。'
    const retry=document.createElement('button')
    retry.type='button'
    retry.textContent='再保存'
    retry.onclick=async ()=>{
      retry.disabled=true
      notice.textContent='保存中…'
      try {
        const id=await saveCard(card)
        if (!markDisplayed(id)) {
          // A concurrent history read can already have displayed the saved copy.
          URL.revokeObjectURL(enlarge.querySelector('img')!.src)
          figure.remove()
        } else {
          enlarge.setAttribute('aria-label',label+recordLabel(id))
          retry.remove()
          notice.remove()
          enlarge.focus({preventScroll:true})
        }
        if (captureText.textContent==='一時表示のみ') captureText.textContent=captureLabel
        status.textContent='観察カードをこの端末に保存しました。'
      } catch {
        notice.textContent='未保存です。再保存できませんでした。ページを閉じると写真が消えます。'
        retry.disabled=false
      }
    }
    caption.append(notice,retry)
  }

  function display(card:Observation, id?:IDBValidKey) {
    if (id!==undefined && !markDisplayed(id)) return
    // Older cards recorded the selection but not what the camera was showing.
    const title = card.view==='specimen' ? card.specimen : card.view==='waterline' ? '水面の観察' : '水槽の観察'
    const figure = document.createElement('figure')
    const image = new Image()
    image.alt = title+'の写真'
    image.loading = 'lazy'
    const enlarge=document.createElement('button')
    enlarge.type='button'
    enlarge.className='enlarge-photo'
    enlarge.setAttribute('aria-haspopup','dialog')
    enlarge.append(image)
    const caption = document.createElement('figcaption')
    const heading = document.createElement('strong')
    heading.textContent = title
    caption.append(heading)
    const selectionLabel=card.view==='specimen' ? '' : '撮影時の選択個体　'+card.specimen
    if (selectionLabel) {
      const selection = document.createElement('span')
      selection.textContent = selectionLabel
      caption.append(selection)
    }
    const details = document.createElement('span')
    const time = document.createElement('time')
    time.dateTime = new Date(card.time).toISOString()
    time.textContent = formatter.format(card.time)
    details.append(time,' · '+card.lighting)
    caption.append(details)
    const description=[details.textContent,selectionLabel].filter(Boolean).join('、')
    // Several photos of the same view can share a timestamp, especially in imported cards.
    const record=id===undefined ? '一時記録'+(++temporaryCount) : recordLabel(id)
    const label=title+'の写真を拡大、'+description+'、'
    enlarge.setAttribute('aria-label',label+record)
    if (id===undefined) offerRetry(card,figure,caption,enlarge,label)
    enlarge.onclick=()=>{
      preview.classList.remove('original-size')
      photoScale.setAttribute('aria-pressed','false')
      photoScale.hidden=true
      fullPhoto.src=image.src
      fullPhoto.alt=image.alt
      photoTitle.textContent=title
      photoDetails.textContent=description
      preview.showModal()
      updatePhotoScale()
    }
    image.addEventListener('error',()=>{
      URL.revokeObjectURL(image.src)
      enlarge.remove()
      const notice=document.createElement('span')
      notice.textContent='写真を読み込めませんでした。'
      caption.append(notice)
    },{once:true})
    image.src = URL.createObjectURL(card.image)
    figure.append(enlarge,caption)
    figure.dataset.time = String(card.time)
    const oldest=gallery.lastElementChild
    if (!oldest || Number(oldest.getAttribute('data-time'))>=card.time) gallery.append(figure)
    else {
      let next = gallery.firstElementChild
      while (next && Number(next.getAttribute('data-time'))>card.time) next = next.nextElementSibling
      gallery.insertBefore(figure,next)
    }
  }

  let before:PagePosition|undefined, skipped=0
  async function loadPage() {
    more.disabled=true
    try {
      const page=await readPage(before,showMigrationWait)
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
      migrationBlocked=false
      if (capture && captureText.textContent===waitLabel) captureText.textContent=captureLabel
      more.disabled=false
    }
  }
  more.onclick=loadPage
  void loadPage()

  if (!capture) return
  button.disabled = false
  button.onclick = async ()=>{
    const number=++captureNumber
    window.clearTimeout(feedbackTimer)
    button.classList.remove('saved')
    captureText.textContent = '保存中…'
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
      // Each encoded snapshot can wait for storage independently of the next capture.
      encodedNumber=number
      if (migrationBlocked) showMigrationWait()
      let id:IDBValidKey|undefined
      try {
        id=await saveCard(card)
        if (number===captureNumber) {
          status.textContent = '観察カードをこの端末に保存しました。'
          captureText.textContent = '✓ 保存しました'
          button.classList.add('saved')
        }
      } catch {
        status.textContent = '端末に保存できませんでした。カードはページを閉じるまで表示されます。'
        if (number===captureNumber) captureText.textContent = '一時表示のみ'
      }
      display(card,id)
    } catch {
      status.textContent = '撮影できませんでした。水槽が表示されてからもう一度お試しください。'
      captureText.textContent = '撮影できません'
    } finally {
      if (number===captureNumber) {
        button.disabled = false
        feedbackTimer = window.setTimeout(()=>{
          captureText.textContent = captureLabel
          button.classList.remove('saved')
        },2400)
      }
    }
  }
}
