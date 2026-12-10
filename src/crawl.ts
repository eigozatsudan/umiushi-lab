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

export function spaceCrawlers(crawlers:Crawler[],anchor:Crawler,canPlace?:(point:T.Vector3,resident:T.Group)=>boolean) {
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
    if (!clear[0][0]) return false
    const slots=[0]
    let end=steps-stride
    for (let i=order.length-1;i>0;i--) {
      while (end>=i*stride && !clear[i][end]) end--
      if (end<i*stride) return false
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
  order.forEach((crawl,i)=>{if (Math.abs(positions[i]-crawl.progress)>1e-12) crawl.setProgress(positions[i])})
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
  let distance = start * length
  let elapsed = 0
  let moving = false
  let boutTime = 0
  let duration = initialRest
  const transition = 2
  slug.scale.setScalar(scale)
  slug.rotation.order = 'YXZ'

  let swimming = false
  let nextSwim = canSwim
  let entryEffort = 0
  function activityAt(time: number) {
    if (!moving) return 0
    const start = T.MathUtils.lerp(entryEffort,1,T.MathUtils.smoothstep(time,0,transition))
    return start*T.MathUtils.smoothstep(duration-time,0,transition)
  }
  function strokeAmount() {
    return swimming && moving ? T.MathUtils.smoothstep(Math.min(boutTime,duration-boutTime),0,1.7) : 0
  }
  function swimAmount() {
    if (!swimming || !moving) return 0
    // Let the mantle start a stroke against the ground before the foot releases.
    return T.MathUtils.smootherstep(boutTime,1.2,6.2)*T.MathUtils.smootherstep(duration-boutTime,0,4.8)
  }
  function startBout(swim:boolean, effort:number) {
    entryEffort = effort
    swimming = swim
    nextSwim = canSwim && !swimming
    moving = true
    boutTime = 0
    duration = T.MathUtils.randFloat(12, 28)
  }
  function wake(requestSwim = false) {
    if (moving && !(requestSwim && canSwim && !swimming)) return false
    startBout(canSwim && (requestSwim || nextSwim),activityAt(boutTime))
    return true
  }

  const candidate=new T.Vector3()
  let passage=1
  function passageEffort() {
    return T.MathUtils.smoothstep(passage,0,1)
  }
  function advance(seconds: number, leaderProgress?: number, canStart = () => true, crawlerCount = 1,
    canMove?:(from:T.Vector3,to:T.Vector3)=>boolean) {
    const gap = leaderProgress === undefined ? length : ((leaderProgress-distance/length+1)%1)*length
    // Leave enough room for a full tank to keep circulating at its average spacing.
    const spacing = length / Math.max(1,crawlerCount)
    const stop = Math.min(3.48*slug.scale.x,minimumCrawlGap(crawlerCount)*length)
    const pace = T.MathUtils.smoothstep(gap,stop,Math.min(4.14*slug.scale.x,.99*spacing))
    let roomToMove = leaderProgress===undefined ? Infinity : Math.max(0,gap-stop)
    let remaining = seconds
    while (remaining > 0) {
      const step = Math.min(remaining, duration-boutTime)
      const effort = activityAt(boutTime + step/2)
      const pulse = Math.sin((elapsed + step/2) * .8)
      let travel=Math.min(roomToMove,step * pace * effort * (crawlSpeed + .01 * pulse + .15 * swimAmount()))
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
          wake()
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
    return pace * activityAt(boutTime) * passageEffort()
  }
  return {slug, advance, wake, pointAt:(progress:number,out:T.Vector3)=>path.getPointAt(progress,out),
    resumeCrawl(effort:number) { startBout(false,effort) },
    setProgress(progress:number) { distance=progress*length },
    get swim() { return swimAmount()*passageEffort() }, get stroke() { return strokeAmount()*passageEffort() }, get progress() { return distance / length }}
}
