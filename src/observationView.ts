import * as T from 'three'

export type ViewQuality='auto'|'high'|'eco'

// Lower the live resolution in short windows of slow frames. When a recovery
// immediately makes the tank slow again, wait longer before the next attempt.
export function createViewResolution() {
  const direction=new T.Vector3()
  let overhead=false, limit=Infinity
  let frames=0, slow=0, stable=0, hitches=0
  let recovery=90, probing=false
  function resetSamples() {
    frames=slow=stable=hitches=0
  }
  return (camera:T.Camera,mobile:boolean,deviceRatio:number,photo=false,interval=0,quality:ViewQuality='auto')=>{
    const normal=Math.min(deviceRatio,mobile ? 1.5 : 2)
    if (photo) return normal
    // Start at 45 degrees, return to full resolution below 38 degrees.
    const wasOverhead=overhead
    overhead=mobile && camera.getWorldDirection(direction).y<(overhead ? -.62 : -Math.SQRT1_2)
    const ceiling=overhead ? Math.min(normal,1) : normal
    if (quality!=='auto' || !mobile || ceiling<=.85) {
      limit=Infinity
      recovery=90
      probing=false
      resetSamples()
      if (quality==='eco') return Math.min(normal,.85)
      return quality==='high' ? normal : ceiling
    }
    if (overhead!==wasOverhead || interval===0 || interval>=1000) {
      probing=false
      resetSamples()
    }
    if (interval>0 && interval<1000) {
      stable++
      if (interval>45) {
        slow++
        if (++hitches>3) stable=hitches=0
      }
      if (stable%90===0) hitches=0
      if (++frames===24) {
        const current=Math.min(ceiling,limit)
        if (slow>=16 && current>.85) {
          limit=current>1 ? 1 : .85
          if (probing) recovery=Math.min(1440,recovery*2)
          probing=false
          resetSamples()
        }
        frames=slow=0
      }
      if (stable>=recovery && limit<ceiling) {
        limit=limit<1 ? 1 : Infinity
        probing=true
        resetSamples()
      } else if (probing && stable>=90) {
        recovery=90
        probing=false
      }
    }
    return Math.min(ceiling,limit)
  }
}

// Keep the user's zoom relative to the fitted view. A temporary distance limit
// (for example in portrait fullscreen) applies only to the rendered frame.
export function createViewZoom() {
  let ratio=1
  return {
    reset() { ratio=1 },
    remember(distance:number, fitted:number) { ratio=distance/fitted },
    distance(fitted:number, min:number, max:number) { return T.MathUtils.clamp(fitted*ratio,min,max) },
  }
}

export function keepCameraAboveGround(camera:T.PerspectiveCamera, target:T.Vector3,
  heightAt:(x:number,z:number)=>number) {
  const eye=camera.position
  const clearsGround=()=>eye.y>=Math.max(0,heightAt(eye.x,eye.z))+camera.near
  if (clearsGround()) return
  // Panning can put even a level orbit below the rocks. Begin the search
  // from directly above the target when the level position is obstructed.
  const offset=camera.position.clone().sub(target)
  const orbit=new T.Spherical().setFromVector3(offset)
  if (target.y+orbit.radius<heightAt(target.x,target.z)+camera.near) {
    // At close zoom even the top of the orbit can lie inside a rock.
    eye.y=Math.max(0,heightAt(eye.x,eye.z))+camera.near
    camera.lookAt(target)
    return
  }
  let blocked=orbit.phi
  orbit.phi=Math.min(blocked,Math.PI/2)
  eye.copy(target).add(offset.setFromSpherical(orbit))
  let clear=clearsGround() ? orbit.phi : 0
  for (let i=0;i<20;i++) {
    orbit.phi=(clear+blocked)/2
    eye.copy(target).add(offset.setFromSpherical(orbit))
    if (clearsGround()) clear=orbit.phi
    else blocked=orbit.phi
  }
  orbit.phi=clear
  eye.copy(target).add(offset.setFromSpherical(orbit))
  camera.lookAt(target)
}

