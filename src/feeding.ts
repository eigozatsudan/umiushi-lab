import * as T from 'three'
import {crawlSpeed} from './crawl.ts'
import {canEnterLane, canPassFeeder, clearFeedingPath, clearsLane, findFeedingRoute, type FeedingSeat} from './feedingRoute.ts'
import {clearsJelly,surfacePoint} from './surfaceDrift.ts'

type HeightAt=(x:number,z:number)=>number
type MealStage='approaching'|'eating'|'returning'|'retrying'|'finished'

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

export function createSpongeMeal(slug:T.Group, point:T.Vector3, heightAt:HeightAt, residents:T.Group[], canopies:T.Plane[][]=[]) {
  const food=new T.Group()
  const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.94,side:T.DoubleSide})
  // Each lobe has a raised lip and a dark recessed pore.
  const profile=[[.10,0],[.12,.04],[.098,.11],[.074,.14],[.042,.135],[.034,.087],[.001,.078]]
  const geometry=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),12)
  const colors:number[]=[], color=new T.Color()
  const pos=geometry.getAttribute('position')
  for (let i=0;i<pos.count;i++) {
    const ring=i%profile.length
    color.setHex(ring>=5 ? 0x794733 : ring>=3 ? 0xe9b975 : 0xc78e59)
    color.multiplyScalar(.95+.05*Math.cos(Math.floor(i/profile.length)*3))
    colors.push(color.r,color.g,color.b)
  }
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const direction=new T.Vector3().subVectors(point,slug.position).setY(0)
  if (direction.lengthSq()<.0001) direction.set(Math.cos(slug.rotation.y),0,-Math.sin(slug.rotation.y))
  direction.normalize()
  const across=new T.Vector3(-direction.z,0,direction.x)
  const lobes=[[-.19,.01,.79],[-.09,-.065,.94],[-.01,.064,1],[.09,-.035,1.08],[.18,.035,.82]].map(([along,side,size])=>{
    const lobe=new T.Mesh(geometry,material)
    lobe.position.copy(point).addScaledVector(direction,along).addScaledVector(across,side)
    lobe.position.y=heightAt(lobe.position.x,lobe.position.z)
    lobe.scale.setScalar(size)
    lobe.castShadow=lobe.receiveShadow=true
    food.add(lobe)
    return {lobe,size}
  })

  const location=slug.position.clone(), contact=new T.Vector3(), sample=new T.Vector3(), mouth=new T.Vector3()
  const preferred=Math.atan2(-direction.z,direction.x)
  const seatCount=24
  let heading=slug.rotation.y, effort=0, stage:MealStage='approaching', index=0, biteTime=0
  let route:ReturnType<typeof findFeedingRoute>, retryIn=0, blockedTime=0, seated=false, onPatrol=true
  const rejected=new Set<number>()
  const lanes:T.Vector3[][]=[]
  const clear=(from:T.Vector3,to:T.Vector3)=>clearFeedingPath(from,to,slug,residents,canopies)
  let routeScale=slug.scale.x
  function feedingPositions(seat:T.Vector3) {
    const origin=lobes[index].lobe.position
    return lobes.slice(index+1).map(({lobe})=>seat.clone().add(lobe.position).sub(origin))
  }
  function seats():FeedingSeat[] {
    const target=lobes[index].lobe.position, scale=slug.scale.x
    const candidates:FeedingSeat[]=[]
    for (let i=0;i<seatCount;i++) {
      const angle=preferred+i*2*Math.PI/seatCount
      if (rejected.has(angle)) continue
      const forward=new T.Vector3(Math.cos(angle),0,-Math.sin(angle))
      const seat=target.clone().addScaledVector(forward,-1.34*scale)
      // Between head-on approaches, let the lips reach sideways on a rock slope.
      const lateral=(i%2===0 ? .17 : .32)*scale
      seat.x-=forward.z*lateral
      seat.z+=forward.x*lateral
      let previous=seat
      const accessible=feedingPositions(seat).every(p=>{
        const reachable=clear(previous,p) && clear(p,p)
        previous=p
        return reachable
      })
      if (!accessible) continue
      // Approach uphill where possible: the foot can bridge a steep drop and lift the nose.
      let rise=0
      for (const back of [.20,.45,.75]) {
        rise=Math.max(rise,heightAt(target.x-back*forward.x,target.z-back*forward.z)-target.y)
      }
      candidates.push({point:seat,heading:angle,cost:rise*5+.35*(1-Math.cos(angle-heading))})
    }
    return candidates
  }
  function plot(home:T.Vector3,homeHeading:number) {
    if (onPatrol && !clear(home,home)) return
    const returning=stage==='returning' || stage==='retrying'
    const goals=returning ? [{point:home.clone(),heading:homeHeading,cost:0}] : seats()
    route=findFeedingRoute(location,goals,slug,residents,canopies,returning ? lanes.flat() : [])
    if (route) {
      if (onPatrol) lanes.length=0
      lanes.push([location.clone(),...route.points,...(returning ? [] : feedingPositions(route.seat.point))])
    }
  }
  plot(location,heading)
  function resetPatrol() {
    route=undefined
    retryIn=0
    blockedTime=0
    seated=false
    onPatrol=true
    lanes.length=0
    rejected.clear()
    if (index<lobes.length) stage='approaching'
  }
  function advance(seconds:number,home:T.Vector3,homeHeading:number,patrolEffort=0) {
    if (slug.scale.x!==routeScale) {
      // A new body size changes the feeding seat and the clearance along each leg.
      routeScale=slug.scale.x
      route=undefined
      rejected.clear()
      retryIn=0
    }
    if (onPatrol) {
      if (route && (home.x!==location.x || home.z!==location.z || !clear(home,home))) route=undefined
      location.copy(home)
      heading=homeHeading
      effort=patrolEffort
      if (stage==='returning') { stage='finished'; return effort }
    }
    const returning=stage==='returning' || stage==='retrying'
    if (returning && route && (route.seat.point.x!==home.x || route.seat.point.z!==home.z)) route=undefined
    if (route && (!clear(location,route.points[0]) || !clear(route.seat.point,route.seat.point))) route=undefined
    seated=false
    if (!route && (retryIn-=seconds)<=0) {
      plot(home,homeHeading)
      retryIn=route ? 0 : .5
    }
    if (route) {
      blockedTime=0
      onPatrol=false
      const next=route.points[0], dx=next.x-location.x, dz=next.z-location.z
      const distance=Math.hypot(dx,dz)
      const atSeat=route.points.length===1
      const shuffle=atSeat && distance<.18
      const yaw=shuffle ? route.seat.heading : Math.atan2(-dz,dx)
      const error=Math.atan2(Math.sin(yaw-heading),Math.cos(yaw-heading))
      const turn=error*-Math.expm1(-seconds*.8)
      heading+=T.MathUtils.clamp(turn,-seconds*.45,seconds*.45)
      const alignment=shuffle ? 1 : Math.max(0,Math.cos(error))
      const targetEffort=distance>.001 ? (.22+.78*T.MathUtils.smoothstep(distance,0,.24))*alignment : 0
      effort+=(targetEffort-effort)*-Math.expm1(-seconds*.9)
      if (distance>.001) {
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
    for (let i=0;i<pos.count;i++) {
      sample.fromBufferAttribute(pos,i).multiplyScalar(lobe.scale.x).add(lobe.position)
      const distance=sample.distanceToSquared(mouth)
      if (distance<nearest && sample.y>=heightAt(sample.x,sample.z)-.002) {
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
    lobe.scale.setScalar(size*(1-biteTime))
    if (biteTime===1) {
      lobe.visible=false
      biteTime=0
      route=undefined
      rejected.clear()
      if (++index===lobes.length) stage='returning'
    }
  }
  function canPass(from:T.Vector3,to:T.Vector3,resident:T.Group) {
    return onPatrol || (canPassFeeder(from,to,resident,slug) && lanes.every(lane=>canEnterLane(from,to,resident,slug,lane)))
  }
  function canPlace(point:T.Vector3,resident:T.Group) {
    if (!onPatrol) {
      // Keep the departure slot and the continuous path back to it free after a roster edit.
      const departure=lanes[0][0]
      if (resident===slug) return Math.hypot(point.x-departure.x,point.z-departure.z)<1e-7
      if (!lanes.every(lane=>clearsLane(point,resident,slug,lane))) return false
    }
    if (resident===slug) return true
    const radius=(resident.userData.crawlRadius ?? 1.85)*resident.scale.x
    return (onPatrol || canPassFeeder(point,point,resident,slug)) && lobes.every(({lobe})=>
      !lobe.visible || Math.hypot(point.x-lobe.position.x,point.z-lobe.position.z)>=radius+.12*lobe.scale.x)
  }
  function returnToPatrol() {
    if (stage==='returning' || stage==='retrying') return
    stage='retrying'
    route=undefined
    retryIn=0
  }
  return {food,advance,graze,canPass,canPlace,returnToPatrol,get onPatrol(){return onPatrol},
    get waiting(){return onPatrol && !route},get stage(){return stage},dispose:()=>clearFood(food)}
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
  let lead=.075, lateral=0, age=0, mealTime=0, stage:MealStage='approaching'
  const candidate=new T.Vector3()
  function placeAhead(progress:number,gap:number,offset:number,launch:boolean) {
    surfacePoint(progress+gap,track)
    const radius=track.length()
    candidate.set(track.x*(1-offset/radius),3.32+.012*Math.sin(age*1.6),track.y*(1-offset/radius))
    if (Math.abs(candidate.x)>4.29 || Math.abs(candidate.z)>2.54) return false
    // The longest posed fan stays inside 1.56 model units; include the jelly's fringe.
    for (const other of swimmers) {
      if (other===slug && !launch) continue
      if (!clearsJelly(other.position.x,other.position.z,candidate,other.scale.x)) return false
    }
    food.position.copy(candidate)
    lead=gap
    lateral=offset
    return true
  }
  function floatAhead(progress:number,launch=false) {
    if (placeAhead(progress,lead,lateral,launch)) return true
    // Look between neighbours first, then to either side of the current.
    for (const offset of [0,.24,-.24,.48,-.48,.72,-.72,.96,1.2]) {
      for (let gap=lead;gap>=.019;gap-=.005) {
        if (placeAhead(progress,gap,offset,launch)) return true
      }
    }
  }
  if (!floatAhead(progress,true)) {
    clearFood(food)
    return
  }
  function advance(seconds:number, progress:number, reduced:boolean) {
    if (!reduced) age+=seconds
    if (stage==='approaching') {
      // The bait rides the same current more slowly until it comes within reach.
      lead=Math.max(.020,lead-seconds*.006)
      lateral-=Math.sign(lateral)*Math.min(Math.abs(lateral),seconds*.12)
      floatAhead(progress)
      grasp.set(.98,.12,-.08)
      slug.localToWorld(grasp)
      if (grasp.distanceTo(food.position)<.23) stage='eating'
    }
    if (stage==='eating') {
      mealTime+=seconds
      const pull=T.MathUtils.smoothstep(mealTime,0,1.4)
      grasp.set(.78+.43*pull,.22-.12*pull,-.12)
      slug.localToWorld(grasp)
      food.position.lerp(grasp,-Math.expm1(-seconds*8))
      food.rotation.y=slug.rotation.y
      const eaten=T.MathUtils.smoothstep(mealTime,1.4,5)
      food.scale.setScalar(1-eaten)
      if (mealTime>=5) stage='finished'
      return pull*(1-T.MathUtils.smoothstep(mealTime,4.2,5))
    }
    return 0
  }
  return {food,advance,get stage(){return stage},dispose:()=>clearFood(food)}
}
