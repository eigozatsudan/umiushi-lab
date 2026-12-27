import * as T from 'three'
import {createPoseUpdater} from './specimenPose'
import type {createGroundHeight} from './ground'
import {createCrawl, createRestSchedule, crawlSpeed, residentCrawlScale, planCrawlerSpacing} from './crawl'
import type {createAquarium} from './aquarium'
import type {createPortraitRenderer} from './portrait'
import type {MantlePixels} from './mantleSkin'
import {prepareSkins} from './prepareSkins'
import {addSkinReflections} from './waterLight'
import {createFeedingController} from './feedingController'
import {species, type Species} from './species'
import {createSurfaceDrift, freeSurfaceOffset} from './surfaceDrift'
import {createSeaSlug} from './seaSlug'
import {setupPopulationEditor} from './population'
import {populationLimit, sameResident, sameRoster, type Resident} from './populationStore'

type Crawl=ReturnType<typeof createCrawl>
export type Specimen=Resident & ReturnType<typeof createSeaSlug> & {
  crawl?:Crawl
  drift?:ReturnType<typeof createSurfaceDrift>
  phase:number
  footPhase:number
  gait:number
  turn:number
  tailTurn:number
  probe:number
  photo?:Blob
  id:string
  info:typeof species[Species]
}

// Place a new resident in the widest open stretch of its circular path.
function openPosition(progress:number[]) {
  if (!progress.length) return Math.random()
  progress.sort((a,b)=>a-b)
  let widest=0, middle=0
  for (let i=0;i<progress.length;i++) {
    const gap=(progress[i+1] ?? progress[0]+1)-progress[i]
    if (gap>widest) {
      widest=gap
      middle=(progress[i]+gap/2)%1
    }
  }
  return middle
}

