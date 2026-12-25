import * as T from 'three'
import {createSandTrails} from './sandTrails'
import type {createGroundHeight} from './ground'
import {createCrawl, createRestSchedule, crawlSpeed, residentCrawlScale, planCrawlerSpacing} from './crawl'
import type {createAquarium} from './aquarium'
import type {createPortraitRenderer} from './portrait'
import {addSkinReflections} from './waterLight'
import {createFeedingController} from './feedingController'
import {species, type Species} from './species'
import {createSurfaceDrift, freeSurfaceOffset} from './surfaceDrift'
import {createSeaSlug} from './seaSlug'
import {setupPopulationEditor} from './population'
import {populationLimit, type Resident} from './populationStore'

type Crawl=ReturnType<typeof createCrawl>
export type Specimen=Resident & ReturnType<typeof createSeaSlug> & {
  crawl?:Crawl
  drift?:ReturnType<typeof createSurfaceDrift>
  phase:number
  gait:number
  turn:number
  tailTurn:number
  probe:number
  photo:string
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
  provisional=false) {
  const sandTrails=createSandTrails(aquarium.floor)
  const foot=new T.Vector3()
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
  function createSpecimen(kind:Species,number:number,position:number,rest?:number):Specimen {
    const info=species[kind]
    const model=createSeaSlug(number-1,kind)
    const {slug}=model
    slug.traverse(part => {
      if (!(part instanceof T.Mesh)) return
      part.castShadow = part.receiveShadow = true
      if (part.material instanceof T.MeshStandardMaterial) addSkinReflections(part.material,moonReflection)
    })
    const drift=kind==='dragon' ? createSurfaceDrift(slug,position,surfaceTime) : undefined
    const crawl=drift ? undefined : createCrawl(slug,aquarium,position,rest,info.swims,groundScale)
    const phase=drift?.phase ?? position*2*Math.PI
    crawl?.advance(0)
    const gait=drift?.advance(0,reduced.matches) ?? 0
    model.poseBody(phase,reduced.matches ? .08 : .08+.92*gait,drift?.crossflow,0,0,0,{tailTurn:0})
    if (crawl) model.settleOnGround(heightAt)
    const id='#'+String(number).padStart(3,'0')
    return {...model, crawl, drift, phase, gait, turn:0, tailTurn:0, probe:0, photo:'', id, number, info, kind}
  }
  const specimens=residents.map(({kind,number})=>{
    if (kind==='dragon') {
      const slot=Math.floor(surfaceIndex++*populationLimit/surfaceCount)
      return createSpecimen(kind,number,(start+slot/populationLimit)%1)
    }
    const position=(start+groundIndex/groundCount)%1
    return createSpecimen(kind,number,position,initialRests[groundIndex++])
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
  let pendingRoster:Resident[]|undefined
  let spacing:{saved:Resident[], added:Specimen[], advance:(seconds:number)=>boolean, finish:()=>void}|undefined
  const sameRoster=(a:Resident[],b:Resident[])=>a.length===b.length && a.every(({number,kind},i)=>b[i].number===number && b[i].kind===kind)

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
    refreshPopulation=setupPopulationEditor(specimens,()=>selected?.number,reconcile,()=>!!spacing)
  }

  const wakeStatus=document.getElementById('wake-status')!
  let clearStatus=0
  function showPortrait() {
    if (!selected) return
    moonReflection.value=0
    selected.photo ||= takePortrait(selected.slug,selected.kind)
    if (selected.photo) specimenImage.src=selected.photo
    else specimenImage.removeAttribute('src')
  }
  function select(specimen:Specimen|undefined){
    selected=specimen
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
      specimenImage.removeAttribute('src')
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
    showPortrait()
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
  function reconcile(saved:Resident[],returningCrawler?:Crawl) {
    for (const specimen of specimens) {
      if (saved.some(r=>r.number===specimen.number && r.kind===specimen.kind)) unconfirmed.delete(specimen)
    }
    if (pendingRoster) feeding.refreshSpongeStatus()
    pendingRoster=undefined
    if (spacing && sameRoster(saved,spacing.saved)) return
    const interrupted=!!spacing
    if (spacing) {
      for (const specimen of spacing.added) specimen.dispose()
      spacing=undefined
    }
    if (!interrupted && sameRoster(saved,specimens)) return
    const nextScale=residentCrawlScale(saved.filter(resident=>resident.kind!=='dragon').length)
    const next=specimens.filter(specimen=>saved.some(({number,kind})=>number===specimen.number && kind===specimen.kind))
    const added:Specimen[]=[]
    for (const {kind,number} of saved) {
      if (next.some(specimen=>specimen.number===number)) continue
      const position=kind==='dragon'
        ? freeSurfaceOffset(start,next.flatMap(({drift})=>drift ? [drift.offset] : []),populationLimit,surfaceTime,feeding.jelly?.meal.food.position)
        : openPosition(next.flatMap(({crawl})=>crawl ? [crawl.progress] : []))
      const specimen=createSpecimen(kind,number,position)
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
      for (const specimen of added) specimen.dispose()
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
    spacing={saved,added,finish,advance(seconds) {
      elapsed=Math.min(duration,elapsed+seconds)
      for (const specimen of added) if (specimen.drift) updatePose(specimen,seconds)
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

  function updatePose(specimen:Specimen,seconds:number) {
    const {x:previousX,z:previousZ}=specimen.slug.position
    let activity=0, swim=0, stroke=0, grasp=0
    const {sponge,jelly}=feeding
    const grazing=sponge?.eater===specimen ? sponge.meal : undefined
    const priorGround=grazing?.stage
    const wasWaiting=grazing?.waiting
    if(specimen.drift){
      const meal=jelly?.eater===specimen ? jelly.meal : undefined
      const prey=meal?.stage==='approaching' ? meal.food.position : undefined
      activity=specimen.drift.advance(seconds,reduced.matches,!!meal,prey)
      if (meal) grasp=feeding.advanceJelly(specimen,meal,seconds,specimen.drift.progress,reduced.matches)
    }else if(specimen.crawl){
      if (spacing) {
        // The layout sets patrol progress. Let an existing swim or stretch wind down.
        const effort=specimen.crawl.advance(seconds,specimen.crawl.progress,()=>false,leaders.size)
        const distance=Math.hypot(specimen.slug.position.x-previousX,specimen.slug.position.z-previousZ)
        activity=Math.max(effort,seconds>0 ? Math.min(1,distance/(seconds*crawlSpeed)) : 0)
        swim=specimen.crawl.swim
        stroke=specimen.crawl.stroke
      } else {
        const leader=leaders.get(specimen.crawl)
        const meal=sponge?.meal
        activity=specimen.crawl.advance(seconds,leader?.progress,allowAutomaticStart,leaders.size,
          meal ? (from,to)=>meal.canPass(from,to,specimen.slug,meal.patrolGround(specimen.slug)) : undefined,
          !!grazing && !wasWaiting)
        if (grazing) {
          activity=grazing.advance(seconds,specimen.slug.position,specimen.slug.rotation.y,activity)
          if (grazing.stage==='finished' || (grazing.waiting && !wasWaiting)) specimen.crawl.resumeCrawl(activity)
        }
        swim=specimen.crawl.swim
        stroke=specimen.crawl.stroke
      }
    }
    const patrol=!spacing && !grazing ? specimen.crawl : undefined
    const probe=patrol?.probe ?? 0
    specimen.probe=T.MathUtils.damp(specimen.probe,probe,5,seconds)
    if (reduced.matches || (!probe && specimen.probe<.001)) specimen.probe=0
    // During a pause most of the motion moves to the head and feelers.
    // Layout speed may change instantly when spacing starts or ends. Ease the
    // deformation independently, without moving the foot off its assigned path.
    const targetGait=activity*(.28+.72*(patrol?.stride ?? 1))
    const step=2*seconds
    const gait=specimen.gait=specimen.crawl && !reduced.matches
      ? specimen.gait+T.MathUtils.clamp(targetGait-specimen.gait,-step,step)
      : targetGait
    if (!reduced.matches) specimen.phase=specimen.drift?.phase ??
      (specimen.phase+seconds*(.28+.52*activity+1.35*stroke))%(2*Math.PI)
    const pathTurn=(specimen.crawl?.bend ?? 0)*gait
    const search=Math.sin(2*specimen.phase+specimen.number%13)
    const turn=specimen.drift ? specimen.drift.steering*(1-grasp)
      : grazing && !grazing.onPatrol ? grazing.steering : T.MathUtils.lerp(pathTurn,search,specimen.probe)
    // Ease between the patrol curve and a feeding turn, then let the foot rest.
    specimen.turn=T.MathUtils.damp(specimen.turn,turn,5,seconds)
    if (reduced.matches || (!turn && Math.abs(specimen.turn)<.001)) specimen.turn=0
    // Let a bend travel down the foot. A planted head sweep leaves the tail in place.
    const trailing=specimen.drift ? T.MathUtils.clamp(specimen.drift.crossflow-.65*specimen.turn,-1,1)
      : specimen.turn*(1-specimen.probe)
    specimen.tailTurn=T.MathUtils.damp(specimen.tailTurn,trailing,1.15,seconds)
    if (reduced.matches || (!trailing && Math.abs(specimen.tailTurn)<.001)) specimen.tailTurn=0
    const reflex=specimen.crawl?.reflex ?? specimen.drift?.reflex ?? 0
    specimen.poseBody(specimen.phase,reduced.matches ? .08 : .08+.92*Math.max(gait,stroke),
      specimen.drift?.crossflow,grasp,specimen.turn,reduced.matches ? 0 : reflex,
      {probe:specimen.probe,stroke:reduced.matches ? 0 : stroke,tailTurn:specimen.tailTurn,fanPulse:specimen.drift?.fanPulse})
    if (specimen.crawl) {
      specimen.settleOnGround(sponge?.meal.patrolGround(specimen.slug) ?? heightAt,swim)
      const {x,z}=specimen.slug.position
      if (seconds>0 && swim===0 && (x!==previousX || z!==previousZ)) {
        specimen.footPosition(foot)
        const contact=heightAt.contactAt(foot.x,foot.z)
        // The foot can bridge exposed sand while the mantle is clearing a ledge.
        if (contact.mesh===aquarium.floor && foot.y-contact.height<.025) {
          sandTrails.press(foot.x,foot.z,specimen.footRadius*specimen.slug.scale.x)
        }
      }
    }
    specimen.poseBite()
    if (grazing && !spacing) feeding.graze(specimen,grazing,seconds,priorGround!,wasWaiting!)
  }

  function advance(seconds:number) {
    timeSinceStart+=seconds
    surfaceTime+=seconds
    const returningCrawler=pendingRoster ? feeding.sponge?.eater.crawl : undefined
    const admitted=spacing?.advance(seconds)
    feeding.reconsiderSponge(seconds)
    for(const specimen of specimens) updatePose(specimen,seconds)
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
  return {connect,roots,specimens,advance,tap,showPortrait,surfaceSwimmer,feeding,
    get selected(){return selected},
    get observationLabel(){
      if (!selected) return 'なし'
      return unconfirmed.has(selected) ? selected.info.name+'（仮表示）' : selected.id+' '+selected.info.name
    }}
}