// Fit the projected bounds with a margin on every edge of the frame.
export function observationDistance(corners:T.Vector3[], direction:T.Vector3, fov:number, aspect:number, fraction=.76) {
  const right = new T.Vector3(direction.z,0,-direction.x).normalize()
  const up = new T.Vector3().crossVectors(direction,right)
  const slope = fraction*Math.tan(T.MathUtils.degToRad(fov/2))
  let distance = 1.1
  for (const corner of corners) {
    const projection = Math.max(Math.abs(corner.dot(right))/aspect,Math.abs(corner.dot(up)))
    distance = Math.max(distance,corner.dot(direction)+projection/slope)
  }
  return distance
}

export function createOverviewFraming(tank:T.Group) {
  const target=new T.Vector3(0,1,0)
  const direction=new T.Vector3(.19,.39,1).normalize()
  const {min,max}=new T.Box3().setFromObject(tank)
  const corners:T.Vector3[]=[]
  for (const x of [min.x,max.x]) for (const y of [min.y,max.y]) for (const z of [min.z,max.z]) {
    corners.push(new T.Vector3(x,y,z).sub(target))
  }
  const distance=(fov:number,aspect:number,from=direction)=>Math.max(12.6,observationDistance(corners,from,fov,aspect,.96))
  return {target,direction,distance}
}

// Each step tests one sightline. Yield between rays so a difficult angle search
// can span frames while the aquarium and its input handlers keep running.
export function startObservationSearch(target:T.Vector3, distance:number | ((direction:T.Vector3)=>number),
  preferred:T.Vector3, samples:T.Vector3[], blocked:(eye:T.Vector3,sample:T.Vector3)=>boolean,
  minimumVisible=samples.length) {
  const best=preferred.clone(), eye=new T.Vector3()
  let bestCount=-1
  function eyeAt(direction:T.Vector3) {
    eye.copy(target).addScaledVector(direction,typeof distance==='number' ? distance : distance(direction))
  }
  function* visible(direction:T.Vector3) {
    eyeAt(direction)
    let count=0, hidden=0
    for (const sample of samples) {
      if (!blocked(eye,sample)) count++
      else hidden++
      yield
      if (samples.length-hidden<=bestCount) return count
    }
    if (count>bestCount) {
      best.copy(direction)
      bestCount=count
    }
    return count
  }
  function* search() {
    // On first focus, check the centre and both ends before tracing every
    // plume. A single ray through a gap in the seaweed can miss a whole blade.
    if (minimumVisible===samples.length && samples.length>=2) {
      const probes=[target,samples[0],samples[1]]
      const opposite=new T.Vector3(-preferred.x,preferred.y,-preferred.z)
      let most=0
      for (const direction of [preferred,opposite,preferred.clone().setY(3).normalize()]) {
        eyeAt(direction)
        let count=0
        for (const sample of probes) {
          if (!blocked(eye,sample)) count++
          if (count>most) {
            most=count
            best.copy(direction)
          }
          yield
        }
        if (most===probes.length) break
      }
    }
    const initial=best.clone()
    if ((yield* visible(initial))>=minimumVisible) return
    const yaw=Math.atan2(initial.x,initial.z)
    const candidate=new T.Vector3()
    for (const elevation of [Math.asin(preferred.y),Math.PI/3,Math.PI*.47,Math.PI/5]) {
      for (const turn of [0,1,-1,2,-2,3,-3,4]) {
        const angle=yaw+turn*Math.PI/4
        candidate.set(Math.cos(elevation)*Math.sin(angle),Math.sin(elevation),Math.cos(elevation)*Math.cos(angle))
        if ((yield* visible(candidate))===samples.length) return
      }
    }
  }
  const steps=search()
  function advance() {
    const deadline=performance.now()+3
    for (let rays=0;rays<128;rays++) {
      if (steps.next().done) return true
      if (performance.now()>=deadline) break
    }
    return false
  }
  return {direction:best,advance}
}
