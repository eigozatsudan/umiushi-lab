type Observation = {
  specimen:string
  lighting:string
  time:number
  image:Blob
}

function openJournal(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request = indexedDB.open('umiushi-observations',1)
    request.onupgradeneeded = ()=>request.result.createObjectStore('cards',{autoIncrement:true})
    request.onsuccess = ()=>resolve(request.result)
    request.onerror = ()=>reject(request.error)
  })
}

export async function setupObservationJournal(canvas:HTMLCanvasElement, capture:()=>Omit<Observation,'image'>) {
  const button = document.querySelector<HTMLButtonElement>('#capture')!
  const gallery = document.getElementById('observation-cards')!
  const status = document.getElementById('journal-status')!
  const formatter = new Intl.DateTimeFormat('ja-JP',{dateStyle:'medium',timeStyle:'short'})
  let db:IDBDatabase|undefined

  function display(card:Observation) {
    const figure = document.createElement('figure')
    const image = new Image()
    image.src = URL.createObjectURL(card.image)
    image.alt = card.specimen+'を選択して撮影した水槽'
    image.loading = 'lazy'
    const caption = document.createElement('figcaption')
    const specimen = document.createElement('strong')
    specimen.textContent = card.specimen
    const details = document.createElement('span')
    const time = document.createElement('time')
    time.dateTime = new Date(card.time).toISOString()
    time.textContent = formatter.format(card.time)
    details.append(time,' · '+card.lighting)
    caption.append(specimen,details)
    figure.append(image,caption)
    gallery.prepend(figure)
  }

  try {
    db = await openJournal()
    const read = db.transaction('cards')
    const records = read.objectStore('cards').getAll()
    await new Promise<void>((resolve,reject)=>{
      read.oncomplete = ()=>resolve()
      read.onabort = ()=>reject(read.error)
    })
    for (const card of records.result) display(card)
    if (records.result.length) status.textContent = ''
  } catch {
    db = undefined
    status.textContent = 'このブラウザでは、撮影したカードはページを閉じるまで表示されます。'
  }

  button.disabled = false
  button.onclick = async ()=>{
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
        if (!db) throw new Error('Storage unavailable')
        const write = db.transaction('cards','readwrite')
        write.objectStore('cards').add(card)
        await new Promise<void>((resolve,reject)=>{
          write.oncomplete = ()=>resolve()
          write.onabort = ()=>reject(write.error)
        })
        status.textContent = '観察カードをこの端末に保存しました。'
      } catch {
        status.textContent = '端末に保存できませんでした。カードはページを閉じるまで表示されます。'
      }
    } catch {
      status.textContent = '撮影できませんでした。水槽が表示されてからもう一度お試しください。'
    } finally {
      button.disabled = false
    }
  }
}
