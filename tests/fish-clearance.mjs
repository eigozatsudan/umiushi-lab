import assert from 'node:assert/strict'
import {Box3} from 'three'
import {createAquarium} from '../src/aquarium.ts'
import {createCrawl} from '../src/crawl.ts'
import {createSeaSlug} from '../src/seaSlug.ts'
import {schoolWithSeed} from './support/fish.mjs'

// A dancer leaving the tall left rock reaches the path of the lowest fish.
// Compare the two fully deformed meshes over the entire pass.
const tank=createAquarium(), school=schoolWithSeed(10), control=schoolWithSeed(10)
const model=createSeaSlug(3,'dancer'), {slug}=model
const residents=[{kind:'dancer',slug}]
const crawl=createCrawl(slug,tank,.681,14.4,true,.45)
const dancerBounds=new Box3(), fishBounds=new Box3()
let closest=Infinity, passes=0, lastHeight=0, biggestRise=0, unguardedGap=Infinity
const random=Math.random
try {
  Math.random=()=>.91
  for (let tick=1;tick<=320;tick++) {
    const activity=crawl.advance(.1,.181,()=>true,2)
    model.poseBody(.08*tick,.08+.92*Math.max(activity,crawl.stroke),0,0,crawl.bend*activity,0,
      {stroke:crawl.stroke,swimPhase:crawl.swimPhase})
    model.settleOnGround(tank.heightAt,crawl.swim)
    school.advance(.1,residents)
    control.advance(.1)
    const unguarded=control.group.children[2]
    if (slug.position.y>1.3 && Math.hypot(unguarded.position.x-slug.position.x,unguarded.position.z-slug.position.z)<.6) {
      dancerBounds.setFromObject(slug,true)
      fishBounds.setFromObject(unguarded,true)
      unguardedGap=Math.min(unguardedGap,fishBounds.min.y-dancerBounds.max.y)
    }
    const fish=school.group.children[2]
    if (tick>1) biggestRise=Math.max(biggestRise,Math.abs(fish.position.y-lastHeight))
    lastHeight=fish.position.y
    if (Math.hypot(fish.position.x-slug.position.x,fish.position.z-slug.position.z)>.95 || slug.position.y<1.3) continue
    passes++
    dancerBounds.setFromObject(slug,true)
    fishBounds.setFromObject(fish,true)
    closest=Math.min(closest,fishBounds.min.y-dancerBounds.max.y)
  }
} finally { Math.random=random }
assert(unguardedGap<0,'The control route must cross the height of the dancer gills')
assert(passes>5,'The lowest fish did not pass over the swimming dancer')
assert(closest>.04,'Fish fins touched the dancer gills')
assert(biggestRise<.10,'Fish jumped while avoiding the gills')

// With reduced motion the lowest fish stays over the left rock, directly
// above the route of a dancer swimming up from its initial rest.
const still=schoolWithSeed(10), fish=still.group.children[2]
const resting=fish.position.clone(), heading=fish.quaternion.clone()
const pose=fish.children.map(mesh=>mesh.morphTargetInfluences.slice())
const swimmer=createCrawl(slug,tank,.681,4,true,.45)
let overlap=false
try {
  Math.random=()=>.91
  for (let tick=0;tick<200;tick++) {
    swimmer.advance(.1)
    model.poseBody(.681*2*Math.PI,.08)
    model.settleOnGround(tank.heightAt,swimmer.swim)
    still.advance(.1,residents,true)
    assert.equal(fish.position.x,resting.x)
    assert.equal(fish.position.z,resting.z)
    if (Math.hypot(slug.position.x-resting.x,slug.position.z-resting.z)>.8) continue
    dancerBounds.setFromObject(slug,true)
    fishBounds.setFromObject(fish,true)
    if (fishBounds.min.y-(fish.position.y-resting.y)<dancerBounds.max.y) overlap=true
    assert(fishBounds.min.y>dancerBounds.max.y,'A stationary fish intersected the dancer')
  }
} finally { Math.random=random }
assert(overlap,'The dancer must reach the stationary fish’s original depth')
still.advance(.1,[],true)
assert(fish.position.equals(resting))
assert(fish.quaternion.equals(heading))
assert.deepEqual(fish.children.map(mesh=>mesh.morphTargetInfluences),pose)
