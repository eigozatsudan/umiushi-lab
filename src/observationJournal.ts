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

function openJournal(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open('umiushi-observations',1)
    request.onupgradeneeded = ()=>request.result.createObjectStore('cards',{autoIncrement:true})
    request.onsuccess = ()=>resolve(request.result)
    request.onerror = ()=>reject(request.error)
  })
}

async function useCards<T>(mode:IDBTransactionMode, operation:(cards:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const db = await openJournal()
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

export async function setupObservationJournal(canvas:HTMLCanvasElement, capture?:CaptureObservation) {
  const button = document.querySelector<HTMLButtonElement>('#capture')!
  const gallery = document.getElementById('observation-cards')!
  const status = document.getElementById('journal-status')!
  const captureLabel = button.textContent
  let feedbackTimer = 0
  const formatter = new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'short'})

  function display(card:Observation) {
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
    let next = gallery.firstElementChild
    while (next && Number(next.getAttribute('data-time'))>card.time) next = next.nextElementSibling
    gallery.insertBefore(figure,next)
  }

  try {
    const records = await useCards('readonly',cards=>cards.getAll())
    const cards = records.filter(isReadableCard)
    for (const card of cards) display(card)
    const skipped = records.length-cards.length
    if (skipped) status.textContent = skipped+'件の観察カードを読み込めませんでした。'
    else if (cards.length) status.textContent = ''
    else if (!capture) status.textContent = '保存された観察カードはありません。'
  } catch {
    status.textContent = '保存された観察カードを読み込めませんでした。'
  }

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
      display(card)
      try {
        await useCards('readwrite',cards=>cards.add(card))
        status.textContent = '観察カードをこの端末に保存しました。'
        button.textContent = '✓ 保存しました'
        button.classList.add('saved')
      } catch {
        status.textContent = '端末に保存できませんでした。カードはページを閉じるまで表示されます。'
        button.textContent = '一時表示のみ'
      }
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
