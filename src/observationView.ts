import * as T from 'three'

// Try nearby angles first so an unobstructed view retains its current direction.
export function observationDirection(target:T.Vector3, distance:number, preferred:T.Vector3,
  samples:T.Vector3[], obstacles:T.Object3D[], minimumVisible=samples.length) {
  const ray = new T.Raycaster()
  const eye = new T.Vector3(), candidate = new T.Vector3()
  const best = preferred.clone()
  let bestCount = -1
  function visible(direction:T.Vector3) {
    eye.copy(target).addScaledVector(direction,distance)
    let count = 0
    for (const point of samples) {
      ray.ray.origin.copy(point)
      ray.ray.direction.subVectors(eye,point)
      ray.far=ray.ray.direction.length()
      ray.ray.direction.normalize()
      ray.near=.005
      if (!ray.intersectObjects(obstacles,false).length) count++
    }
    if (count>bestCount) {
      best.copy(direction)
      bestCount=count
    }
    return count
  }

  if (visible(preferred)>=minimumVisible) return best
  const yaw = Math.atan2(preferred.x,preferred.z)
  for (const elevation of [Math.PI/5,Math.PI/3,Math.PI*.47]) {
    for (const turn of [0,1,-1,2,-2,3,-3,4]) {
      const angle = yaw+turn*Math.PI/4
      candidate.set(Math.cos(elevation)*Math.sin(angle),Math.sin(elevation),Math.cos(elevation)*Math.cos(angle))
      if (visible(candidate)===samples.length) return best
    }
  }
  return best
}
