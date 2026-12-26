import assert from 'node:assert/strict'
import {Group, Vector3} from 'three'
import {createAquarium} from '../src/aquarium.ts'
import {createCrawl} from '../src/crawl.ts'
import {createSurfaceDrift, freeSurfaceOffset} from '../src/surfaceDrift.ts'
import {createSeaSlug} from '../src/seaSlug.ts'
import {waveHeight} from '../src/tankGlass.ts'
import {limitX,limitZ,waterLevel} from '../src/tankDimensions.ts'

const aquarium=createAquarium()
const ground=aquarium.heightAt
const model=createSeaSlug(3,'dancer')
const swimmer=createCrawl(model.slug,aquarium,.25,8,true,.45)
const blue=createCrawl(createSeaSlug().slug,aquarium,.5,1)
swimmer.advance(8)
blue.wake()
let airborne=false,landed=false,liftoffs=0,lastSwim=0
const point=new Vector3()
for(let tick=0;tick<900;tick++) {
  const activity=swimmer.advance(.2)
  blue.advance(.2)
  assert.equal(blue.swim,0)
  const swim=swimmer.swim
  if(swim>0 && lastSwim===0) liftoffs++
  if(swim===1) airborne=true
  if(airborne && swim===0) landed=true
  assert(Math.abs(swim-lastSwim)<.11)
  lastSwim=swim
  const phase=tick*.25
  model.poseBody(phase,.08+.92*Math.max(activity,swimmer.stroke),0,0,activity*swimmer.bend,0,
    {stroke:swimmer.stroke,swimPhase:swimmer.swimPhase,probe:swimmer.probe})
  model.settleOnGround(ground,swim)
  model.slug.updateMatrixWorld()
  const body=model.slug.children[0]
  for(let i=tick%29;i<body.geometry.attributes.position.count;i+=29) {
    body.getVertexPosition(i,point).applyMatrix4(body.matrixWorld)
    assert(point.y>=0 && point.y<3.4 && Math.abs(point.x)<limitX && Math.abs(point.z)<limitZ)
    if(swim===1) assert(point.y>ground(point.x,point.z))
  }
}
assert(landed && liftoffs>=2)
console.log('Natural swimming, landing and tank bounds verified')

// Resolve the body arch and the mantle wave separately in a side view.
// A rigid lift or panning the whole animal cannot produce either signal.
{
  const animal=createSeaSlug(3,'dancer')
  const crawl=createCrawl(animal.slug,aquarium,.12,1,true,.45)
  const [mantle,horn]=animal.slug.children
  const at=(ring,side)=>mantle.getVertexPosition(ring*57+side,new Vector3())
  const width=()=>at(42,14).z-at(42,42).z
  const closed=width()
  const floor=()=>0
  animal.settleOnGround(floor)
  crawl.advance(1)
  const arch=[], left=[], right=[], leading=[], trailing=[], underside=[]
  for (let n=0;n<80;n++) {
    const beat=crawl.swimPhase
    animal.poseBody(0,1,0,0,0,0,{stroke:1,swimPhase:beat})
    animal.settleOnGround(floor,1)
    assert(width()>closed+.25 && horn.rotation.z>1)
    arch.push(at(84,0).y-at(42,0).y)
    const wave=(r,c)=>at(r,c).y-at(r,0).y
    left.push(wave(42,14))
    right.push(wave(42,42))
    underside.push(wave(42,20))
    leading.push(wave(56,14))
    trailing.push(wave(28,14))
    crawl.advance(.05)
  }
  const peak=values=>values.indexOf(Math.max(...values.slice(0,40)))
  assert(peak(leading)+10<peak(left) && peak(left)+10<peak(trailing))
  const span=values=>Math.max(...values)-Math.min(...values)
  assert(arch[20]-arch[60]>.30 && span(arch)<.50,'Keep the four-second body flexion shallow')
  assert(span(left)>.35 && span(left)<.55,'A visible margin wave should stay within a fifth of the body length')
  assert(span(underside)<.01,'The free edge should not carry the foot along with it')
  for (let n=0;n<40;n++) {
    assert(Math.abs(left[n]-left[n+40])<1e-5,'Two margin waves per body flexion')
    assert(Math.abs((left[n]-left[0])-(right[n]-right[0]))<1e-5,'Both sides must rise together')
  }
  animal.dispose()
}

const crowded=createCrawl(new Group(),aquarium,.25,1,true,.45)
for (let i=0;i<80;i++) {
  crowded.advance(.1,.26)
  assert.equal(crowded.progress,.25)
  assert.equal(crowded.swim,0,'A blocked swimmer should keep its foot on the ground')
  assert.equal(crowded.stroke,0,'A blocked swimmer should not beat its mantle in place')
}
let previousLift=0, previousStroke=0
for (let i=0;i<30;i++) {
  crowded.advance(.1,.7)
  assert(Math.abs(crowded.swim-previousLift)<.06)
  assert(Math.abs(crowded.stroke-previousStroke)<.06)
  previousLift=crowded.swim
  previousStroke=crowded.stroke
}
assert(crowded.progress>.25 && previousLift>.25 && previousStroke>.5)

