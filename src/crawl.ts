import * as T from 'three'

import type {createAquarium} from './aquarium'

// Reserve enough of the circuit for the widest mantle and projecting feelers,
// including at the bends. Leave part of the circuit free for movement at capacity.
const uncrowdedGap=.09
export const crawlSpeed=.0575
function minimumCrawlGap(count:number) {
  return Math.min(uncrowdedGap,.96/Math.max(1,count))
}

export function residentCrawlScale(count:number) {
  return .45*(minimumCrawlGap(count)/uncrowdedGap)
}

type Crawler=ReturnType<typeof createCrawl>
type CrawlAction='crawl'|'pause'|'stretch'|'swim'

export function planCrawlerSpacing(crawlers:Crawler[],anchor:Crawler,canPlace?:(point:T.Vector3,resident:T.Group)=>boolean) {
  const origin=anchor.progress
  const ahead=crawlers.filter(crawl=>crawl!==anchor)
    .map(crawl=>({crawl,offset:T.MathUtils.euclideanModulo(crawl.progress-origin,1)}))
    .sort((a,b)=>a.offset-b.offset)
  const gap=minimumCrawlGap(crawlers.length)
  const order=[anchor,...ahead.map(({crawl})=>crawl)]
  const offsets=[0]
  let previous=0
  for (const [i,{offset}] of ahead.entries()) {
    // Keep room for the remaining animals and the wrap back to the anchor.
    const next=T.MathUtils.clamp(offset,previous+gap,1-(ahead.length-i)*gap)
    offsets.push(next)
    previous=next
  }
  let positions=offsets.map(offset=>(origin+offset)%1)
  const point=new T.Vector3()
  if (canPlace && !order.every((crawl,i)=>canPlace(crawl.pointAt(positions[i],point),crawl.slug))) {
    // Fit the circular order around the feeding animal and the remaining sponge.
    // Work backwards first to reserve enough clear slots for the end of the line.
    const steps=600, stride=Math.ceil(gap*steps-1e-9)
    const clear=order.map(crawl=>Array.from({length:steps},(_,i)=>
      canPlace(crawl.pointAt((origin+i/steps)%1,point),crawl.slug)))
    if (!clear[0][0]) return
    const slots=[0]
    let end=steps-stride
    for (let i=order.length-1;i>0;i--) {
      while (end>=i*stride && !clear[i][end]) end--
      if (end<i*stride) return
      slots[i]=end
      end-=stride
    }
    for (let i=1;i<order.length;i++) {
      let slot=T.MathUtils.clamp(Math.round(offsets[i]*steps),slots[i-1]+stride,slots[i])
      while (!clear[i][slot]) slot++
      slots[i]=slot
    }
    positions=slots.map(slot=>(origin+slot/steps)%1)
  }
  return order.map((crawl,i)=>{
    const from=crawl.progress
    const target=positions[i]
    const delta=i===0 ? 0 : T.MathUtils.euclideanModulo(target-origin,1)-ahead[i-1].offset
    return {crawl,from,target,delta}
  })
}

export function spaceCrawlers(crawlers:Crawler[],anchor:Crawler,canPlace?:(point:T.Vector3,resident:T.Group)=>boolean) {
  const plan=planCrawlerSpacing(crawlers,anchor,canPlace)
  if (!plan) return false
  for (const {crawl,target,delta} of plan) if (Math.abs(delta)>1e-12) crawl.setProgress(target)
  return true
}

export function createRestSchedule(count: number) {
  const delays: number[] = []
  let delay = T.MathUtils.randFloat(2, 5)
  for (let i = 0; i < count; i++) {
    delays.push(delay)
    delay += T.MathUtils.randFloat(7, 14)
  }
  for (let i = delays.length - 1; i > 0; i--) {
    const j = T.MathUtils.randInt(0, i)
    ;[delays[i], delays[j]] = [delays[j], delays[i]]
  }
  return delays
}

