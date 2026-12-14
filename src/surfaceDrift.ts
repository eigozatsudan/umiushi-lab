import {EllipseCurve, Vector2, type Vector3, type Group} from 'three'

// Twelve equal arc-length slots on this orbit leave clearance for the posed models at either end.
const radiusX=3.7, radiusZ=1.99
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

function driftProgress(start:number,elapsed:number) {
  return (start+.01*elapsed+.018*Math.sin(elapsed*.08))%1
}

export function clearsJelly(x:number,z:number,prey:Vector3,scale:number) {
  return Math.hypot(x-prey.x,z-prey.z)>=1.56*scale+.20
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
    const clear=!prey || clearsJelly(point.x,point.y,prey,.45)
    if ((clear && !bestClear) || (clear===bestClear && gap>clearance)) {
      best=candidate
      clearance=gap
      bestClear=clear
    }
  }
  return best
}

export function createSurfaceDrift(slug: Group, start = Math.random(), elapsed = 0) {
  const seed = start * 2 * Math.PI
  const point=new Vector2()
  let swellTime = 0
  let tapAge = Infinity
  let initialResponse = 0
  let peakResponse=1, decay=.9, turn=0
  let turnOnWake=Math.random()<.5
  function tapResponse() {
    return (peakResponse+(initialResponse-peakResponse)*Math.exp(-7*tapAge))*Math.exp(-decay*tapAge)
  }
  let heading: number | undefined
  let crossflow = 0
  let progress=start, feedingLift=0
  slug.scale.setScalar(.45)
  slug.rotation.order = 'YXZ'

  function advance(seconds: number, reducedMotion: boolean, feeding=false, prey?:Vector3) {
    elapsed += seconds
    tapAge += seconds
    const current = .5 + .3*Math.sin(elapsed*.11 + seed) + .2*Math.sin(elapsed*.043 - seed)
    // All residents ride the same current, including those added after the scene started.
    progress=driftProgress(start,elapsed)
    const {x,y:z}=surfacePoint(progress,point)
    const dx=-radiusX*z/radiusZ, dz=radiusZ*x/radiusX
    // A passing swell carries the floating animal down briefly, then releases it.
    // Keep the current depth when reduced motion is enabled mid-swell.
    if (!reducedMotion) swellTime += seconds
    const waves = .64*Math.sin(swellTime*.68+seed) + .36*Math.sin(swellTime*1.11-seed)
    const swellPhase = swellTime*.26 + .48*Math.sin(swellTime*.11+seed)
    const crest = Math.max(0, Math.sin(swellPhase))
    const depth = crest*crest*(.95+.20*Math.sin(swellTime*.073+seed))
    feedingLift=Math.max(0,Math.min(1,feedingLift+(feeding ? seconds : -seconds)/6))
    const lift=feedingLift*feedingLift*(3-2*feedingLift)
    slug.position.set(x, 3.28-depth*(1-lift) + .036*waves, z)

    // The water carries the body sideways while its heading gradually catches up.
    const tangent = Math.atan2(-dz,dx)
    const response=tapResponse()
    const tapHeading=feeding || reducedMotion ? 0 : turn*response
    const target = prey ? Math.atan2(z-prey.z,prey.x-x)
      : tangent + .65*Math.sin(elapsed*.095+seed) + .26*Math.sin(elapsed*.16-seed) + tapHeading
    heading ??= target
    const error = Math.atan2(Math.sin(target-heading),Math.cos(target-heading))
    heading += error * -Math.expm1(-seconds*.43)
    crossflow = reducedMotion ? 0 : Math.sin(tangent-heading)*(.45+.55*current)
    slug.rotation.y = heading
    slug.rotation.x = Math.PI + (reducedMotion ? 0 : .09*waves+.12*crossflow)
    slug.rotation.z = reducedMotion ? 0 : .047*Math.sin(elapsed*.51+seed)+.025*waves

    // A short rise and a longer decay keep a tap from snapping the body into a new pose.
    return .19 + .19*current + .6*response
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
  return {advance,wake,offset:start,get progress(){ return progress },get crossflow(){ return crossflow },
    get reflex(){ return tapResponse() }}
}