const planted=createCrawl(new Group(),aquarium,.15,60,false,.45)
assert(planted.wake(.24,9))
assert(planted.advance(1,.24,()=>false,9)>.25)
assert.equal(planted.progress,.15)
assert(!planted.wake(.24,9))

// Isolate takeoff from changing terrain. A tap on a rock and on the sand
// should give the same clearance, with a visible stroke before either liftoff.
for (const elevation of [0,.8]) {
  const dancer = createSeaSlug(3,'dancer')
  const crawl = createCrawl(dancer.slug,aquarium,0,30,true,.45)
  const floor = () => elevation
  function frame(dt) {
    crawl.advance(dt)
    dancer.poseBody(0,.08+.92*crawl.stroke,0,0,0,0,{stroke:crawl.stroke})
    dancer.settleOnGround(floor,crawl.swim)
    return dancer.slug.position.y-elevation
  }
  let priorHeight = frame(0)
  frame(30)
  frame(.8)
  assert(crawl.stroke>.25 && crawl.swim===0)
  assert(!crawl.wake())
  let peak = 0, returned = false
  for (let i=0; i<300; i++) {
    const height = frame(.1)
    assert(Math.abs(height-priorHeight)<.035)
    priorHeight = height
    peak = Math.max(peak,height)
    if (peak>.45 && crawl.swim===0) { returned=true; break }
  }
  assert(peak>.45 && peak<.75 && returned)
}

// Measure the visible response to successive wakes without starting automatic bouts between them.
for (const canSwim of [false,true]) {
  const crawler=createCrawl(new Group(),aquarium,.25,60,canSwim,.45)
  const expected=canSwim ? ['crawl','pause','stretch','swim'] : ['crawl','pause','stretch']
  let last
  for (let cycle=0;cycle<3;cycle++) {
    const seen=[]
    for (let i=0;i<expected.length;i++) {
      assert(crawler.wake())
      assert(!crawler.wake(),'Repeated taps must let the reaction finish')
      let moved=false, planted=false, lifted=false
      for (let frame=0;frame<150;frame++) {
        const previous=crawler.progress
        const effort=crawler.advance(.2,undefined,()=>false)
        if (crawler.progress!==previous) moved=true
        else if (effort>.5) planted=true
        if (crawler.swim>0) lifted=true
      }
      const response=lifted ? 'swim' : !moved ? 'stretch' : planted ? 'pause' : 'crawl'
      assert.notEqual(response,last)
      last=response
      seen.push(response)
    }
    assert.deepEqual(seen.sort(),expected)
  }
}

const dragon=createSeaSlug(0,'dragon')
const drift=createSurfaceDrift(dragon.slug,.37)
const fans = []
dragon.slug.traverse(part => {
  if (part.isMesh && part.geometry.morphAttributes.position?.length === 1) fans.push(part)
})
assert.equal(fans.length,6)
const curls=[]
for (const fan of fans) {
  const rest = fan.geometry.getAttribute('position')
  const curled = fan.geometry.morphAttributes.position[0]
  let tip = 0
  for (let i=1; i<rest.count; i++) {
    if (Math.abs(rest.getZ(i)) > Math.abs(rest.getZ(tip))) tip = i
  }
  assert(new Vector3().fromBufferAttribute(rest,tip).distanceTo(point.fromBufferAttribute(curled,tip)) > .2)
  const weights=[]
  for (let i=0;i<24;i++) {
    dragon.poseBody(i*Math.PI/12,.35)
    weights.push(fan.morphTargetInfluences[0])
  }
  const range=Math.max(...weights)-Math.min(...weights)
  assert(range>.1,'Even the trailing fans must flex at their tips')
  curls.push(range)
}
assert(curls[0]>1.8*curls[2] && curls[2]>1.5*curls[4],'The front pair must lead the stroke')
drift.advance(0,false)
dragon.poseBody(drift.phase,.08,drift.crossflow)
drift.settle(dragon.footPosition)
const prior=new Vector3()
let coasting=0, rowing=0, sideDrift=0, lowest=Infinity, highest=-Infinity
let widest=0, deepest=0
for(let tick=0;tick<2400;tick++){
  prior.copy(dragon.slug.position)
  const effort=drift.advance(.25,false)
  dragon.poseBody(drift.phase,.08+.92*effort,drift.crossflow)
  drift.settle(dragon.footPosition)
  const {x,y,z}=dragon.slug.position
  const horizontalStep=Math.hypot(x-prior.x,z-prior.z)
  assert(horizontalStep>.008 && horizontalStep<.08)
  // Remain belly-up at the interface, including while passing a bend.
  if (tick%8===0) {
    const body=dragon.slug.children[0]
    dragon.slug.updateMatrixWorld()
    let gap=Infinity
    for (let j=0;j<body.geometry.attributes.position.count;j++) {
      body.getVertexPosition(j,point).applyMatrix4(body.matrixWorld)
      gap=Math.min(gap,waterLevel+waveHeight(point.x,point.z,(tick+1)*.25*.54)-point.y)
    }
    assert(gap>0 && gap<=.0031,'The posed foot must touch the surface film from below')
  }
  assert(Math.abs(y-prior.y)<.02)
  assert(Math.abs(dragon.slug.rotation.x-Math.PI)<.25)
  lowest=Math.min(lowest,y)
  highest=Math.max(highest,y)
  if (effort<.15) coasting++
  if (effort>.55) rowing++
  if (Math.abs(drift.crossflow)>.45) sideDrift++
  widest=Math.max(widest,Math.abs(x))
  deepest=Math.max(deepest,Math.abs(z))
  assert(Math.abs(x)<limitX-.70 && Math.abs(z)<limitZ-.70)
}
assert(widest>4.5 && deepest>2.5,'The drifter must use the expanded water surface')
assert(highest-lowest>.04,'Passing waves should lift and release the animal')
assert(coasting>1500 && rowing>220 && sideDrift>150,'Drift between brief bouts of rowing')
// Compare at the same time so a spontaneous rowing bout doesn't mask decay.
const control=createSurfaceDrift(new Group(),.37,600)
drift.wake()
assert(drift.advance(.1,false)-control.advance(.1,false)>.25)
assert(Math.abs(drift.advance(5,false)-control.advance(5,false))<.04)
prior.copy(dragon.slug.position)
drift.advance(0,false)
assert(dragon.slug.position.equals(prior))
drift.advance(.25,true)
const reducedHeight = dragon.slug.position.y
assert.equal(reducedHeight,prior.y)
drift.advance(8,true)
assert.equal(dragon.slug.position.y,reducedHeight)
drift.advance(0,false)
assert.equal(dragon.slug.position.y,reducedHeight)
console.log('Surface buoyancy, intermittent rowing, reduced motion and tap response verified')

