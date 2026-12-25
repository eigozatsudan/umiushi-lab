import assert from 'node:assert/strict'
import {Group, Raycaster, Vector3} from 'three'
import {createSpongeMeal,createSurfaceMeal,spongeSpot} from '../src/feeding.ts'
import {createAquarium} from '../src/aquarium.ts'
import {createSeaSlug} from '../src/seaSlug.ts'
import {createCrawl,spaceCrawlers,residentCrawlScale} from '../src/crawl.ts'
import {canPassFeeder,findFeedingRoute,clearFeedingPath} from '../src/feedingRoute.ts'
import {createSurfaceDrift,freeSurfaceOffset} from '../src/surfaceDrift.ts'
import {waterLevel} from '../src/tankDimensions.ts'

const aquarium=createAquarium(), ground=aquarium.heightAt
const tank=new Group()
// Check every foot vertex against the rendered triangles on the steep right flank.
{
  const slug=new Group()
  createCrawl(slug,aquarium,.15,60,false,.45).advance(0)
  const meal=createSpongeMeal(slug,new Vector3(3.548293,0,-.951447),ground,[slug])
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0)), vertex=new Vector3()
  for (const lobe of meal.food.children) {
    const vertices=lobe.geometry.getAttribute('position')
    const rings=lobe.geometry.parameters.points.length
    for (let i=0;i<vertices.count;i+=rings) {
      lobe.localToWorld(vertex.fromBufferAttribute(vertices,i))
      ray.ray.origin.set(vertex.x,4,vertex.z)
      assert(Math.abs(ray.intersectObjects(aquarium.surfaces)[0].point.y-vertex.y)<.001)
      if (i+rings<vertices.count) {
        const next=lobe.localToWorld(new Vector3().fromBufferAttribute(vertices,i+rings))
        vertex.lerp(next,.5)
        ray.ray.origin.set(vertex.x,4,vertex.z)
        assert(vertex.y-ray.intersectObjects(aquarium.surfaces)[0].point.y<.01,'A sponge rim bridges a crease in the rock')
      }
    }
  }
  meal.dispose()
}
// The patrol crosses the centre of the rock. Both passing animals and the
// eater turning away from its patrol slot must stay above the sponge.
for (const eating of [false,true]) {
  const eater=new Group(), blocker=new Group()
  const model=eating ? createSeaSlug(0,'blue') : createSeaSlug(1,'anna'), {slug}=model
  const patrol=createCrawl(slug,aquarium,eating ? .01 : .95,60,false,.45)
  patrol.advance(0)
  const home=slug.position.clone(), heading=slug.rotation.y
  createCrawl(eater,aquarium,.4,60,false,.45).advance(0)
  blocker.position.copy(eater.position)
  const target=aquarium.centerRock.position
  const meal=eating ? createSpongeMeal(slug,target,ground,[slug],aquarium.feedingObstacles)
    : createSpongeMeal(eater,target,ground,[eater,blocker,slug])
  assert.equal(meal.waiting,!eating)
  const from=target.clone().add(new Vector3(-2,0,0))
  assert(!meal.canPass(from,target,slug))
  assert(meal.canPass(target.clone().lerp(from,.2),from,slug))
  const body=slug.children[0], vertex=new Vector3()
  const rims=meal.food.children.map(lobe=>{
    const positions=lobe.geometry.attributes.position
    let top=-Infinity
    for (let i=0;i<positions.count;i++) top=Math.max(top,lobe.position.y+positions.getY(i)*lobe.scale.x)
    return {center:lobe.position,radius:.12*lobe.scale.x,top}
  })
  let supported=0
  for (let i=0;i<=50;i++) {
    const previous=slug.position.clone()
    if (eating) {
      meal.advance(.1,home,heading)
      assert(!meal.onPatrol)
    } else {
      patrol.setProgress((.95+i*.002)%1)
      patrol.advance(0)
    }
    const surface=meal.patrolGround(slug)
    if (i && !eating) assert(meal.canPass(previous,slug.position,slug,surface))
    model.poseBody(i*.2,.8)
    model.settleOnGround(surface)
    slug.updateMatrixWorld()
    for (let j=0;j<body.geometry.attributes.position.count;j+=3) {
      body.getVertexPosition(j,vertex).applyMatrix4(body.matrixWorld)
      for (const {center,radius,top} of rims) {
        if (Math.hypot(vertex.x-center.x,vertex.z-center.z)>radius) continue
        assert(vertex.y>=top,'Body entered a sponge lobe')
        supported++
      }
    }
  }
  assert(supported>0)
  meal.dispose()
}
function feedOnRock(start,point,occupied,{editRoster=false,growAtBend=false,crowdOnReturn=false}={}) {
  const model=createSeaSlug(), slug=model.slug
  const crawl=createCrawl(slug,aquarium,start,60,false,growAtBend ? .40 : .45)
  crawl.advance(0)
  const patrols=[]
  const neighbours=occupied.map((slot,i)=>{
    const resident=createSeaSlug(i,'anna')
    const patrol=createCrawl(resident.slug,aquarium,slot,60,false,.45)
    patrol.advance(0)
    patrols.push(patrol)
    return resident.slug
  })
  const home=slug.position.clone()
  let homeHeading=slug.rotation.y
  const residents=[slug,...neighbours]
  const meal=createSpongeMeal(slug,point,ground,residents,aquarium.feedingObstacles)
  tank.add(meal.food)
  let bites=0, contacts=0
  let addedWhileEating=false, resizedOnReturn=false
  let pendingLayout
  let phase=0, footPhase=0, previousEffort=0, maxStep=0
  for (let tick=0;tick<12000 && meal.stage!=='finished';tick++) {
    // The neighbour rests across the food before continuing along its own circuit.
    if (occupied.length && tick===200) {
      // Reopen the route on a roster change while keeping the resident nearest the food.
      neighbours.splice(1)
      residents.splice(2)
    }
    if (occupied.length && tick>=200) {
      const patrol=patrols[0]
      const previous=neighbours[0].position.clone(), oldSlot=patrol.progress
      const slot=Math.min(oldSlot+.0002,occupied[0]+.15)%1
      patrol.setProgress(slot)
      patrol.advance(0)
      if (!meal.canPass(previous,neighbours[0].position,neighbours[0],meal.patrolGround(neighbours[0]))) {
        patrol.setProgress(oldSlot)
        patrol.advance(0)
      }
    }
    const before=slug.position.clone(), beforeHeading=slug.rotation.y
    if (crowdOnReturn && !pendingLayout && meal.stage==='returning') {
      const crawlers=[crawl]
      for (let count=2;count<=9;count++) {
        const slots=crawlers.map(c=>c.progress).sort((a,b)=>a-b)
        const gaps=slots.map((slot,i)=>(slots[i+1] ?? slots[0]+1)-slot)
        const widest=gaps.indexOf(Math.max(...gaps))
        const other=new Group()
        other.userData.crawlRadius=1.85
        crawlers.push(createCrawl(other,aquarium,(slots[widest]+gaps[widest]/2)%1,60,false,.45))
        if (!spaceCrawlers(crawlers,crawl,meal.canPlace)) {
          pendingLayout=crawlers
          meal.returnToPatrol()
          break
        }
        residents.push(other)
        for (const c of crawlers) c.advance(0)
        meal.advance(0,slug.position,slug.rotation.y)
        assert(Math.hypot(slug.position.x-before.x,slug.position.z-before.z)<1e-9)
      }
      assert.equal(pendingLayout?.length,9,'The ninth resident would block the return lane')
    }
    if (growAtBend && tick===51) slug.scale.setScalar(.45)
    if (editRoster && !addedWhileEating && contacts===3) {
      const added=new Group()
      createCrawl(added,aquarium,.78,60,false,.45).advance(0)
      residents.push(added)
      // Re-spacing writes the patrol pose into the mesh before the zero-time meal update.
      crawl.setProgress(start+.02)
      crawl.advance(0)
      home.copy(slug.position)
      homeHeading=slug.rotation.y
      meal.advance(0,home,homeHeading)
      assert(Math.hypot(slug.position.x-before.x,slug.position.z-before.z)<1e-9)
      assert.equal(meal.stage,'eating')
      addedWhileEating=true
    }
    if (editRoster && !resizedOnReturn && meal.stage==='returning') {
      slug.scale.setScalar(.40)
      crawl.advance(0)
      meal.advance(0,slug.position,slug.rotation.y)
      assert(Math.hypot(slug.position.x-before.x,slug.position.z-before.z)<1e-9)
      assert.equal(meal.stage,'returning')
      resizedOnReturn=true
    }
    const effort=meal.advance(.05,home,homeHeading)
    const turn=slug.rotation.y-beforeHeading
    assert(Math.hypot(slug.position.x-before.x,slug.position.z-before.z)<=.07*.05,'Feeder outran the normal crawl')
    assert(Math.abs(Math.atan2(Math.sin(turn),Math.cos(turn)))<=.5*.05,'Feeder turned abruptly')
    assert(Math.abs(effort-previousEffort)<=.05,'Feeding gait changed abruptly')
    previousEffort=effort
    for (const canopy of aquarium.seaweed.canopies) {
      assert(canopy.some(plane=>plane.distanceToPoint(slug.position)>slug.userData.crawlRadius*slug.scale.x),
        'The feeder crossed a swaying canopy')
    }
    for (const colony of aquarium.feedingObstacles.reefs) {
      assert(colony.some(plane=>plane.distanceToPoint(slug.position)>.35),
        'The feeding route passed over a coral or sponge colony')
    }
    for (const other of neighbours) {
      assert(Math.hypot(other.position.x-slug.position.x,other.position.z-slug.position.z)>1.30,
        'Feeder crossed an occupied patrol position')
    }
    phase+=.05*(.28+.52*effort)
    footPhase+=7.6*Math.hypot(slug.position.x-before.x,slug.position.z-before.z)/slug.scale.x
    model.poseBody(phase,.08+.92*effort,0,0,meal.steering,0,{footPhase})
    model.settleOnGround(meal.patrolGround(slug))
    if (tick) maxStep=Math.max(maxStep,Math.abs(slug.position.y-before.y))
    model.poseBite()
    const lobe=meal.food.children.find(l=>l.visible), size=lobe?.scale.x
    let touched=false
    meal.graze(.05,model.mouthPosition,(point,bite)=>{
      if (!model.poseBite(point,bite)) return false
      // Verify that the actual posed lip reaches a vertex of the current lobe before it shrinks.
      const lips=slug.children.at(-1)
      const tip=lips.localToWorld(new Vector3(.13,0,0))
      assert(tip.distanceTo(point)<.01)
      const vertex=new Vector3(), positions=lobe.geometry.attributes.position
      let gap=Infinity
      for (let j=0;j<positions.count;j++) gap=Math.min(gap,lobe.localToWorld(vertex.fromBufferAttribute(positions,j)).distanceTo(point))
      assert(gap<.001)
      touched=true
      return true
    })
    if (lobe && lobe.scale.x<size) {
      assert(touched,'A lobe shrank without 3D contact')
      contacts++
      if (!lobe.visible) bites++
    }
  }
  assert.equal(meal.stage,'finished','Feeder must eat and return: '+JSON.stringify({start,point,occupied,bites,stage:meal.stage}))
  assert.equal(bites,5)
  assert(contacts>=95)
  if (editRoster) assert(addedWhileEating && resizedOnReturn)
  assert(Math.hypot(slug.position.x-home.x,slug.position.z-home.z)<.01)
  if (crowdOnReturn) {
    assert(spaceCrawlers(pendingLayout,crawl))
    crawl.advance(0)
    assert.equal(crawl.progress,start)
  }
  meal.dispose()
  assert.equal(tank.children.length,0)
  return maxStep
}
// Check both the initial pivot beside the left ledge and the crossing to
// the right rock. The body used to drop abruptly from the coral rim.
const crossingStep=feedOnRock(.7375,aquarium.rightRock.position,[])
assert(crossingStep<.04,'The feeder jumped at a ledge: '+crossingStep)
feedOnRock(.5,new Vector3(3.6,0,-1.2),[],{editRoster:true})
feedOnRock(.36,aquarium.centerRock.position,[],{growAtBend:true})
feedOnRock(.15,aquarium.rightRock.position,[],{crowdOnReturn:true})
feedOnRock(5/6,aquarium.centerRock.position,Array.from({length:7},(_,i)=>(5/6+(i+1)/8)%1))

