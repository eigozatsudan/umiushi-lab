import {limitX,limitZ} from './tankDimensions.ts'
import {Vector3, type Group, type Plane} from 'three'
import {residentCrawlScale} from './crawl.ts'

// Horizontal envelopes include a posed mantle and projecting appendages, even while turning.
const eaterRadius=1.70
const fullCrawlScale=residentCrawlScale(1)
export type FeedingObstacles={canopies:Plane[][],reefs:Plane[][]}
const openWater:FeedingObstacles={canopies:[],reefs:[]}
export function residentRadius(resident:Group,scale=resident.scale.x) {
  return scale*(resident.userData.crawlRadius ?? 1.85)
}
function canopyClearance(eater:Group) {
  // A roster edit can restore the feeder's full size anywhere along this path.
  return residentRadius(eater,Math.max(eater.scale.x,fullCrawlScale))
}
export function clearsDisk(from:Vector3,to:Vector3,center:Vector3,radius:number) {
  const dx=to.x-from.x, dz=to.z-from.z, lengthSq=dx*dx+dz*dz
  const x=from.x-center.x, z=from.z-center.z
  const dot=x*dx+z*dz
  // A crowded patrol slot may start within the conservative envelope. Allow an exit.
  if (dot>0) return true
  const t=lengthSq ? Math.min(1,-dot/lengthSq) : 0
  return (x+t*dx)**2+(z+t*dz)**2>=radius*radius
}
// Low, fixed colonies need room for the foot and the turning mantle. Projecting
// feelers can retract above a rim, but need the full radius beside swaying kelp.
function reefClearance(eater:Group) {
  return .8*Math.max(eater.scale.x,fullCrawlScale)
}
function crossesFootprint(from:Vector3,to:Vector3,planes:Plane[],radius:number) {
  let enter=0, leave=1
  for (const plane of planes) {
    const a=plane.distanceToPoint(from)-radius, b=plane.distanceToPoint(to)-radius
    if (a>0 && b>0) return false
    if (a>0) enter=Math.max(enter,a/(a-b))
    if (b>0) leave=Math.min(leave,a/(a-b))
    if (enter>leave) return false
  }
  return true
}

export function clearFeedingPath(from:Vector3,to:Vector3,eater:Group,others:Group[],obstacles=openWater) {
  for (const other of others) {
    if (other===eater) continue
    const clearance=eaterRadius*eater.scale.x+residentRadius(other)
    if (!clearsDisk(from,to,other.position,clearance)) return false
  }
  const canopy=canopyClearance(eater), reef=reefClearance(eater)
  return !obstacles.canopies.some(planes=>crossesFootprint(from,to,planes,canopy)) &&
    !obstacles.reefs.some(planes=>crossesFootprint(from,to,planes,reef))
}

export function canPassFeeder(from:Vector3,to:Vector3,resident:Group,eater:Group) {
  const radius=residentRadius(resident)+eaterRadius*eater.scale.x
  return clearsDisk(from,to,eater.position,radius)
}

function distanceToLeg(p:Vector3,a:Vector3,b:Vector3) {
  const dx=b.x-a.x, dz=b.z-a.z, lengthSq=dx*dx+dz*dz
  const t=lengthSq ? Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.z-a.z)*dz)/lengthSq)) : 0
  return Math.hypot(p.x-a.x-t*dx,p.z-a.z-t*dz)
}

export function clearsLane(point:Vector3,resident:Group,eater:Group,lane:Vector3[]) {
  const clearance=residentRadius(resident)+eaterRadius*eater.scale.x
  for (let i=1;i<lane.length;i++) {
    if (distanceToLeg(point,lane[i-1],lane[i])<clearance) return false
  }
  return true
}

export function canEnterLane(from:Vector3,to:Vector3,resident:Group,eater:Group,lane:Vector3[]) {
  const clearance=residentRadius(resident)+eaterRadius*eater.scale.x
  for (let i=1;i<lane.length;i++) {
    const end=distanceToLeg(to,lane[i-1],lane[i])
    if (end<clearance && end<distanceToLeg(from,lane[i-1],lane[i])-1e-9) return false
  }
  return true
}

export type FeedingSeat={point:Vector3, heading:number, cost:number}

export function findFeedingRoute(start:Vector3,seats:FeedingSeat[],eater:Group,others:Group[],obstacles=openWater,
  waypoints:Vector3[] = []) {
  const margin=eaterRadius*eater.scale.x
  const inside=(p:Vector3)=>Math.abs(p.x)<=limitX-margin && Math.abs(p.z)<=limitZ-margin
  const clear=(a:Vector3,b:Vector3)=>clearFeedingPath(a,b,eater,others,obstacles)
  const distance=(a:Vector3,b:Vector3)=>Math.hypot(a.x-b.x,a.z-b.z)
  const goals=seats.filter(s=>inside(s.point) && clear(s.point,s.point))
  if (!goals.length) return
  const nodes=[start,...waypoints.filter(p=>inside(p) && clear(p,p))]
  // Adjacent offset planes meet at a corner the feeder can turn around.
  function addCorners(planes:Plane[],clearance:number) {
    for (const [i,a] of planes.entries()) {
      const b=planes[(i+1)%planes.length]
      const da=clearance-a.constant, db=clearance-b.constant
      const det=a.normal.x*b.normal.z-a.normal.z*b.normal.x
      const corner=new Vector3((da*b.normal.z-db*a.normal.z)/det,0,(db*a.normal.x-da*b.normal.x)/det)
      if (inside(corner) && clear(corner,corner)) nodes.push(corner)
    }
  }
  for (const planes of obstacles.canopies) addCorners(planes,canopyClearance(eater)+.01)
  for (const planes of obstacles.reefs) addCorners(planes,reefClearance(eater)+.01)
  // The octagon's edges pass outside each occupied disk.
  for (const other of others) {
    if (other===eater) continue
    const radius=(margin+residentRadius(other)+.025)/Math.cos(Math.PI/8)
    for (let i=0;i<8;i++) {
      const angle=i*Math.PI/4
      const p=new Vector3(other.position.x+radius*Math.cos(angle),0,other.position.z+radius*Math.sin(angle))
      if (inside(p) && clear(p,p)) nodes.push(p)
    }
  }
  const costs=nodes.map(()=>Infinity), parents=nodes.map(()=>-1), visited=new Set<number>()
  costs[0]=0
  let best=Infinity, last=-1, seat:FeedingSeat|undefined
  while (true) {
    let next=-1, cost=best
    for (let i=0;i<nodes.length;i++) {
      if (!visited.has(i) && costs[i]<cost) { next=i; cost=costs[i] }
    }
    if (next<0) break
    visited.add(next)
    const p=nodes[next]
    for (const goal of goals) {
      const score=cost+distance(p,goal.point)+goal.cost
      if (score<best && clear(p,goal.point)) { best=score; last=next; seat=goal }
    }
    for (let i=1;i<nodes.length;i++) {
      const score=cost+distance(p,nodes[i])
      if (!visited.has(i) && score<Math.min(best,costs[i]) && clear(p,nodes[i])) {
        costs[i]=score
        parents[i]=next
      }
    }
  }
  if (!seat) return
  const points=[seat.point]
  for (let i=last;i>0;i=parents[i]) points.unshift(nodes[i])
  return {points,seat}
}
