import * as T from 'three'

import type {createAquarium} from './aquarium'

// Reserve enough of the circuit for the widest mantle and projecting feelers,
// including at the bends. Leave part of the circuit free for movement at capacity.
const uncrowdedGap=.09
function minimumCrawlGap(count:number) {
  return Math.min(uncrowdedGap,.96/Math.max(1,count))
}

export function residentCrawlScale(count:number) {
  return .45*(minimumCrawlGap(count)/uncrowdedGap)
}

type Crawler=ReturnType<typeof createCrawl>

export function spaceCrawlers(crawlers:Crawler[],anchor:Crawler) {
  const origin=anchor.progress
  const ahead=crawlers.filter(crawl=>crawl!==anchor)
    .map(crawl=>({crawl,offset:T.MathUtils.euclideanModulo(crawl.progress-origin,1)}))
    .sort((a,b)=>a.offset-b.offset)
  const gap=minimumCrawlGap(crawlers.length)
  let previous=0
  for (const [i,{crawl,offset}] of ahead.entries()) {
    // Keep room for the remaining animals and the wrap back to the anchor.
    const next=T.MathUtils.clamp(offset,previous+gap,1-(ahead.length-i)*gap)
    if (Math.abs(next-offset)>1e-12) crawl.setProgress((origin+next)%1)
    previous=next
  }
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
  function wake(requestSwim = false) {
    if (moving && !(requestSwim && canSwim && !swimming)) return false
    entryEffort = activityAt(boutTime)
    swimming = canSwim && (requestSwim || nextSwim)
    nextSwim = canSwim && !swimming
    moving = true
    boutTime = 0
    duration = T.MathUtils.randFloat(12, 28)
    return true
  }

  const candidate=new T.Vector3()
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
      let travel=Math.min(roomToMove,step * pace * effort * (.0575 + .01 * pulse + .15 * swimAmount()))
      if (canMove && travel>0 && !canMove(slug.position,path.getPointAt(((distance+travel)%length)/length,candidate))) travel=0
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
    return pace * activityAt(boutTime)
  }
  return {advance, wake, setProgress(progress:number) { distance=progress*length },
    get swim() { return swimAmount() }, get stroke() { return strokeAmount() }, get progress() { return distance / length }}
}