// A tap at the outer lip of the right rock used to repeat the first bite forever.
const edge=new Vector3(3.1355633247673236,.07504478127685048,-2.078339988409272)
const spot=spongeSpot(edge,aquarium.rightRock.position,ground,.45)
assert.equal(ground.contactAt(spot.x,spot.z).mesh,aquarium.rightRock)
feedOnRock(.5,spot,[])
const flat=new Vector3(.1,0,.2)
assert(spongeSpot(flat,new Vector3(),()=>0,.45).equals(flat))

// A new resident's patrol slot would run through a blue slug feeding on the right rock.
{
  const eater=new Group(), patrol=createCrawl(eater,aquarium,.85,60,false,.45)
  eater.userData.crawlRadius=1.43
  patrol.advance(0)
  const home=eater.position.clone(), yaw=eater.rotation.y
  const residents=[eater]
  const meal=createSpongeMeal(eater,aquarium.rightRock.position,ground,residents,aquarium.feedingObstacles)
  for (let i=0;i<2200 && meal.stage!=='eating';i++) {
    meal.advance(.1,home,yaw)
    meal.graze(.1,out=>out.copy(eater.position),()=>true)
  }
  assert.equal(meal.stage,'eating')
  const feedingPosition=eater.position.clone()
  for (const count of [2,12]) {
    const crawlers=[patrol]
    eater.scale.setScalar(residentCrawlScale(count))
    for (let i=1;i<count;i++) {
      const other=new Group()
      other.userData.crawlRadius=1.43
      const crawl=createCrawl(other,aquarium,(.85+i/count)%1,60,false,eater.scale.x)
      crawlers.push(crawl)
    }
    const point=new Vector3()
    assert(crawlers.some(c=>!meal.canPlace(c.pointAt(c.progress,point),c.slug)))
    if (count===12) {
      // No layout at capacity leaves this long feeding lane clear. Return before placing anyone.
      assert.equal(spaceCrawlers(crawlers,patrol,meal.canPlace),false)
      eater.scale.setScalar(.45)
      meal.returnToPatrol()
      meal.advance(0,home,yaw)
      assert(eater.position.equals(feedingPosition))
      for (let i=0;i<6000 && !meal.onPatrol;i++) {
        const previous=eater.position.clone()
        meal.advance(.1,home,yaw)
        assert(eater.position.distanceTo(previous)<=.006)
      }
      assert(meal.waiting && eater.position.distanceTo(home)<.001)
      for (const {slug} of crawlers) slug.scale.setScalar(residentCrawlScale(count))
      // The remaining sponge occupies a required slot, so the scene removes it after the return.
      assert.equal(spaceCrawlers(crawlers,patrol,meal.canPlace),false)
      meal.dispose()
      assert(spaceCrawlers(crawlers,patrol))
      patrol.advance(0)
      assert(eater.position.distanceTo(home)<1e-9)
      break
    }
    assert(spaceCrawlers(crawlers,patrol,meal.canPlace))
    for (const crawl of crawlers) {
      if (crawl===patrol) continue
      crawl.advance(0)
      assert(meal.canPlace(crawl.slug.position,crawl.slug))
      if (count===2) residents.push(crawl.slug)
    }
    if (count===2) assert(eater.position.equals(feedingPosition))
  }
}