export function createSpecimenManager(scene:T.Scene,aquarium:ReturnType<typeof createAquarium>,
  heightAt:ReturnType<typeof createGroundHeight>,surfaceSwimmers:T.Group[],residents:Resident[],
  moonReflection:T.Uniform<number>,takePortrait:ReturnType<typeof createPortraitRenderer>,reduced:MediaQueryList,
  provisional=false,skins?:MantlePixels[]) {
  const selector=document.querySelector<HTMLSelectElement>('#specimen-select')!
  const selectionCaption=document.getElementById('selection-caption')!
  const previousButton=document.querySelector<HTMLButtonElement>('#previous')!
  const nextButton=document.querySelector<HTMLButtonElement>('#next')!
  const positionLabel=document.getElementById('position')!
  const movementLabel=document.getElementById('movement')!
  const observationTip=document.getElementById('observation-tip')!
  const specimenImage=document.querySelector<HTMLImageElement>('#specimen')!
  const start=Math.random()
  const groundCount=residents.filter(({kind})=>kind!=='dragon').length
  let groundScale=residentCrawlScale(groundCount)
  const surfaceCount=residents.length-groundCount
  const initialRests=createRestSchedule(groundCount)
  let groundIndex=0, surfaceIndex=0, surfaceTime=0
  function createModel(kind:Species,number:number,skin?:MantlePixels) {
    const model=createSeaSlug(number-1,kind,skin)
    model.slug.traverse(part => {
      if (!(part instanceof T.Mesh)) return
      part.castShadow = part.receiveShadow = true
      if (part.material instanceof T.MeshStandardMaterial) addSkinReflections(part.material,moonReflection)
    })
    return model
  }
  function createSpecimen(kind:Species,number:number,model:ReturnType<typeof createModel>,position:number,rest?:number):Specimen {
    const info=species[kind]
    const {slug}=model
    const drift=kind==='dragon' ? createSurfaceDrift(slug,position,surfaceTime,aquarium.waterSurface.material.uniforms.phase) : undefined
    const crawl=drift ? undefined : createCrawl(slug,aquarium,position,rest,info.swims,groundScale)
    const phase=drift?.phase ?? position*2*Math.PI
    crawl?.advance(0)
    const gait=drift?.advance(0,reduced.matches) ?? 0
    model.poseBody(phase,reduced.matches ? .08 : .08+.92*gait,drift?.crossflow,0,0,0,{tailTurn:0})
    if (crawl) model.settleOnGround(heightAt)
    drift?.settle(model.footPosition)
    const id='#'+String(number).padStart(3,'0')
    return {...model, crawl, drift, phase, footPhase:phase, gait, turn:0, tailTurn:0, probe:0, id, number, info, kind}
  }
  const specimens=residents.map(({kind,number},i)=>{
    const model=createModel(kind,number,skins?.[i])
    if (kind==='dragon') {
      const slot=Math.floor(surfaceIndex++*populationLimit/surfaceCount)
      return createSpecimen(kind,number,model,(start+slot/populationLimit)%1)
    }
    const position=(start+groundIndex/groundCount)%1
    return createSpecimen(kind,number,model,position,initialRests[groundIndex++])
  })
  // During feeding, a fallback model may remain visible after storage recovers.
  // Only confirm it if both its number and species match the saved roster.
  const unconfirmed=new WeakSet(provisional ? specimens : [])
  let selected:Specimen|undefined
  function surfaceSwimmer() {
    return selected?.drift ? selected : specimens.find(specimen=>specimen.drift)
  }
  const leaders=new Map<Crawl,Crawl>()
  const groundResidents:T.Group[]=[]
  const roots:T.Group[]=[]
  const feeding=createFeedingController(aquarium,heightAt,specimens,groundResidents,surfaceSwimmers,surfaceSwimmer,select,()=>selected)
  const {updatePose,sandTrails}=createPoseUpdater(aquarium,feeding,leaders,reduced,allowAutomaticStart)
  let pendingRoster:Resident[]|undefined
  let spacing:{saved:Resident[], advance:(seconds:number)=>boolean, finish:()=>void}|undefined
  // The next edit may arrive before the ground clears or a meal finishes.
  // Keep the expensive geometry and textures, but plan fresh patrol slots.
  const waiting=new Map<number,{kind:Species,model:ReturnType<typeof createModel>}>()

  function updatePosition() {
    previousButton.disabled=nextButton.disabled=specimens.length<2
    positionLabel.textContent=(selector.selectedIndex+1)+' / '+specimens.length
  }
  function stepSelection(step:number) {
    if (specimens.length<2) return
    select(specimens[(selector.selectedIndex+step+specimens.length)%specimens.length])
  }
  previousButton.onclick=()=>stepSelection(-1)
  nextButton.onclick=()=>stepSelection(1)

  function updateRoster() {
    feeding.updateRoster(!!spacing)
    surfaceSwimmers.splice(0,surfaceSwimmers.length,...specimens.filter(specimen=>specimen.drift).map(specimen=>specimen.slug))
    groundResidents.splice(0,groundResidents.length,...specimens.filter(specimen=>specimen.crawl).map(specimen=>specimen.slug))
    roots.splice(0,roots.length,...specimens.map(specimen=>specimen.slug))
    selector.replaceChildren(...specimens.map(({id,info})=>new Option(id+'　'+info.name,id)))
    const crawlers=specimens.flatMap(({crawl})=>crawl ? [crawl] : []).sort((a,b)=>a.progress-b.progress)
    leaders.clear()
    if (crawlers.length>1) crawlers.forEach((crawl,i)=>leaders.set(crawl,crawlers[(i+1)%crawlers.length]))
  }
  updateRoster()

  let selectionChanged:()=>void
  let rosterChanged:()=>void
  let refreshPopulation:()=>void
  function connect(onSelection:()=>void,onRoster:()=>void) {
    selectionChanged=onSelection
    rosterChanged=onRoster
    select(specimens[0])
    refreshPopulation=setupPopulationEditor(specimens,()=>selected?.number,applyRoster,()=>!!spacing)
  }

  const wakeStatus=document.getElementById('wake-status')!
  let clearStatus=0
  let portraitRequest=0, portraitUrl=''
  let portraits=new WeakMap<Specimen,Promise<Blob|null>>()
  function restorePortrait() {
    // Readbacks from the lost WebGL context can no longer be used.
    portraits=new WeakMap()
    void showPortrait()
  }
  async function showPortrait() {
    const subject=selected, request=++portraitRequest
    if (portraitUrl) URL.revokeObjectURL(portraitUrl)
    portraitUrl=''
    specimenImage.removeAttribute('src')
    if (!subject) return
    if (!subject.photo) {
      const pending=portraits
      try {
        let job=pending.get(subject)
        if (!job) {
          moonReflection.value=0
          subject.setDetail()
          job=takePortrait(subject.slug,subject.kind)
          pending.set(subject,job)
        }
        const photo=await job
        if (!photo || pending!==portraits) return
        subject.photo=photo
      } catch {
        // A lost WebGL context can invalidate the pending readback.
        // The restore handler or a future selection can retry.
        return
      } finally {
        pending.delete(subject)
      }
    }
    if (request!==portraitRequest) return
    portraitUrl=URL.createObjectURL(subject.photo)
    specimenImage.src=portraitUrl
  }
  function select(specimen:Specimen|undefined){
    selected=specimen
    void showPortrait()
    selector.disabled=!selected
    document.querySelector<HTMLButtonElement>('#focus')!.disabled=!selected
    document.querySelector<HTMLButtonElement>('#wake')!.disabled=!selected
    const plate=document.querySelector<HTMLElement>('.spec .plate')!
    const swatch=document.querySelector<HTMLElement>('.swatch')!
    plate.hidden=swatch.hidden=!selected
    wakeStatus.textContent=''
    observationTip.textContent=selected?.info.tip ?? ''
    if (!selected) {
      updatePosition()
      movementLabel.textContent='—'
      selectionCaption.textContent='個体なし'
      document.querySelector('.spec h2')!.textContent='ウミウシはいません'
      document.querySelector('.spec .latin')!.textContent=''
      document.getElementById('body-color')!.textContent='—'
      selectionChanged()
      return
    }
    selector.value=selected.id
    updatePosition()
    movementLabel.textContent=selected.drift ? '水面で泳ぐ・漂う' : selected.info.swims ? '這う・泳ぐ' : '砂底や岩を這う'
    selectionCaption.replaceChildren(selected.id+'　')
    selected.info.name.split('・').forEach((part,i)=>{
      if (i) selectionCaption.append('・',document.createElement('wbr'))
      selectionCaption.append(part)
    })
    specimenImage.alt=selected.info.name+'の模型'
    document.querySelector('.spec h2')!.textContent=selected.info.name
    document.querySelector('.spec .latin')!.textContent=selected.info.latin
    document.getElementById('body-color')!.textContent=selected.info.colors
    const [first,second]=selected.info.swatch
    swatch.style.background=
      `linear-gradient(90deg,${first} 55%,${second} 55%)`
    selectionChanged()
  }
  selector.onchange=()=>select(specimens[selector.selectedIndex])

  function replaceRoster(next:Specimen[]) {
    for (const specimen of specimens) if (!next.includes(specimen)) specimen.dispose()
    specimens.splice(0,specimens.length,...next)
    updateRoster()
    rosterChanged()
    if (selected && specimens.includes(selected)) {
      selector.value=selected.id
      updatePosition()
    } else select(specimens[0])
  }
  async function applyRoster(saved:Resident[]) {
    const missing=saved.filter(resident=>waiting.get(resident.number)?.kind!==resident.kind &&
      !specimens.some(specimen=>sameResident(specimen,resident)))
    const pixels=await prepareSkins(missing).skins
    // An earlier spacing or feeding transition can finish while the worker runs.
    // Match by number against the live population when committing the change.
    reconcile(saved,undefined,pixels && new Map(missing.map(({number},i)=>[number,pixels[i]])))
  }
  function reconcile(saved:Resident[],returningCrawler?:Crawl,prepared?:Map<number,MantlePixels>) {
    const next=specimens.filter(specimen=>saved.some(resident=>sameResident(resident,specimen)))
    for (const specimen of next) unconfirmed.delete(specimen)
    if (pendingRoster) feeding.refreshSpongeStatus()
    pendingRoster=undefined
    if (spacing && sameRoster(saved,spacing.saved)) return
    const interrupted=!!spacing
    spacing=undefined
    for (const [number,{kind,model}] of waiting) {
      if (saved.some(resident=>resident.number===number && resident.kind===kind)) continue
      model.dispose()
      waiting.delete(number)
    }
    if (!interrupted && sameRoster(saved,specimens)) return
    const nextScale=residentCrawlScale(saved.filter(resident=>resident.kind!=='dragon').length)
    const added:Specimen[]=[]
    for (const {kind,number} of saved) {
      if (next.some(specimen=>specimen.number===number)) continue
      const position=kind==='dragon'
        ? freeSurfaceOffset(start,next.flatMap(({drift})=>drift ? [drift.offset] : []),populationLimit,surfaceTime,feeding.jelly?.meal.food.position)
        : openPosition(next.flatMap(({crawl})=>crawl ? [crawl.progress] : []))
      const model=waiting.get(number)?.model ?? createModel(kind,number,prepared?.get(number))
      waiting.set(number,{kind,model})
      const specimen=createSpecimen(kind,number,model,position)
      added.push(specimen)
      next.push(specimen)
    }
    const order=new Map(saved.map(({number},index)=>[number,index]))
    next.sort((a,b)=>order.get(a.number)!-order.get(b.number)!)
    const ground=next.flatMap(({crawl})=>crawl ? [crawl] : [])
    const addedCrawler=added.find(specimen=>specimen.crawl)?.crawl
    const reflow=ground.length>0 && (!!addedCrawler || nextScale!==groundScale)
    const finish=()=>{
      groundScale=nextScale
      waiting.clear()
      for (const crawl of ground) crawl.slug.scale.setScalar(nextScale)
      for (const specimen of added) scene.add(specimen.slug)
      replaceRoster(next)
    }
    if ((!reflow && !interrupted) || !ground.length) { finish(); return }
    const {sponge}=feeding
    const active=sponge && next.includes(sponge.eater) ? sponge : undefined
    const anchor=active?.eater.crawl ?? returningCrawler ??
      (selected?.crawl && ground.includes(selected.crawl) ? selected.crawl : addedCrawler ?? ground[0])
    const initialScales=new Map(ground.map(crawl=>[crawl,crawl.slug.scale.x]))
    for (const crawl of ground) crawl.slug.scale.setScalar(nextScale)
    let plan=planCrawlerSpacing(ground,anchor,active?.meal.canPlace)
    const isNew=new Set(added.map(specimen=>specimen.crawl))
    const needsSpace=plan?.some(({crawl,delta})=>!isNew.has(crawl) && Math.abs(delta)>1e-9)
    if (active && !active.meal.onPatrol && (!plan || needsSpace)) {
      for (const [crawl,scale] of initialScales) crawl.slug.scale.setScalar(scale)
      pendingRoster=saved
      if (!plan) active.meal.returnToPatrol()
      feeding.refreshSpongeStatus(true)
      return
    }
    if (!plan) {
      feeding.cancelSponge()
      plan=planCrawlerSpacing(ground,anchor)!
    }
    for (const {crawl,target} of plan) if (isNew.has(crawl)) crawl.setProgress(target)
    for (const specimen of added) if (specimen.crawl) updatePose(specimen,0)
    const retained=plan.filter(({crawl})=>!isNew.has(crawl))
    const duration=Math.max(0,...retained.map(({crawl,delta})=>1.5*Math.abs(delta)*crawl.pathLength/crawlSpeed))
    if (duration<.001) { finish(); return }
    for (const [crawl,scale] of initialScales) crawl.slug.scale.setScalar(scale)
    let elapsed=0
    spacing={saved,finish,advance(seconds) {
      elapsed=Math.min(duration,elapsed+seconds)
      for (const specimen of added) if (specimen.drift) updatePose(specimen,seconds,!!spacing)
      const fraction=T.MathUtils.smoothstep(elapsed,0,duration)
      for (const {crawl,from,delta} of retained) {
        crawl.setProgress(T.MathUtils.euclideanModulo(from+delta*fraction,1))
        crawl.slug.scale.setScalar(T.MathUtils.lerp(initialScales.get(crawl)!,nextScale,fraction))
      }
      return elapsed===duration
    }}
    replaceRoster(next.filter(specimen=>!added.includes(specimen)))
  }

  let timeSinceStart=Infinity
  function allowAutomaticStart() {
    if (timeSinceStart<4) return false
    timeSinceStart=0
    return true
  }
  function wakeSelected() {
    if (!selected) return
    const feedingStatus=feeding.statusFor(selected)
    let started=false
    if (!feedingStatus) {
      const {crawl,drift,slug}=selected
      const meal=feeding.sponge?.meal
      started=drift?.wake() ?? crawl?.wake(leaders.get(crawl)?.progress,leaders.size,
        meal ? (from,to)=>meal.canPass(from,to,slug,meal.patrolGround(slug)) : undefined) ?? false
      if (started && crawl) timeSinceStart=0
    }
    wakeStatus.textContent=feedingStatus ?? selected.id+(started ? ' が反応しました' : ' は活動中です')
    window.clearTimeout(clearStatus)
    clearStatus=window.setTimeout(()=>{wakeStatus.textContent=''},3000)
  }
  document.getElementById('wake')!.onclick=wakeSelected

  function advance(seconds:number) {
    timeSinceStart+=seconds
    surfaceTime+=seconds
    const returningCrawler=pendingRoster ? feeding.sponge?.eater.crawl : undefined
    const admitted=spacing?.advance(seconds)
    feeding.reconsiderSponge(seconds)
    for(const specimen of specimens) updatePose(specimen,seconds,!!spacing)
    if (spacing && admitted) {
      const {finish}=spacing
      spacing=undefined
      finish()
      refreshPopulation()
    }
    sandTrails.advance(seconds)
    if (pendingRoster && (!feeding.sponge || feeding.sponge.meal.onPatrol)) {
      reconcile(pendingRoster,returningCrawler)
      refreshPopulation()
    }
  }
  function tap(root:T.Object3D|null) {
    const index=roots.findIndex(slug=>slug===root)
    if (index>=0 && specimens[index]!==selected) select(specimens[index])
    wakeSelected()
  }
  return {connect,roots,specimens,advance,tap,restorePortrait,surfaceSwimmer,feeding,
    get selected(){return selected},
    get observationLabel(){
      if (!selected) return 'なし'
      return unconfirmed.has(selected) ? selected.info.name+'（仮表示）' : selected.id+' '+selected.info.name
    }}
}
