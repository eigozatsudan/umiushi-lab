import * as T from 'three'
import {crawlSpeed} from './crawl.ts'
import {canEnterLane, canPassFeeder, clearFeedingPath, clearsDisk, clearsLane, findFeedingRoute, residentRadius, type FeedingSeat} from './feedingRoute.ts'
import {clearsJelly,surfacePoint} from './surfaceDrift.ts'
import {blueBiteReach} from './species.ts'

type HeightAt=(x:number,z:number)=>number
type MealStage='approaching'|'eating'|'returning'|'retrying'|'unreachable'|'finished'
const noseGap=.14
const lastBiteFraction=.25

// A cluster straddling a ledge can leave the nose on one level and the
// shrinking food on another. Search inwards only as far as necessary.
export function spongeSpot(point:T.Vector3,center:T.Vector3,heightAt:HeightAt,scale:number) {
  const steps=Math.ceil(Math.hypot(point.x-center.x,point.z-center.z)/.06)
  const spot=new T.Vector3()
  const verticalReach=scale*Math.sqrt(blueBiteReach**2-noseGap**2)
  for (let i=0;i<steps;i++) {
    spot.lerpVectors(point,center,i/steps)
    const y=heightAt(spot.x,spot.z)
    let relief=0
    for (let j=0;j<12;j++) {
      const angle=j*Math.PI/6
      const height=heightAt(spot.x+.19*Math.cos(angle),spot.z+.19*Math.sin(angle))
      relief=Math.max(relief,Math.abs(height-y))
    }
    if (relief<=verticalReach) return spot.setY(y)
  }
  return center.clone()
}