// A sponge behind the animal engages the head and moves the foot through a turn.
{
  const model=createSeaSlug(), slug=model.slug
  const crawl=createCrawl(slug,aquarium,.55,60,false,.45)
  crawl.advance(0)
  const home=slug.position.clone(), yaw=slug.rotation.y
  const meal=createSpongeMeal(slug,aquarium.rightRock.position,ground,[slug],aquarium.feedingObstacles)
  let walking=0
  for (let i=0;i<100;i++) walking=meal.advance(1/30,home,yaw)
  assert(Math.abs(meal.steering)>.4 && walking>.2)
  assert(Math.hypot(home.x-slug.position.x,home.z-slug.position.z)>.02)
  meal.dispose()
}

// Taking hold of the jelly must preserve its orientation on the first contact frame.
{
  const eater=new Group(), drift=createSurfaceDrift(eater,.14)
  drift.advance(0,false)
  const meal=createSurfaceMeal(eater,drift.progress,[])
  let caught=false
  for (let i=0;i<1200 && meal.stage!=='finished';i++) {
    drift.advance(1/60,false,true,meal.stage==='approaching' ? meal.food.position : undefined)
    const yaw=meal.food.rotation.y
    meal.advance(1/60,drift.progress,false)
    assert(Math.abs(meal.food.rotation.y-yaw)<=2.4/60+1e-9)
    if (meal.stage==='eating') caught=true
  }
  assert(caught)
  meal.dispose()
}

