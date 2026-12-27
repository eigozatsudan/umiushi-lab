import * as T from 'three'
import {createSpecimenPanel} from './specimenPanel'
import {createPoseUpdater} from './specimenPose'
import type {createGroundHeight} from './ground'
import {crawlSpeed, residentCrawlScale, planCrawlerSpacing} from './crawl'
import type {createAquarium} from './aquarium'
import type {createPortraitRenderer} from './portrait'
import type {MantlePixels} from './mantleSkin'
import {createSpecimenFactory, type Crawl, type Specimen} from './specimen'
import {createFeedingController} from './feedingController'
import {setupPopulationEditor} from './population'
import {sameResident, sameRoster, type Resident} from './populationStore'

export function createSpecimenManager(scene:T.Scene,aquarium:ReturnType<typeof createAquarium>,
  heightAt:ReturnType<typeof createGroundHeight>,surfaceSwimmers:T.Group[],residents:Resident[],
  moonReflection:T.Uniform<number>,takePortrait:ReturnType<typeof createPortraitRenderer>,reduced:MediaQueryList,
  provisional=false,skins?:MantlePixels[]) {
  const factory=createSpecimenFactory(aquarium,heightAt,moonReflection,reduced)
  const {specimens,groundScale:initialScale}=factory.initial(residents,skins)
  let groundScale=initialScale, surfaceTime=0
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
  const panel=createSpecimenPanel(specimens,select,wakeSelected,takePortrait)
  function select(subject:Specimen|undefined) {
    selected=subject
    panel.show(selected)
    selectionChanged()
  }

  function updateRoster() {
    feeding.updateRoster(!!spacing)
    surfaceSwimmers.splice(0,surfaceSwimmers.length,...specimens.filter(specimen=>specimen.drift).map(specimen=>specimen.slug))
    groundResidents.splice(0,groundResidents.length,...specimens.filter(specimen=>specimen.crawl).map(specimen=>specimen.slug))
    roots.splice(0,roots.length,...specimens.map(specimen=>specimen.slug))
    panel.updateRoster(selected)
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

  function replaceRoster(next:Specimen[]) {
    for (const specimen of specimens) if (!next.includes(specimen)) specimen.dispose()
    specimens.splice(0,specimens.length,...next)
    updateRoster()
    rosterChanged()
    if (!selected || !specimens.includes(selected)) select(specimens[0])
  }
  async function applyRoster(saved:Resident[]) {
    await factory.prepare(saved,specimens)
    reconcile(saved)
  }
  function reconcile(saved:Resident[],returningCrawler?:Crawl) {
    const next=specimens.filter(specimen=>saved.some(resident=>sameResident(resident,specimen)))
    for (const specimen of next) unconfirmed.delete(specimen)
    if (pendingRoster) feeding.refreshSpongeStatus()
    pendingRoster=undefined
    if (spacing && sameRoster(saved,spacing.saved)) return
    const interrupted=!!spacing
    spacing=undefined
    if (!interrupted && sameRoster(saved,specimens)) return
    const nextScale=residentCrawlScale(saved.filter(resident=>resident.kind!=='dragon').length)
    const added:Specimen[]=[]
    for (const resident of saved) {
      if (next.some(specimen=>sameResident(specimen,resident))) continue
      const specimen=factory.add(resident,next,groundScale,surfaceTime,feeding.jelly?.meal.food.position)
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
      factory.admit()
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
    panel.showWakeStatus(feedingStatus ?? selected.id+(started ? ' が反応しました' : ' は活動中です'))
  }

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
  return {connect,roots,specimens,advance,tap,surfaceSwimmer,feeding,
    restorePortrait:()=>panel.restorePortrait(selected),
    get selected(){return selected},
    get observationLabel(){
      if (!selected) return 'なし'
      return unconfirmed.has(selected) ? selected.info.name+'（仮表示）' : selected.id+' '+selected.info.name
    }}
}