function clearFood(group:T.Group) {
  group.removeFromParent()
  const geometries=new Set<T.BufferGeometry>(), materials=new Set<T.Material>()
  group.traverse(part=>{
    if (!(part instanceof T.Mesh)) return
    geometries.add(part.geometry)
    materials.add(part.material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
}

const seatCount=48
const lobeOffsets=[[-.19,.01,.79],[-.09,-.065,.94],[-.01,.064,1],[.09,-.035,1.08],[.18,.035,.82]]

// Route feasibility only needs the horizontal positions of successive bites.
// Fit the mesh to the rock and score the slope once a placement is chosen.
function spongeLayout(slug:T.Group,point:T.Vector3,residents:T.Group[],canopies:T.Plane[][]) {
  const direction=new T.Vector3().subVectors(point,slug.position).setY(0)
  if (direction.lengthSq()<.0001) direction.set(Math.cos(slug.rotation.y),0,-Math.sin(slug.rotation.y))
  direction.normalize()
  const across=new T.Vector3(-direction.z,0,direction.x)
  const preferred=Math.atan2(-direction.z,direction.x)
  const layout=lobeOffsets.map(([along,side,size])=>({
    position:point.clone().addScaledVector(direction,along).addScaledVector(across,side),size,
  }))
  function feedingPositions(index:number,seat:T.Vector3) {
    const origin=layout[index].position
    return layout.slice(index+1).map(({position})=>seat.clone().add(position).sub(origin))
  }
  function approaches(eater:T.Group,index:number,rejected?:Set<number>) {
    const target=layout[index].position, scale=eater.scale.x
    const clear=(from:T.Vector3,to:T.Vector3)=>clearFeedingPath(from,to,eater,residents,canopies)
    const candidates=[]
    for (let i=0;i<seatCount;i++) {
      const angle=preferred+i*2*Math.PI/seatCount
      if (rejected?.has(angle)) continue
      const forward=new T.Vector3(Math.cos(angle),0,-Math.sin(angle))
      // Leave room ahead of the nose for the lip instead of standing on the next lobe.
      const seat=target.clone().addScaledVector(forward,-(1.30+noseGap)*scale)
      // Interleave straight and side bites. Reserve the reverse bend for
      // slopes where the usual approach would lift the mouth off the food.
      const reverse=i%2===1
      const offset=reverse ? -.15 : i%4===0 ? 0 : .15
      const lateral=(.17+offset)*scale
      seat.x-=forward.z*lateral
      seat.z+=forward.x*lateral
      let previous=seat
      const accessible=feedingPositions(index,seat).every(p=>{
        const reachable=clear(previous,p) && clear(p,p)
        previous=p
        return reachable
      })
      if (!accessible) continue
      candidates.push({point:seat,heading:angle,cost:0,forward,offset,reverse})
    }
    return candidates
  }
  return {layout,feedingPositions,approaches}
}

export function canReachSponge(slug:T.Group,point:T.Vector3,residents:T.Group[],canopies:T.Plane[][]) {
  const start=slug.position
  if (!clearFeedingPath(start,start,slug,residents,canopies)) return false
  const {approaches}=spongeLayout(slug,point,residents,canopies)
  return !!findFeedingRoute(start,approaches(slug,0),slug,residents,canopies)
}

export function createSpongeMeal(slug:T.Group, point:T.Vector3, heightAt:HeightAt & {surfaceAt?:HeightAt}, residents:T.Group[], canopies:T.Plane[][]=[]) {
  const food=new T.Group()
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.94,side:T.DoubleSide})
  // Each lobe has a raised lip and a dark recessed pore.
  const profile=[[.10,0],[.12,.04],[.098,.11],[.074,.14],[.042,.135],[.034,.087],[.001,.078]]
  const geometry=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),48)
  const colors:number[]=[], color=new T.Color()
  const pos=geometry.getAttribute('position')
  for (let i=0;i<pos.count;i++) {
    const ring=i%profile.length
    color.setHex(ring>=5 ? 0x794733 : ring>=3 ? 0xe9b975 : 0xc78e59)
    color.multiplyScalar(.95+.05*Math.cos(Math.floor(i/profile.length)*2*Math.PI/8))
    colors.push(color.r,color.g,color.b)
  }
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const surfaceAt=heightAt.surfaceAt ?? heightAt
  function fitLobe(lobe:T.Mesh<T.LatheGeometry>,size:number) {
    lobe.scale.setScalar(size)
    if (!size) return 0
    let top=-Infinity
    const vertices=lobe.geometry.getAttribute('position')
    for (let i=0;i<vertices.count;i++) {
      const x=lobe.position.x+size*pos.getX(i), z=lobe.position.z+size*pos.getZ(i)
      const rise=surfaceAt(x,z)-lobe.position.y
      // The base follows the rock. Keep the pore above the supporting slope as it shrinks.
      const y=pos.getY(i)
      vertices.setY(i,y+(rise<0 ? rise*(1-T.MathUtils.smoothstep(y,0,.087)) : rise)/size)
      top=Math.max(top,lobe.position.y+size*vertices.getY(i))
    }
    vertices.needsUpdate=true
    lobe.geometry.computeVertexNormals()
    lobe.geometry.computeBoundingSphere()
    return top
  }
  const {layout,feedingPositions,approaches}=spongeLayout(slug,point,residents,canopies)
  const lobes=layout.map(({position,size})=>{
    const lobe=new T.Mesh(geometry.clone(),material)
    lobe.position.copy(position)
    lobe.position.y=heightAt(lobe.position.x,lobe.position.z)
    const top=fitLobe(lobe,size)
    lobe.castShadow=lobe.receiveShadow=true
    food.add(lobe)
    return {lobe,size,top}
  })
  geometry.dispose()

  const location=slug.position.clone(), contact=new T.Vector3(), sample=new T.Vector3(), mouth=new T.Vector3()
  const turningStep=new T.Vector3()
  let steering=0
  const ramp=.066
  let heading=slug.rotation.y, effort=0, stage:MealStage='approaching', index=0, biteTime=0
  let route:ReturnType<typeof findFeedingRoute>, retryIn=0, blockedTime=0, seated=false, onPatrol=true
  let missedTime=0
  const rejected=new Set<number>()
  const lanes:T.Vector3[][]=[]
  const clear=(from:T.Vector3,to:T.Vector3)=>clearFeedingPath(from,to,slug,residents,canopies)
  let routeScale=slug.scale.x
  function seats(eater:T.Group,yaw:number):FeedingSeat[] {
    const target=lobes[index].lobe.position, scale=eater.scale.x
    return approaches(eater,index,rejected).map(({point,heading:angle,forward,offset,reverse})=>{
      // Approach uphill where possible: the foot can bridge a steep drop and lift the nose.
      let rise=0
      for (const back of [.20,.45,.75]) {
        rise=Math.max(rise,heightAt(target.x-back*forward.x,target.z-back*forward.z)-target.y)
      }
      // Estimate the last bite at the relaxed nose (local x=1.30, z=-.17).
      // A taller neighbour can prop it up even on an otherwise gentle slope.
      const dx=scale*(-noseGap*forward.x-offset*forward.z)
      const dz=scale*(-noseGap*forward.z+offset*forward.x)
      const lift=spongeHeight(target.x+dx,target.z+dz,index+1)-target.y
      const gap=Math.hypot(dx,dz,Math.max(0,lift-.14*lobes[index].size*lastBiteFraction))
      const miss=Math.max(0,gap-blueBiteReach*scale)
      const cost=rise*5+miss*20+.35*(1-Math.cos(angle-yaw))+(reverse ? .25 : 0)
      return {point,heading:angle,cost}
    })
  }
  function plot(home:T.Vector3,homeHeading:number) {
    if (onPatrol && !clear(home,home)) return
    const returning=stage==='returning' || stage==='retrying'
    const goals=returning ? [{point:home.clone(),heading:homeHeading,cost:0}] : seats(slug,heading)
    route=findFeedingRoute(location,goals,slug,residents,canopies,returning ? lanes.flat() : [])
    if (route) {
      if (onPatrol) lanes.length=0
      lanes.push([location.clone(),...route.points,...(returning ? [] : feedingPositions(index,route.seat.point))])
    }
  }
  plot(location,heading)
  function tryEater(candidate:T.Group) {
    if (!onPatrol || route || index || biteTime || stage!=='approaching' || candidate===slug) return false
    const {position,rotation,scale}=candidate
    if (!clearFeedingPath(position,position,candidate,residents,canopies)) return false
    const approach=findFeedingRoute(position,seats(candidate,rotation.y),candidate,residents,canopies)
    if (!approach) return false
    // Keep the original lobes fixed on the rock. Only the departure slot changes.
    slug=candidate
    routeScale=scale.x
    location.copy(position)
    heading=rotation.y
    steering=retryIn=0
    route=approach
    lanes.length=0
    lanes.push([location.clone(),...route.points,...feedingPositions(index,route.seat.point)])
    return true
  }
  function resetPatrol() {
    route=undefined
    retryIn=0
    blockedTime=0
    seated=false
    onPatrol=true
    lanes.length=0
    stage=rejected.size ? 'unreachable' : 'approaching'
    rejected.clear()
  }
  function advance(seconds:number,home:T.Vector3,homeHeading:number,patrolEffort=0) {
    if (stage==='unreachable') return patrolEffort
    if (slug.scale.x!==routeScale) {
      // A new body size changes the feeding seat and the clearance along each leg.
      routeScale=slug.scale.x
      route=undefined
      rejected.clear()
      missedTime=0
      retryIn=0
    }
    if (onPatrol) {
      if (route && (home.x!==location.x || home.z!==location.z || !clear(home,home))) route=undefined
      location.copy(home)
      heading=homeHeading
      effort=patrolEffort
      if (stage==='returning') { stage='finished'; return effort }
    }
    // Bound the time spent circling a bite that cannot be reached. Leave
    // ordinary waiting for a neighbour and the journey home unrestricted.
    if (rejected.size && stage!=='retrying' && (missedTime+=seconds)>=30) {
      stage='retrying'
      route=undefined
      retryIn=0
    }
    const returning=stage==='returning' || stage==='retrying'
    if (returning && route && (route.seat.point.x!==home.x || route.seat.point.z!==home.z)) route=undefined
    if (route && (!clear(location,route.points[0]) || !clear(route.seat.point,route.seat.point))) route=undefined
    seated=false
    if (!route && (retryIn-=seconds)<=0) {
      plot(home,homeHeading)
      retryIn=route ? 0 : .5
    }
    let desiredSteering=0
    if (route) {
      blockedTime=0
      onPatrol=false
      const next=route.points[0], dx=next.x-location.x, dz=next.z-location.z
      const distance=Math.hypot(dx,dz)
      const atSeat=route.points.length===1
      const shuffle=atSeat && distance<.18
      const yaw=shuffle ? route.seat.heading : Math.atan2(-dz,dx)
      const error=Math.atan2(Math.sin(yaw-heading),Math.cos(yaw-heading))
      desiredSteering=T.MathUtils.clamp(error,-1,1)
      // The head begins the turn before the rest of the foot follows.
      const turnRate=.45*Math.min(1,Math.abs(steering)*3+Math.abs(effort))
      const turn=T.MathUtils.clamp(error*-Math.expm1(-seconds*.8),-seconds*turnRate,seconds*turnRate)
      heading+=turn
      const alignment=shuffle ? 1 : Math.max(0,Math.cos(error))
      const targetEffort=distance>.001 ? (.22+.78*T.MathUtils.smoothstep(distance,0,.24))*alignment : 0
      const turnEffort=.48*Math.abs(desiredSteering)
      effort+=(Math.max(turnEffort,targetEffort)-effort)*-Math.expm1(-seconds*.9)
      if (distance>.001) {
        // Pivot around the rear foot in a small arc if the route has room.
        // A pivot can overshoot a short intermediate leg and circle it forever.
        const radius=distance<.18 ? 0 : .15*slug.scale.x*(1-alignment)
        turningStep.copy(location)
        turningStep.x+=radius*(Math.cos(heading)-Math.cos(heading-turn))
        turningStep.z-=radius*(Math.sin(heading)-Math.sin(heading-turn))
        const margin=1.7*slug.scale.x
        if (radius && Math.abs(turningStep.x)<4.49-margin && Math.abs(turningStep.z)<2.74-margin &&
            clear(location,turningStep) && clear(turningStep,next)) location.copy(turningStep)
        const travel=Math.min(distance,seconds*crawlSpeed*effort*alignment)
        location.x+=travel*dx/distance
        location.z+=travel*dz/distance
      } else if (!atSeat) route.points.shift()
      else if (Math.abs(error)<.025) {
        seated=true
        if (stage==='retrying') {
          resetPatrol()
          retryIn=2
        } else if (returning) stage='finished'
      }
    } else if (!onPatrol) {
      effort*=Math.exp(-seconds*.9)
      if (!returning && (blockedTime+=seconds)>=3) {
        stage='retrying'
        retryIn=0
      }
    }
    steering+=(desiredSteering-steering)*-Math.expm1(-seconds*2.4)
    slug.position.set(location.x,0,location.z)
    slug.rotation.y=heading
    return effort
  }

  // Called after the foot and head have been fitted to the actual rock for this frame.
  function graze(seconds:number,mouthPosition:(out:T.Vector3)=>T.Vector3,touch:(point:T.Vector3,bite:number)=>boolean) {
    if (!seated || !route || stage==='retrying' || index===lobes.length) return
    const {lobe,size}=lobes[index]
    const nextTime=Math.min(1,biteTime+seconds/.98)
    mouthPosition(mouth)
    let nearest=Infinity
    const vertices=lobe.geometry.getAttribute('position')
    for (let i=0;i<vertices.count;i++) {
      sample.fromBufferAttribute(vertices,i).multiplyScalar(lobe.scale.x).add(lobe.position)
      const distance=sample.distanceToSquared(mouth)
      if (distance<nearest) {
        nearest=distance
        contact.copy(sample)
      }
    }
    if (!Number.isFinite(nearest) || !touch(contact,Math.sin(Math.PI*nextTime))) {
      rejected.add(route.seat.heading)
      if (rejected.size===seatCount) stage='retrying'
      route=undefined
      return
    }
    stage='eating'
    biteTime=nextTime
    missedTime=0
    // Swallow the last mouthful while it is still in contact with the lips.
    const remaining=biteTime===1 ? 0 : T.MathUtils.lerp(1,lastBiteFraction,biteTime)
    lobes[index].top=fitLobe(lobe,size*remaining)
    // A resting foot caches its support by sampler identity.
    support=(x,z)=>spongeHeight(x,z)
    if (biteTime===1) {
      lobe.visible=false
      biteTime=0
      route=undefined
      rejected.clear()
      if (++index===lobes.length) stage='returning'
    }
  }
  // On a single-file circuit, stopping at the food would eventually block every
  // departure slot. Support the eater as well as passing feet, keeping the
  // ramp outside the solid rim short enough for the lips to reach over it.
  function spongeHeight(x:number,z:number,first=0) {
    let height=heightAt(x,z)
    for (let i=first;i<lobes.length;i++) {
      const {lobe,top}=lobes[i]
      if (!lobe.visible) continue
      const edge=Math.hypot(x-lobe.position.x,z-lobe.position.z)-.12*lobe.scale.x
      if (edge<ramp) height=Math.max(height,T.MathUtils.lerp(top+.005,height,T.MathUtils.smoothstep(edge,.025,ramp)))
    }
    return height
  }
  let support:HeightAt=spongeHeight
  function patrolGround(resident:T.Group):HeightAt {
    const reach=residentRadius(resident)+ramp
    return lobes.some(({lobe})=>lobe.visible && Math.hypot(resident.position.x-lobe.position.x,
      resident.position.z-lobe.position.z)<reach+.12*lobe.scale.x) ? support : heightAt
  }
  function canPass(from:T.Vector3,to:T.Vector3,resident:T.Group,ground?:HeightAt) {
    if (!onPatrol && (!canPassFeeder(from,to,resident,slug) || !lanes.every(lane=>canEnterLane(from,to,resident,slug,lane)))) return false
    return ground===support || lobes.every(({lobe})=>!lobe.visible ||
      clearsDisk(from,to,lobe.position,residentRadius(resident)+.12*lobe.scale.x))
  }
  function canPlace(point:T.Vector3,resident:T.Group) {
    if (!onPatrol) {
      // Keep the departure slot and the continuous path back to it free after a roster edit.
      const departure=lanes[0][0]
      if (resident===slug) return Math.hypot(point.x-departure.x,point.z-departure.z)<1e-7
      if (!lanes.every(lane=>clearsLane(point,resident,slug,lane))) return false
    }
    if (resident===slug) return true
    return canPass(point,point,resident)
  }
  function returnToPatrol() {
    if (stage==='returning' || stage==='retrying') return
    stage='retrying'
    route=undefined
    retryIn=0
  }
  return {food,advance,graze,tryEater,patrolGround,canPass,canPlace,returnToPatrol,get onPatrol(){return onPatrol},
    get steering(){return steering},get waiting(){return onPatrol && !route},get stage(){return stage},dispose:()=>clearFood(food)}
}