// Yielding stops travel immediately and eases the planted gait down and back up.
{
  const slug=new Group(), crawl=createCrawl(slug,aquarium,.25,60,false,.45)
  crawl.resumeCrawl(0)
  assert.equal(crawl.advance(3),1)
  const before=crawl.progress
  const step=clear=>crawl.advance(.1,undefined,()=>true,1,()=>clear)
  const first=step(false)
  assert(first<1 && first>.9)
  for (let i=0;i<20;i++) step(false)
  assert.equal(crawl.progress,before)
  assert.equal(step(false),0)
  const resumed=step(true)
  assert(resumed>0 && resumed<.05)
  assert(crawl.progress>before)
}

// Even the last surface slot stays clear without moving a visible jelly on a roster edit.
{
  const swimmers=[],occupied=[]
  for (let i=0;i<11;i++) {
    const slug=new Group(), drift=createSurfaceDrift(slug,i/12,7)
    drift.advance(0,false)
    swimmers.push({slug,drift})
    occupied.push(drift.offset)
  }
  const {slug,drift}=swimmers[10], bodies=swimmers.map(s=>s.slug)
  const meal=createSurfaceMeal(slug,drift.progress,bodies)
  const slot=freeSurfaceOffset(0,occupied,12,7,meal.food.position)
  const newcomer=new Group()
  createSurfaceDrift(newcomer,slot,7).advance(0,false)
  const distance=()=>Math.hypot(newcomer.position.x-meal.food.position.x,newcomer.position.z-meal.food.position.z)
  assert(distance()>.9)
  const alternate=freeSurfaceOffset(0,occupied.slice(1),12,7,newcomer.position)
  assert.equal(alternate,0)
  bodies.push(newcomer)
  const before=meal.food.position.clone()
  meal.advance(0,drift.progress,false)
  assert(meal.food.position.equals(before))
  assert(distance()>.9)
  meal.dispose()
}

