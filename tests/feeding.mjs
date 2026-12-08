import assert from 'node:assert/strict'
import {Group, Vector3} from 'three'
import {createSpongeMeal,createSurfaceMeal} from '../src/feeding.ts'
import {createAquarium} from '../src/aquarium.ts'
import {createSeaSlug} from '../src/seaSlug.ts'
import {createGroundHeight} from '../src/ground.ts'
import {createCrawl} from '../src/crawl.ts'
import {canPassFeeder,findFeedingRoute,clearFeedingPath} from '../src/feedingRoute.ts'
import {createSurfaceDrift} from '../src/surfaceDrift.ts'

const aquarium=createAquarium(), ground=createGroundHeight(aquarium.surfaces)
const tank=new Group()
function feedOnRock(start,point,occupied,{editRoster=false,growAtBend=false}={}) {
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
  const meal=createSpongeMeal(slug,point,ground,residents,aquarium.seaweed.canopies)
  tank.add(meal.food)
  let bites=0, contacts=0
  let addedWhileEating=false, resizedOnReturn=false
  for (let tick=0;tick<2400 && meal.stage!=='finished';tick++) {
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
      if (!meal.canPass(previous,neighbours[0].position,neighbours[0])) {
        patrol.setProgress(oldSlot)
        patrol.advance(0)
      }
    }
    const before=slug.position.clone()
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
    meal.advance(.05,home,homeHeading)
    assert(Math.hypot(slug.position.x-before.x,slug.position.z-before.z)<.035,'Ground feeder teleported')
    for (const canopy of aquarium.seaweed.canopies) {
      assert(canopy.some(plane=>plane.distanceToPoint(slug.position)>slug.userData.crawlRadius*slug.scale.x),
        'The feeder crossed a swaying canopy')
    }
    for (const other of neighbours) {
      assert(Math.hypot(other.position.x-slug.position.x,other.position.z-slug.position.z)>1.30,
        'Feeder crossed an occupied patrol position')
    }
    model.poseBody(tick*.035,.08)
    model.settleOnGround(ground)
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
  meal.dispose()
  assert.equal(tank.children.length,0)
}
feedOnRock(.5,new Vector3(3.6,0,-1.2),[],{editRoster:true})
feedOnRock(.36,aquarium.centerRock.position,[],{growAtBend:true})
feedOnRock(5/6,aquarium.centerRock.position,Array.from({length:7},(_,i)=>(5/6+(i+1)/8)%1))

// When the mouth cannot reach a patch from any angle, release the patrol and allow re-placement.
{
  const slug=new Group()
  slug.scale.setScalar(.45)
  const home=new Vector3(-1.5,0,0)
  slug.position.copy(home)
  const meal=createSpongeMeal(slug,new Vector3(),()=>0,[slug])
  let retreated=false
  for (let tick=0;tick<4000 && !meal.waiting;tick++) {
    meal.advance(.05,home,0)
    meal.graze(.05,out=>out.copy(slug.position),()=>false)
    if (meal.stage==='retrying') retreated=true
  }
  assert(retreated && meal.waiting)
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

for (let i=0;i<24;i++) {
  const animal=new Group(), reduced=i%2===0
  const drift=createSurfaceDrift(animal,i/24,i*3)
  drift.advance(0,reduced)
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
    for (const n of neighbours) n.other.advance(.05,reduced)
    const approaching=meal.stage==='approaching'
    drift.advance(.05,reduced,true,approaching ? meal.food.position : undefined)
    const grip=meal.advance(.05,drift.progress,reduced)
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
    }
  }
  assert.equal(meal.stage,'finished','Drifter failed to eat at slot '+i)
  assert(held && folded && heldAt.distanceTo(meal.food.position)>.2)
  meal.dispose()
}
console.log('Posed lips reach every bite on sloping rock, crawlers yield and detour, and jelly clears all twelve drifters.')
