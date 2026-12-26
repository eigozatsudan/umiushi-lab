import {EllipseCurve, MathUtils, Vector2, Vector3, type Group} from 'three'
import {waveHeight} from './tankGlass.ts'
import {footprintScale,waterLevel} from './tankDimensions.ts'

// Twelve equal arc-length slots on this orbit leave clearance for the posed models at either end.
const radiusX=3.7*footprintScale, radiusZ=1.99*footprintScale, surfaceScale=.44
const orbit=new EllipseCurve(0,0,radiusX,radiusZ)

export function surfacePoint(progress:number, point:Vector2, inset=0) {
  orbit.getPointAt(progress%1,point)
  if (inset) {
    const nx=point.x/(radiusX*radiusX), nz=point.y/(radiusZ*radiusZ)
    const offset=inset/Math.hypot(nx,nz)
    point.x-=nx*offset
    point.y-=nz*offset
  }
  return point
}

// A short bout of rowing, then a much longer interval of buoyant drift.
// Use the same clock for the fans and their small forward impulse. Sampling
// any slot at the current time must work even before its resident is created.
function rowing(start:number,time:number) {
  const cycle=2*Math.PI*start-Math.PI-.35
  const beat=.21*time+cycle
  const phase=2*Math.PI*start+1.32*time+4.76*(Math.sin(beat)-Math.sin(cycle))+.24*Math.sin(.72*time)
  const effort=MathUtils.smoothstep(Math.cos(beat+.38*Math.sin(.08*time)),.52,.89)
  return {phase,effort}
}

function driftProgress(start:number,elapsed:number,stroke=rowing(start,elapsed)) {
  // Progress is a fraction of the orbit. Preserve drift speed and stroke length in world units.
  const current=start+(.007*elapsed+.012*Math.sin(elapsed*.08)+.003*Math.sin(elapsed*.23))/footprintScale
  return (current+.002*Math.sin(4*Math.PI*current)+.00145*stroke.effort*Math.sin(stroke.phase)/footprintScale)%1
}

export function clearsJelly(x:number,z:number,prey:Vector3,scale:number) {
  return Math.hypot(x-prey.x,z-prey.z)>=1.60*scale+.20
}

export function freeSurfaceOffset(origin:number,occupied:number[],capacity:number,elapsed=0,prey?:Vector3) {
  let best=origin, clearance=-1
  let bestClear=false
  const point=new Vector2()
  for (let i=0;i<capacity;i++) {
    const candidate=(origin+i/capacity)%1
    const gap=Math.min(...occupied.map(offset=>{
      const distance=Math.abs(offset-candidate)
      return Math.min(distance,1-distance)
    }))
    if (gap<1e-9) continue
    surfacePoint(driftProgress(candidate,elapsed),point)
    const clear=!prey || clearsJelly(point.x,point.y,prey,surfaceScale)
    if ((clear && !bestClear) || (clear===bestClear && gap>clearance)) {
      best=candidate
      clearance=gap
      bestClear=clear
    }
  }
  return best
}