// A feeder which leaves mid-stride keeps its gait, then eases back onto patrol after the meal.
{
  const slug=new Group(), crawl=createCrawl(slug,aquarium,.5,60,false,.45)
  crawl.resumeCrawl(0)
  const effort=crawl.advance(3)
  assert.equal(effort,1)
  const meal=createSpongeMeal(slug,new Vector3(3.6,0,-1.2),ground,[slug])
  assert(!meal.waiting)
  assert.equal(meal.advance(0,slug.position,slug.rotation.y,effort),effort)
  crawl.resumeCrawl(.12)
  assert.equal(crawl.advance(0),.12)
  assert(crawl.advance(.05)<.13)
  meal.dispose()
}

// When the mouth cannot reach a patch from any angle, release the patrol and allow re-placement.
{
  const slug=new Group()
  slug.scale.setScalar(.45)
  const home=new Vector3(-1.5,0,0)
  slug.position.copy(home)
  const meal=createSpongeMeal(slug,new Vector3(),()=>0,[slug])
  let retreated=false
  for (let tick=0;tick<24000 && !meal.waiting;tick++) {
    meal.advance(.05,home,0)
    meal.graze(.05,out=>out.copy(slug.position),()=>false)
    if (meal.stage==='retrying') retreated=true
  }
  assert(retreated && meal.waiting)
  assert.equal(meal.stage,'unreachable')
  for (let i=0;i<100;i++) meal.advance(.1,home,0)
  assert(meal.waiting,'An unreachable bite must not restart after the two-second retry delay')
  assert(slug.position.distanceTo(home)<.01)
  assert(meal.food.children.every(lobe=>lobe.visible))
  meal.dispose()
}
const feeder=new Group(), passer=new Group()
feeder.scale.setScalar(.45)
passer.scale.setScalar(.45)
assert(!canPassFeeder(new Vector3(1.62,0,0),new Vector3(1.57,0,0),passer,feeder))
assert(canPassFeeder(new Vector3(1.57,0,0),new Vector3(1.62,0,0),passer,feeder))
const start=new Vector3(-2.8,0,0), end=new Vector3(2.8,0,0)
const route=findFeedingRoute(start,[{point:end,heading:0,cost:0}],feeder,[passer])
assert(route && route.points.length>1,'The clear way around a stationary resident should be used')
let last=start
for (const p of route.points) {
  assert(clearFeedingPath(last,p,feeder,[passer]))
  last=p
}

