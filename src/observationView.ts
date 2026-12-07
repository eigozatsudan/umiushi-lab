import * as T from 'three'

// Fit the posed bounds inside the middle 76% of each screen dimension.
export function observationDistance(corners:T.Vector3[], direction:T.Vector3, fov:number, aspect:number) {
  const right = new T.Vector3(direction.z,0,-direction.x).normalize()
  const up = new T.Vector3().crossVectors(direction,right)
  const slope = .76*Math.tan(T.MathUtils.degToRad(fov/2))
  let distance = 1.1
  for (const corner of corners) {
    const projection = Math.max(Math.abs(corner.dot(right))/aspect,Math.abs(corner.dot(up)))
    distance = Math.max(distance,corner.dot(direction)+projection/slope)
  }
  return distance
}

// Each step tests one sightline. Yield between rays so a difficult angle search
// can span frames while the aquarium and its input handlers keep running.
export function startObservationSearch(target:T.Vector3, distance:number | ((direction:T.Vector3)=>number),
  preferred:T.Vector3, samples:T.Vector3[], blocked:(eye:T.Vector3,sample:T.Vector3)=>boolean,
  minimumVisible=samples.length) {
  const best=preferred.clone(), eye=new T.Vector3()
  let bestCount=-1
  function* visible(direction:T.Vector3) {
    eye.copy(target).addScaledVector(direction,typeof distance==='number' ? distance : distance(direction))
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
    if ((yield* visible(preferred))>=minimumVisible) return
    const yaw=Math.atan2(preferred.x,preferred.z)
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
