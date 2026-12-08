import {Vector3, type Group} from 'three'

// Horizontal envelopes include a posed mantle and projecting appendages, even while turning.
const eaterRadius=1.70
function residentRadius(resident:Group) {
  return resident.scale.x*(resident.userData.crawlRadius ?? 1.85)
}
function clearsDisk(from:Vector3,to:Vector3,center:Vector3,radius:number) {
  const dx=to.x-from.x, dz=to.z-from.z, lengthSq=dx*dx+dz*dz
  const x=from.x-center.x, z=from.z-center.z
  const dot=x*dx+z*dz
  // A crowded patrol slot may start within the conservative envelope. Allow an exit.
  if (dot>0) return true
  const t=lengthSq ? Math.min(1,-dot/lengthSq) : 0
  return (x+t*dx)**2+(z+t*dz)**2>=radius*radius
}
export function clearFeedingPath(from:Vector3,to:Vector3,eater:Group,others:Group[]) {
  for (const other of others) {
    if (other===eater) continue
    const clearance=eaterRadius*eater.scale.x+residentRadius(other)
    if (!clearsDisk(from,to,other.position,clearance)) return false
  }
  return true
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

export function canEnterLane(from:Vector3,to:Vector3,resident:Group,eater:Group,lane:Vector3[]) {
  const clearance=residentRadius(resident)+eaterRadius*eater.scale.x
  for (let i=1;i<lane.length;i++) {
    const end=distanceToLeg(to,lane[i-1],lane[i])
    if (end<clearance && end<distanceToLeg(from,lane[i-1],lane[i])-1e-9) return false
  }
  return true
}

export type FeedingSeat={point:Vector3, heading:number, cost:number}

export function findFeedingRoute(start:Vector3,seats:FeedingSeat[],eater:Group,others:Group[]) {
  const margin=eaterRadius*eater.scale.x
  const inside=(p:Vector3)=>Math.abs(p.x)<=4.49-margin && Math.abs(p.z)<=2.74-margin
  const clear=(a:Vector3,b:Vector3)=>clearFeedingPath(a,b,eater,others)
  const distance=(a:Vector3,b:Vector3)=>Math.hypot(a.x-b.x,a.z-b.z)
  const goals=seats.filter(s=>inside(s.point) && clear(s.point,s.point))
  if (!goals.length) return
  const nodes=[start]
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