// Offering prey leaves the buoyant body on the same patch of surface.
{
  const fed=new Group(), drifting=new Group()
  const a=createSurfaceDrift(fed,0), b=createSurfaceDrift(drifting,0)
  a.advance(5,false)
  b.advance(5,false)
  assert(Math.abs(fed.position.y-waterLevel)<.03)
  a.advance(.05,false,true)
  b.advance(.05,false)
  assert(fed.position.distanceTo(drifting.position)<.001,'Offering prey jolted the drifter upwards')
}

for (let i=0;i<24;i++) {
  const model=createSeaSlug(i,'dragon'), animal=model.slug, reduced=i%2===0
  const drift=createSurfaceDrift(animal,i/24,i*3)
  drift.advance(0,reduced)
  drift.settle(model.footPosition)
  const neighbours=Array.from({length:11},(_,n)=>{
    const slug=new Group(), other=createSurfaceDrift(slug,(i/24+(n+1)/12)%1,i*3)
    other.advance(0,reduced)
    return {slug,other}
  })
  const meal=createSurfaceMeal(animal,drift.progress,[animal,...neighbours.map(n=>n.slug)])
  assert(meal,'A full orbit still has space to the side of the drifter')
  assert(meal.food.position.distanceTo(animal.position)>.89)
  function clearOfSwimmers() {
    for (const {slug} of neighbours) {
      assert(Math.hypot(meal.food.position.x-slug.position.x,meal.food.position.z-slug.position.z)>.89,
        'Jelly overlaps an adjacent drifter')
    }
  }
  clearOfSwimmers()
  tank.add(meal.food)
  const heldAt=new Vector3()
  let held=false, folded=false
  for (let tick=0;tick<500 && meal.stage!=='finished';tick++) {
    const previous=meal.food.position.clone()
    for (const n of neighbours) n.other.advance(.05,reduced)
    const approaching=meal.stage==='approaching'
    const gait=drift.advance(.05,reduced,true,approaching ? meal.food.position : undefined)
    const grip=meal.advance(.05,drift.progress,reduced)
    model.poseBody(drift.phase,reduced ? .08 : .08+.92*gait,drift.crossflow,grip)
    drift.settle(model.footPosition)
    meal.holdAtMouth(model.mouthPosition)
    assert(meal.food.position.distanceTo(previous)<.05,'The jelly jumped between frames')
    clearOfSwimmers()
    if (approaching && meal.stage==='eating') {
      const reach=animal.localToWorld(new Vector3(.98,.12,-.08))
      assert(reach.distanceTo(meal.food.position)<.25)
      heldAt.copy(meal.food.position)
      held=true
    }
    if (grip>.8) {
      folded=true
      assert(meal.food.position.distanceTo(animal.position)<.65,'Prey lost contact during drift')
      const lips=model.mouthPosition(new Vector3())
      assert(lips.y<animal.position.y-.10,'The forebody must dip below the floating tail')
      if (meal.food.scale.x<1) {
        const bell=meal.food.children[0].localToWorld(new Vector3(0,.145,0))
        assert(bell.distanceTo(lips)<1e-6,'Jelly slipped away from the moving mouth')
      }
    }
  }
  assert.equal(meal.stage,'finished','Drifter failed to eat at slot '+i)
  assert(held && folded && heldAt.distanceTo(meal.food.position)>.2)
  meal.dispose()
  model.dispose()
}
console.log('Posed lips reach every bite on sloping rock, crawlers yield and detour, and jelly clears all twelve drifters.')
