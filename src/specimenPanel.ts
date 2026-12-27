import type {createPortraitRenderer} from './portrait'
import type {Specimen} from './specimen'

type TakePortrait=ReturnType<typeof createPortraitRenderer>

function createPortraitDisplay(image:HTMLImageElement,takePortrait:TakePortrait) {
  const photos=new WeakMap<Specimen,Blob>()
  let pending=new WeakMap<Specimen,Promise<Blob|null>>()
  let currentUrl='', request=0

  async function show(subject?:Specimen) {
    const current=++request
    if (currentUrl) URL.revokeObjectURL(currentUrl)
    currentUrl=''
    image.removeAttribute('src')
    if (!subject) return
    let photo=photos.get(subject)
    if (!photo) {
      // A return to the same animal shares its readback. A late result can
      // fill the cache but only the latest selection may replace the image.
      const jobs=pending
      try {
        let job=jobs.get(subject)
        if (!job) {
          subject.setDetail()
          job=takePortrait(subject.slug,subject.kind)
          jobs.set(subject,job)
        }
        const result=await job
        if (!result || jobs!==pending) return
        photos.set(subject,result)
        photo=result
      } catch {
        // A future selection or a WebGL restore can retry a failed readback.
        return
      } finally {
        jobs.delete(subject)
      }
    }
    if (current!==request) return
    currentUrl=URL.createObjectURL(photo)
    image.src=currentUrl
  }
  function restore(subject?:Specimen) {
    // Keep completed photos, discard jobs that belong to the lost context.
    pending=new WeakMap()
    void show(subject)
  }
  return {show,restore}
}

export function createSpecimenPanel(specimens:readonly Specimen[],select:(subject:Specimen)=>void,
  wake:()=>void,takePortrait:TakePortrait) {
  const selector=document.querySelector<HTMLSelectElement>('#specimen-select')!
  const caption=document.getElementById('selection-caption')!
  const previous=document.querySelector<HTMLButtonElement>('#previous')!
  const next=document.querySelector<HTMLButtonElement>('#next')!
  const position=document.getElementById('position')!
  const focus=document.querySelector<HTMLButtonElement>('#focus')!
  const wakeButton=document.querySelector<HTMLButtonElement>('#wake')!
  const wakeStatus=document.getElementById('wake-status')!
  const tip=document.getElementById('observation-tip')!
  const movement=document.getElementById('movement')!
  const plate=document.querySelector<HTMLElement>('.spec .plate')!
  const swatch=document.querySelector<HTMLElement>('.swatch')!
  const heading=document.querySelector('.spec h2')!
  const latin=document.querySelector('.spec .latin')!
  const color=document.getElementById('body-color')!
  const image=document.querySelector<HTMLImageElement>('#specimen')!
  const portrait=createPortraitDisplay(image,takePortrait)
  let clearStatus=0

  function step(delta:number) {
    if (specimens.length<2) return
    select(specimens[(selector.selectedIndex+delta+specimens.length)%specimens.length])
  }
  previous.onclick=()=>step(-1)
  next.onclick=()=>step(1)
  selector.onchange=()=>select(specimens[selector.selectedIndex])
  wakeButton.onclick=wake

  function showWakeStatus(message:string) {
    window.clearTimeout(clearStatus)
    wakeStatus.textContent=message
    if (message) clearStatus=window.setTimeout(()=>{wakeStatus.textContent=''},3000)
  }
  function updatePosition(subject?:Specimen) {
    if (subject) selector.value=subject.id
    position.textContent=(selector.selectedIndex+1)+' / '+specimens.length
  }
  function updateRoster(selected?:Specimen) {
    selector.replaceChildren(...specimens.map(({id,info})=>new Option(id+'　'+info.name,id)))
    previous.disabled=next.disabled=specimens.length<2
    updatePosition(selected)
  }
  function show(subject?:Specimen) {
    const info=subject?.info
    updatePosition(subject)
    showWakeStatus('')
    selector.disabled=focus.disabled=wakeButton.disabled=!subject
    plate.hidden=swatch.hidden=!subject
    tip.textContent=info?.tip ?? ''
    heading.textContent=info?.name ?? 'ウミウシはいません'
    latin.textContent=info?.latin ?? ''
    color.textContent=info?.colors ?? '—'
    image.alt=info ? info.name+'の模型' : ''
    void portrait.show(subject)
    if (!subject || !info) {
      movement.textContent='—'
      caption.textContent='個体なし'
      return
    }
    movement.textContent=subject.drift ? '水面で泳ぐ・漂う' : info.swims ? '這う・泳ぐ' : '砂底や岩を這う'
    caption.replaceChildren(subject.id+'　')
    info.name.split('・').forEach((part,i)=>{
      if (i) caption.append('・',document.createElement('wbr'))
      caption.append(part)
    })
    const [first,second]=info.swatch
    swatch.style.background='linear-gradient(90deg,'+first+' 55%,'+second+' 55%)'
  }
  return {show,updateRoster,showWakeStatus,restorePortrait:portrait.restore}
}
