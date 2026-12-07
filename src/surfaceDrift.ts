import type {Group} from 'three'

export function createSurfaceDrift(slug: Group, start = Math.random()) {
  const seed = start * 2 * Math.PI
  let angle = seed
  let elapsed = 0
  let swellTime = 0
  let tapAge = Infinity
  let initialResponse = 0
  function tapResponse() {
    return (1-(1-initialResponse)*Math.exp(-7*tapAge))*Math.exp(-.9*tapAge)
  }
  let heading: number | undefined
  let crossflow = 0
  slug.scale.setScalar(.45)
  slug.rotation.order = 'YXZ'

  function advance(seconds: number, reducedMotion: boolean) {
    elapsed += seconds
    tapAge += seconds
    const current = .5 + .3*Math.sin(elapsed*.11 + seed) + .2*Math.sin(elapsed*.043 - seed)
    angle += seconds * (.048 + .032*current)
    // Vary the width and shear of the circulation as the current shifts.
    const radiusX = 2.52 + .28*Math.sin(elapsed*.039+seed)
    const radiusZ = 1.28 + .16*Math.sin(elapsed*.057-seed)
    const shear = .25*Math.sin(elapsed*.066+seed)
    const x = radiusX*Math.cos(angle)
    const z = radiusZ*Math.sin(angle) + shear*Math.cos(angle)
    const dx = -radiusX*Math.sin(angle)
    const dz = radiusZ*Math.cos(angle) - shear*Math.sin(angle)
    const waves = .64*Math.sin(elapsed*.68+seed) + .36*Math.sin(elapsed*1.11-seed)
    // A passing swell carries the floating animal down briefly, then releases it.
    // Keep the current depth when reduced motion is enabled mid-swell.
    if (!reducedMotion) swellTime += seconds
    const swellPhase = swellTime*.26 + .48*Math.sin(swellTime*.11+seed)
    const crest = Math.max(0, Math.sin(swellPhase))
    const depth = crest*crest*(.95+.20*Math.sin(swellTime*.073+seed))
    slug.position.set(x, 3.28-depth + (reducedMotion ? 0 : .036*waves), z)

    // The water carries the body sideways while its heading gradually catches up.
    const tangent = Math.atan2(-dz,dx)
    const target = tangent + .65*Math.sin(elapsed*.095+seed) + .26*Math.sin(elapsed*.16-seed)
    heading ??= target
    const error = Math.atan2(Math.sin(target-heading),Math.cos(target-heading))
    heading += error * -Math.expm1(-seconds*.43)
    crossflow = reducedMotion ? 0 : Math.sin(tangent-heading)*(.45+.55*current)
    slug.rotation.y = heading
    slug.rotation.x = Math.PI + (reducedMotion ? 0 : .09*waves+.12*crossflow)
    slug.rotation.z = reducedMotion ? 0 : .047*Math.sin(elapsed*.51+seed)+.025*waves

    // A short rise and a longer decay keep a tap from snapping the body into a new pose.
    return .19 + .19*current + .6*tapResponse()
  }
  function wake() {
    if (tapAge<=.9) return false
    initialResponse=tapResponse()
    tapAge=0
    return true
  }
  return {advance,wake,get crossflow(){ return crossflow }}
}