export function createSurfaceDrift(slug: Group, start = Math.random(), elapsed = 0, waterPhase?:{value:number}) {
  const seed = start * 2 * Math.PI
  const point=new Vector2()
  const sole=new Vector3()
  let heave=0, roll=0, pitch=0, phase=rowing(start,elapsed).phase
  let tapAge = Infinity
  let initialResponse = 0
  let peakResponse=1, decay=.9, turn=0
  let turnOnWake=Math.random()<.5
  function tapResponse() {
    return (peakResponse+(initialResponse-peakResponse)*Math.exp(-7*tapAge))*Math.exp(-decay*tapAge)
  }
  let heading: number | undefined
  let angularSpeed=0, steering=0, crossflow=0
  const fanPulse=[0,0,0]
  let progress=start
  slug.scale.setScalar(surfaceScale)
  slug.rotation.order = 'YXZ'

  function advance(seconds: number, reducedMotion: boolean, feeding=false, prey?:Vector3) {
    elapsed += seconds
    tapAge += seconds
    const current = .5 + .3*Math.sin(elapsed*.11 + seed) + .2*Math.sin(elapsed*.043 - seed)
    // All residents ride the same current, including those added after the scene started.
    const stroke=rowing(start,elapsed)
    progress=driftProgress(start,elapsed,stroke)
    const {x,y:z}=surfacePoint(progress,point)
    const dx=-radiusX*z/radiusZ, dz=radiusZ*x/radiusX
    // The water carries the body sideways while its heading gradually catches up.
    const tangent = Math.atan2(-dz,dx)
    const response=tapResponse()
    const eddy = reducedMotion ? 0 : (.78*Math.sin(elapsed*.131+seed)+.36*Math.sin(elapsed*.29-seed))*(1-.82*stroke.effort)
    const tapHeading=feeding || reducedMotion ? 0 : turn*response
    const target = prey ? Math.atan2(z-prey.z,prey.x-x)
      : tangent + .23*Math.sin(elapsed*.095+seed) + eddy + tapHeading
    heading ??= target
    const error = Math.atan2(Math.sin(target-heading),Math.cos(target-heading))
    // Critically damped yaw preserves angular velocity on contact with the
    // jelly, when the target switches from the prey back to the current.
    const rate=prey ? 1.8 : feeding ? .78 : 1.4
    const fade=Math.exp(-rate*seconds)
    const change=(rate*error-angularSpeed)*seconds
    heading+=error-(error+change)*fade
    angularSpeed=(angularSpeed+rate*change)*fade
    steering=reducedMotion ? 0 : Math.tanh(1.9*angularSpeed)
    crossflow = reducedMotion ? 0 : Math.sin(tangent-heading)*(.45+.55*current)
    slug.rotation.y = heading
    // The belly stays against the film. Sample across the animal rather than
    // following each tiny crest with the entire body. Local +Y points down.
    if (!reducedMotion) {
      phase=stroke.phase
      const t=waterPhase?.value ?? elapsed*.54
      const c=Math.cos(heading), s=Math.sin(heading)
      const nose=waveHeight(x+.42*c,z-.42*s,t), tail=waveHeight(x-.42*c,z+.42*s,t)
      const left=waveHeight(x-.27*s,z-.27*c,t), right=waveHeight(x+.27*s,z+.27*c,t)
      heave=MathUtils.damp(heave,(nose+tail+left+right)*.25-.012*stroke.effort,5,seconds)
      pitch=MathUtils.damp(pitch,(tail-nose)/.84+.045*stroke.effort*Math.cos(phase),3,seconds)
      roll=MathUtils.damp(roll,(left-right)/.54+.06*crossflow+.085*steering,3,seconds)
    }
    slug.position.set(x,waterLevel+heave,z)
    slug.rotation.x=Math.PI+(reducedMotion ? 0 : roll)
    slug.rotation.z=reducedMotion ? 0 : pitch

    // Pass a contraction from one pair of fans to the next. Keep the
    // existing bend when tapped again instead of restarting all six fans.
    const blend=-Math.expm1(-5.5*seconds)
    for (let row=fanPulse.length-1;row>=0;row--) {
      const impulse=row===0 ? response : fanPulse[row-1]
      fanPulse[row]=reducedMotion ? 0 : fanPulse[row]+(impulse-fanPulse[row])*blend
    }

    // A short rise and a longer decay keep a tap from snapping the body into a new pose.
    const effort=.045+.065*current+.61*stroke.effort
    return effort+(1-effort)*response
  }
  // Resolve contact on the posed foot, after rolling, rowing and reaching
  // down for a meal. A small clearance keeps the skin below the wave mesh.
  function settle(footPosition:(out:Vector3,along:number,across:number)=>Vector3) {
    const t=waterPhase?.value ?? elapsed*.54
    let gap=Infinity
    for (let i=0;i<=40;i++) for (let j=-2;j<=2;j++) {
      footPosition(sole,i/40,j/20)
      gap=Math.min(gap,waterLevel+waveHeight(sole.x,sole.z,t)-sole.y)
    }
    slug.position.y+=gap-.003
    heave=slug.position.y-waterLevel
  }
  function wake() {
    if (tapAge<=.9) return false
    initialResponse=tapResponse()
    turn=turnOnWake ? (Math.random()<.5 ? -1 : 1) : 0
    peakResponse=turnOnWake ? .76 : 1
    decay=turnOnWake ? .65 : 1.05
    turnOnWake=!turnOnWake
    tapAge=0
    return true
  }
  return {advance,settle,wake,offset:start,fanPulse,get progress(){ return progress },get crossflow(){ return crossflow },
    get steering(){ return steering },get phase(){ return phase },
    get reflex(){ return tapResponse() }}
}
