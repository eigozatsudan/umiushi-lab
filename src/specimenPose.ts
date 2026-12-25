import * as T from 'three'
import {crawlSpeed, type createCrawl} from './crawl'
import {createSandTrails} from './sandTrails'
import type {createAquarium} from './aquarium'
import type {createFeedingController} from './feedingController'
import type {Specimen} from './specimenManager'

type Crawl=ReturnType<typeof createCrawl>

export function createPoseUpdater(aquarium:ReturnType<typeof createAquarium>,
  feeding:ReturnType<typeof createFeedingController>,leaders:Map<Crawl,Crawl>,
  reduced:MediaQueryList,allowAutomaticStart:()=>boolean) {
  const {heightAt}=aquarium
  const sandTrails=createSandTrails(aquarium.floor)
  const foot=new T.Vector3()
  function updatePose(specimen:Specimen,seconds:number,spacing=false) {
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
    if (!reduced.matches) {
      specimen.phase=specimen.drift?.phase ?? (specimen.phase+seconds*(.28+.52*activity))%(2*Math.PI)
      // Drive the contraction by distance travelled in body coordinates.
      // A planted animal can keep sampling with its head without paddling in place.
      if (specimen.crawl && seconds>0) {
        const {x,z}=specimen.slug.position
        const travel=Math.hypot(x-previousX,z-previousZ)/specimen.slug.scale.x
        specimen.footPhase=(specimen.footPhase+7.6*travel*(1-swim))%(2*Math.PI)
      }
    }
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
      {probe:specimen.probe,stroke:reduced.matches ? 0 : stroke,tailTurn:specimen.tailTurn,fanPulse:specimen.drift?.fanPulse,
        footPhase:specimen.crawl ? specimen.footPhase : undefined,swimPhase:specimen.crawl?.swimPhase})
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
    specimen.drift?.settle(specimen.footPosition)
    specimen.poseBite()
    if (jelly?.eater===specimen) jelly.meal.holdAtMouth(specimen.mouthPosition)
    if (grazing && !spacing) feeding.graze(specimen,grazing,seconds,priorGround!,wasWaiting!)
  }

  return {updatePose,sandTrails}
}