// Retrigger during decay without resetting the current pose.
const response=createSurfaceDrift(createSeaSlug(5,'dragon').slug,.37)
assert(response.wake())
const before=response.advance(55/60,false)
assert(response.wake())
assert(Math.abs(response.advance(0,false)-before)<1e-8)
assert(response.advance(1/60,false)>before)

// Fanning and turning produce distinct poses while the same current carries both animals.
const nudged=new Group(), untouched=new Group()
const a=createSurfaceDrift(nudged,.37), b=createSurfaceDrift(untouched,.37)
a.advance(0,false)
b.advance(0,false)
const turns=[]
for (let i=0;i<2;i++) {
  assert(a.wake())
  let angle=0
  for (let tick=0;tick<300;tick++) {
    a.advance(.1,false)
    b.advance(.1,false)
    assert.equal(nudged.position.x,untouched.position.x)
    assert.equal(nudged.position.z,untouched.position.z)
    // A turning animal spans a different set of wave crests.
    assert(Math.abs(nudged.position.y-untouched.position.y)<.02)
    angle=Math.max(angle,Math.abs(nudged.rotation.y-untouched.rotation.y))
  }
  turns.push(angle)
}
assert(Math.min(...turns)<.001 && Math.max(...turns)>.12)

// Fill the moving orbit, including replacements added well after startup.
const swimmers=[]
const origin=.37
let elapsed=0
function addDrifter() {
  const offset=freeSurfaceOffset(origin,swimmers.map(({drift})=>drift.offset),12)
  const model=createSeaSlug(0,'dragon')
  swimmers.push({model,drift:createSurfaceDrift(model.slug,offset,elapsed)})
}
for (let tick=0;tick<1200;tick++) {
  if (tick===500) swimmers.splice(3,1)
  if (swimmers.length<12) addDrifter()
  elapsed+=.25
  for (const {model,drift} of swimmers) {
    const activity=drift.advance(.25,false)
    // Sample the actual posed mesh at both sharp ends of the orbit and after additions.
    if (tick%57===0) {
      model.poseBody(elapsed,activity,drift.crossflow)
      model.slug.updateMatrixWorld()
      model.slug.traverse(part=>{
        if (!part.isMesh) return
        for (let i=0;i<part.geometry.attributes.position.count;i++) {
          part.getVertexPosition(i,point).applyMatrix4(part.matrixWorld)
          assert(point.distanceTo(model.slug.position)<.70)
          assert(Math.abs(point.x)<limitX && Math.abs(point.z)<limitZ)
        }
      })
    }
  }
  for (let i=0;i<swimmers.length;i++) for (let j=0;j<i;j++) {
    const a=swimmers[i].model.slug.position, b=swimmers[j].model.slug.position
    assert(Math.hypot(a.x-b.x,a.z-b.z)>1.40,'Each pair must clear both posed models')
  }
}
console.log('Twelve surface drifters stay separated through additions, replacements and full orbits')
