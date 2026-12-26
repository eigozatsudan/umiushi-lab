import {MathUtils, Vector3} from 'three'
import type {Group, Object3D} from 'three'
import {footprintScale} from './tankDimensions.ts'

const {clamp,damp,smoothstep}=MathUtils
export type Resident={kind:string,slug:Group}

// Inward XZ normals and offsets for the open water. The diagonal cuts
// across the tall kelp at the back left, leaving room for a trailing tail.
const boundaries=[
  [1,0,3.76*footprintScale],[-1,0,3.76*footprintScale],
  [0,1,1.5*footprintScale],[0,-1,1.94*footprintScale],[1,1,3.85],
]

// Leave room for the raised mantle and gills before the fish's nose passes
// over a dancer. A height floor avoids adding a climb to a previous one.
function clearance(position:Vector3,residents:readonly Resident[]) {
  let floor=0
  for (const {kind,slug} of residents) {
    if (kind!=='dancer') continue
    const gap=Math.hypot(position.x-slug.position.x,position.z-slug.position.z)
    const height=Math.min(2.64,slug.position.y+2.15*slug.scale.x)
    floor=Math.max(floor,MathUtils.lerp(height,1.9,smoothstep(gap,1.25,2.55)))
  }
  return floor
}

export function createSchoolMotion(fish:Group[],random:()=>number) {
  // The smaller fish passes behind the first as it coasts to a stop.
  const swimmers=fish.map((body,i)=>{
    body.position.set([.52,-.91,-2.35][i],[2.24,2.53,1.99][i],[.94,-.32,.52][i])
    const goal=new Vector3([1.48,2.65,.24][i],[2.03,2.59,2.32][i],[1.35,-.55,.03][i])
    body.rotation.y=Math.atan2(body.position.z-goal.z,goal.x-body.position.x)
    return {body,goal,restHeight:body.position.y,velocity:new Vector3(),speed:[.94,.83,.38][i],cruise:[.72,1.09,.83][i],
      wait:0,effort:.8,bank:0,turnRate:0,burst:0,reaction:Infinity}
  })
  type Swimmer=typeof swimmers[number]
  let time=0, leg=4.1, center=1.45, direction=1

  // Pick a new patch of open water. Rotating and resizing the triangle of
  // destinations lets each fish cut inside or lead the next crossing.
  function regroup() {
    if (Math.abs(center)>1.9 || random()<.32) direction*=-1
    const next=clamp(center+direction*(2.1+random()*3.6),-2.43,2.43)
    leg=1.4+Math.abs(next-center)*footprintScale*1.15+random()*1.2
    center=next
    const depth=random()*1.3-.41, angle=random()*2*Math.PI
    const spread=.85+random()*.48
    for (const [i,s] of swimmers.entries()) {
      const a=angle+i*2*Math.PI/3
      const x=(center+spread*Math.cos(a))*footprintScale
      const z=clamp((depth+spread*Math.sin(a))*footprintScale,Math.max(-1.27*footprintScale,-3.6-x),1.66*footprintScale)
      s.goal.set(x,1.98+.62*random(),z)
      s.cruise=.71+random()*.46
      s.wait=.06+random()*.73
    }
  }

  const aim=new Vector3(), away=new Vector3()
  function steer(s:Swimmer,phase:number,seconds:number) {
    const {position,rotation}=s.body
    aim.subVectors(s.goal,position).y=0
    const distance=aim.length()
    aim.normalize()
    for (const [x,z,offset] of boundaries) {
      const pressure=1-smoothstep(x*position.x+z*position.z+offset,0,.52)
      aim.x+=x*pressure
      aim.z+=z*pressure
    }
    // Bias head-on encounters to each fish's right so the pair can pass.
    for (const other of swimmers) {
      if (other===s) continue
      away.subVectors(position,other.body.position).y=0
      const gap=away.length()
      if (gap>1.7) continue
      away.normalize()
      const pressure=1-smoothstep(gap,.87,1.7)
      const sidestep=pressure*Math.max(0,-aim.dot(away))
      aim.addScaledVector(away,pressure)
      aim.x+=away.z*sidestep
      aim.z-=away.x*sidestep
    }
    const yaw=Math.atan2(-aim.z,aim.x)+.16*Math.sin(phase)
    const turn=Math.atan2(Math.sin(yaw-rotation.y),Math.cos(yaw-rotation.y))
    const steering=s.wait>0 ? 0 : turn*smoothstep(distance,.09,.4)
    s.turnRate=damp(s.turnRate,clamp(steering*4.2,-2.3,2.3),10,seconds)
    rotation.y+=s.turnRate*seconds
    s.bank=damp(s.bank,clamp(s.turnRate*.7,-1,1),4,seconds)
    rotation.x=-s.bank*.26
    const brake=1-.81*smoothstep(Math.abs(steering),.38,2.4)
    return brake*smoothstep(distance,.08,1.08)
  }

  // Brake along the current heading, keeping the nose pointed along the
  // actual path. Each fish leaves the other half the gap in which to stop.
  function limitSpeed(s:Swimmer) {
    const p=s.body.position, v=s.velocity
    let speed=s.speed
    for (const [x,z,offset] of boundaries) {
      const closing=-x*v.x-z*v.z
      if (closing>0) speed=Math.min(speed,3*(x*p.x+z*p.z+offset)/closing)
    }
    for (const other of swimmers) {
      if (s===other) continue
      away.subVectors(p,other.body.position).y=0
      const gap=away.length(), closing=-away.normalize().dot(v)
      if (closing>0) speed=Math.min(speed,2*(gap-.92)/closing)
    }
    return Math.max(0,speed)
  }

  // In reduced motion the dancer still rises from the rocks. Leave the fish
  // at its last swimming depth except while the dancer needs room below it.
  function holdPosition(residents:readonly Resident[]) {
    for (const {body,restHeight} of swimmers) {
      body.position.y=Math.max(restHeight,clearance(body.position,residents))
    }
  }

  function advance(seconds:number,residents:readonly Resident[]) {
    time+=seconds
    leg-=seconds
    if (leg<=0) regroup()
    for (const [i,s] of swimmers.entries()) {
      const {position,rotation}=s.body
      s.wait-=seconds
      s.reaction-=seconds
      if (s.reaction<=0) {
        s.burst=1
        s.reaction=Infinity
      }
      s.burst*=Math.exp(-2.25*seconds)
      const phase=time*(1.53+.13*i)+2.4*i
      const approach=steer(s,phase,seconds)
      const floor=clearance(position,residents)
      const height=s.goal.y+.084*Math.sin(phase*.83)
      const caution=smoothstep(floor-height,0,.42)
      const kick=smoothstep(Math.sin(phase),-.45,.94)
      const cruise=s.wait>0 ? 0 : s.cruise*(.61+.65*kick)*approach
      const speed=Math.min(1.96,cruise+1.65*s.burst)*(1-.36*caution)
      s.speed=damp(s.speed,speed,speed>s.speed ? 6 : 4,seconds)
      s.velocity.set(Math.cos(rotation.y),0,-Math.sin(rotation.y))
      s.speed=limitSpeed(s)
      s.velocity.multiplyScalar(s.speed)

      const lift=Math.max(floor,s.wait>0 ? position.y : height)-position.y
      const rise=clamp(lift*(floor>position.y ? 6 : 1.3),-.48,.86)
      position.y+=seconds ? rise*seconds : Math.max(0,floor-position.y)
      s.restHeight=position.y
      const pitch=clamp(Math.atan2(rise,.45+s.speed),-.48,.48)
      rotation.z=damp(rotation.z,pitch,3,seconds)
      // The tail drives the acceleration, then relaxes while the fish glides.
      const thrust=s.speed*.56+Math.max(0,speed-s.speed)+.38*kick*approach+.21*Math.abs(s.bank)
      s.effort=damp(s.effort,clamp(thrust,0,1),8,seconds)
    }
    // All three steer from the same snapshot of their horizontal positions.
    for (const s of swimmers) s.body.position.addScaledVector(s.velocity,seconds)
  }

  function startle(hit?:Object3D) {
    const first=swimmers.find(s=>s.body===hit?.parent) ?? swimmers[0]
    for (const s of swimmers) {
      const delay=s===first ? 0 : .06+.065*s.body.position.distanceTo(first.body.position)
      s.reaction=Math.min(s.reaction,delay)
    }
  }
  return {swimmers,advance,holdPosition,startle}
}