export function createCrawl(slug: T.Group, aquarium: ReturnType<typeof createAquarium>,
  start = Math.random(), initialRest = T.MathUtils.randFloat(6, 10), canSwim = false, scale = .76) {
  const {centerRock, leftRock, rightRock} = aquarium
  const path = new T.CatmullRomCurve3([
    centerRock.position.clone(),
    new T.Vector3(1.7, 0, 1.55),
    new T.Vector3(2.95, 0, .95),
    rightRock.position.clone(),
    new T.Vector3(1.65, 0, -1.7),
    new T.Vector3(-.65, 0, -1.45),
    leftRock.position.clone(),
    new T.Vector3(-2.65, 0, .55),
    new T.Vector3(-1.65, 0, 1.45),
  ], true)
  const length = path.getLength()
  const tangent = new T.Vector3()
  const ahead = new T.Vector3()
  let bend=0
  let distance = start * length
  let elapsed = 0
  let moving = false
  let boutTime = 0
  let duration = initialRest
  const transition = 2
  slug.scale.setScalar(scale)
  slug.rotation.order = 'YXZ'

  let action:CrawlAction='crawl'
  const responses:CrawlAction[]=canSwim ? ['crawl','pause','stretch','swim'] : ['crawl','pause','stretch']
  let remainingResponses:CrawlAction[]=[]
  let lastResponse:CrawlAction|undefined
  let responding=false
  let wakeAge=Infinity, priorReflex=0
  function reflex() {
    const close=T.MathUtils.smoothstep(wakeAge,0,.32)
    const release=T.MathUtils.smootherstep(wakeAge,.38,2.8)
    return T.MathUtils.lerp(priorReflex,1,close)*(1-release)
  }
  let nextSwim = canSwim
  let swimRoom=0
  let entryEffort = 0
  function activityAt(time: number) {
    if (!moving) return 0
    const start = T.MathUtils.lerp(entryEffort,action==='stretch' ? .8 : 1,T.MathUtils.smoothstep(time,0,transition))
    return start*T.MathUtils.smoothstep(duration-time,0,transition)
  }
  function strokeAmount() {
    if (action!=='swim' || !moving) return 0
    // Ease off the beat together with the lift when another crawler blocks the way.
    return swimRoom*T.MathUtils.smoothstep(Math.min(boutTime,duration-boutTime),0,1.7)
  }
  // A full body flexion lasts about four seconds. The mantle waves and
  // the small changes in forward speed use the same clock.
  function swimPhase(time:number) {
    return time*Math.PI/2
  }
  function swimAmount() {
    if (action!=='swim' || !moving) return 0
    // Let the mantle start a stroke against the ground before the foot releases.
    const glide=1-.075*T.MathUtils.smoothstep(Math.sin(swimPhase(boutTime)),0,1)
    return swimRoom*glide*T.MathUtils.smootherstep(boutTime,1.2,6.2)*T.MathUtils.smootherstep(duration-boutTime,0,4.8)
  }
  function inspect(time:number) {
    // Briefly slow and sample the substrate in the middle of a longer crawl.
    if (action!=='crawl') return 0
    const peak=duration*(.5+.12*Math.sin(start*2*Math.PI))
    return T.MathUtils.smoothstep(duration,14,22)*(1-T.MathUtils.smootherstep(Math.abs(time-peak),.3,2.6))
  }
  function strideAt(time:number) {
    if (action==='stretch') return entryEffort>0 ? 1-T.MathUtils.smoothstep(time,0,transition) : 0
    if (action==='pause') return T.MathUtils.smoothstep(Math.abs(time-duration/2),1,3)
    return 1-.55*inspect(time)
  }
  // A brief look ahead as the foot starts moving, or a longer search while
  // planted. Leave time to lower the head before resuming a stride.
  function probeAmount() {
    if (!moving || action==='swim') return 0
    const rise=T.MathUtils.smootherstep(boutTime,.25,1.65)
    if (action==='stretch') return rise*T.MathUtils.smootherstep(duration-boutTime,0,1.65)
    const start=.65*(1-entryEffort)*rise*(1-T.MathUtils.smootherstep(boutTime,1.65,3.8))
    const pause=action==='pause' ? 1-T.MathUtils.smootherstep(Math.abs(boutTime-duration/2),.4,2.5) : 0
    return Math.max(start,pause,.36*inspect(boutTime))
  }
  function startBout(next:CrawlAction, effort:number) {
    entryEffort = effort
    action = next
    nextSwim = canSwim && action!=='swim'
    responding=false
    moving = true
    boutTime = 0
    duration = action==='stretch' ? T.MathUtils.randFloat(4,7) : T.MathUtils.randFloat(12,28)
  }
  const candidate=new T.Vector3()
  function forwardRoom(leaderProgress:number|undefined,count:number) {
    if (leaderProgress===undefined) return Infinity
    const gap=T.MathUtils.euclideanModulo(leaderProgress-distance/length,1)*length
    const stop=Math.min(3.48*slug.scale.x,minimumCrawlGap(count)*length)
    return Math.max(0,gap-stop)
  }
  function wake(leaderProgress?:number,count=1,canMove?:(from:T.Vector3,to:T.Vector3)=>boolean) {
    const blocked=forwardRoom(leaderProgress,count)<.015 ||
      (canMove && !canMove(slug.position,path.getPointAt((distance/length+.001)%1,candidate)))
    if (moving && (action==='swim' || (responding && (!blocked || action==='stretch')))) return false
    priorReflex=reflex()
    wakeAge=0
    if (blocked) {
      startBout('stretch',0)
      responding=true
      return true
    }
    if (!remainingResponses.length) remainingResponses=responses.slice()
    const choices=remainingResponses.filter(response=>response!==lastResponse)
    const next=choices[T.MathUtils.randInt(0,choices.length-1)]
    remainingResponses.splice(remainingResponses.indexOf(next),1)
    lastResponse=next
    startBout(next,activityAt(boutTime))
    responding=true
    return true
  }

  let passage=1
  function passageEffort() {
    return T.MathUtils.smoothstep(passage,0,1)
  }
  function advance(seconds: number, leaderProgress?: number, canStart = () => true, crawlerCount = 1,
    canMove?:(from:T.Vector3,to:T.Vector3)=>boolean, holdPatrol=false) {
    // A feeding detour reserves the patrol slot but must not freeze a wake reflex.
    wakeAge+=seconds
    // Leave enough room for a full tank to keep circulating at its average spacing.
    const spacing = length / Math.max(1,crawlerCount)
    const stop = Math.min(3.48*slug.scale.x,minimumCrawlGap(crawlerCount)*length)
    let roomToMove=forwardRoom(leaderProgress,crawlerCount)
    const pace=T.MathUtils.smoothstep(roomToMove,0,Math.min(4.14*slug.scale.x,.99*spacing)-stop)
    let remaining = holdPatrol ? 0 : seconds
    while (remaining > 0) {
      const step = Math.min(remaining, duration-boutTime)
      // Settle gradually behind a resting neighbour, then lift again as the gap opens.
      swimRoom+=T.MathUtils.clamp(pace-swimRoom,-step*.32,step*.32)
      const effort = activityAt(boutTime + step/2)
      const pulse = Math.sin((elapsed + step/2) * .8+start*2*Math.PI)
      const thrust=.15+.045*Math.cos(2*swimPhase(boutTime+step/2))
      const speed=crawlSpeed+.005*pulse+thrust*swimAmount()
      let travel=Math.min(roomToMove,step * pace * effort * strideAt(boutTime+step/2) * speed)
      const blocked=travel>0 && canMove && !canMove(slug.position,path.getPointAt(((distance+travel)%length)/length,candidate))
      passage=T.MathUtils.clamp(passage+(blocked ? -step : step)/transition,0,1)
      travel*=blocked ? 0 : passageEffort()
      distance = (distance + travel) % length
      roomToMove-=travel
      elapsed += step
      boutTime += step
      remaining -= step
      if (boutTime >= duration) {
        if (moving) {
          moving = false
          duration = T.MathUtils.randFloat(6, 18)
        } else if (canStart()) {
          startBout(nextSwim ? 'swim' : 'crawl',0)
        } else {
          duration = T.MathUtils.randFloat(2, 5)
        }
        boutTime = 0
      }
    }
    const progress = distance / length
    path.getPointAt(progress, slug.position)
    slug.position.y = 0
    path.getTangentAt(progress, tangent)
    slug.rotation.y = Math.atan2(-tangent.z, tangent.x)
    // The nose follows the bend about half a body length ahead of the foot.
    path.getPointAt((progress+1.3*slug.scale.x/length)%1,ahead).sub(slug.position)
    const lateral=ahead.x*tangent.z-ahead.z*tangent.x
    bend=T.MathUtils.clamp(lateral/(.28*slug.scale.x),-1,1)
    // A planted animal can flex its body even when the animal ahead is resting.
    return T.MathUtils.lerp(1,pace,strideAt(boutTime)) * activityAt(boutTime) * passageEffort()
  }
  return {slug, advance, wake, pathLength:length, pointAt:(progress:number,out:T.Vector3)=>path.getPointAt(progress,out),
    resumeCrawl(effort:number) { startBout('crawl',effort) },
    setProgress(progress:number) { distance=progress*length },
    get bend() { return bend }, get reflex() { return reflex() }, get probe() { return probeAmount() },
    get stride() { return strideAt(boutTime) },
    get swimPhase() { return swimPhase(boutTime) },
    get swim() { return swimAmount()*passageEffort() }, get stroke() { return strokeAmount()*passageEffort() }, get progress() { return distance / length }}
}