export function createSurfaceMeal(slug:T.Group, progress:number, swimmers:T.Group[]) {
  const food=new T.Group()
  const bell=new T.Mesh(new T.SphereGeometry(.145,20,12),new T.MeshStandardMaterial({
    color:0x91bedd,roughness:.27,transparent:true,opacity:.83,
  }))
  bell.scale.set(1,.36,.93)
  food.add(bell)
  const fringe=new T.MeshStandardMaterial({color:0x687abe,roughness:.46})
  for (let i=0;i<10;i++) {
    const a=2*Math.PI*i/10, x=Math.cos(a), z=Math.sin(a)
    const curve=new T.CatmullRomCurve3([new T.Vector3(.115*x,0,.115*z),
      new T.Vector3(.15*x,-.055,.15*z),new T.Vector3(.12*x+.025,-.10-.05*(i%3),.13*z)])
    food.add(new T.Mesh(new T.TubeGeometry(curve,6,.009,5,false),fringe))
  }
  const track=new T.Vector2(), grasp=new T.Vector3()
  let inset=.98, age=0, mealTime=0, reach=0, stage:MealStage='approaching'
  // Float just inside the eater's own orbit slot. Closing the lateral distance
  // keeps the whole approach clear even when all twelve slots are occupied.
  function driftWithEater(progress:number) {
    surfacePoint(progress+.020,track,inset)
    food.position.set(track.x,3.32+.012*Math.sin(age*1.6),track.y)
  }
  driftWithEater(progress)
  if (swimmers.some(other=>!clearsJelly(other.position.x,other.position.z,food.position,other.scale.x))) {
    clearFood(food)
    return
  }
  function advance(seconds:number, progress:number, reduced:boolean) {
    if (!reduced) age+=seconds
    if (stage==='approaching') {
      inset=Math.max(0,inset-seconds*.12)
      driftWithEater(progress)
      grasp.set(.98,.12,-.08)
      slug.localToWorld(grasp)
      const distance=grasp.distanceTo(food.position)
      // Reach forward before contact, then continue from that opening.
      reach=.34*(1-T.MathUtils.smoothstep(distance,.23,.57))
      if (distance<.23) stage='eating'
    }
    if (stage==='eating') {
      mealTime+=seconds
      const pull=T.MathUtils.smoothstep(mealTime,0,1.4)
      const eaten=T.MathUtils.smoothstep(mealTime,1.4,5)
      // Local +Y points down on the belly-up animal. Hold the bell just
      // under the mouth and bring it closer as each bite makes it smaller.
      grasp.set(1.09+.04*eaten,.52-.18*eaten,-.11)
      slug.localToWorld(grasp)
      driftWithEater(progress)
      food.position.lerp(grasp,pull)
      const error=slug.rotation.y-food.rotation.y
      const angle=Math.atan2(Math.sin(error),Math.cos(error))
      food.rotation.y+=T.MathUtils.clamp(angle,-seconds*2.4*pull,seconds*2.4*pull)
      food.scale.setScalar(1-eaten)
      if (mealTime>=5) stage='finished'
      return T.MathUtils.lerp(reach,1,pull)*(1-T.MathUtils.smoothstep(mealTime,4.2,5))
    }
    return stage==='approaching' ? reach : 0
  }
  return {food,advance,get stage(){return stage},dispose:()=>clearFood(food)}
}
