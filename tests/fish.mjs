import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {schoolWithSeed} from './support/fish.mjs'
import {limitX,limitZ} from '../src/tankDimensions.ts'

const school=schoolWithSeed(57)
const fish=school.group.children
assert.equal(fish.length,3)
assert(fish[0].position.x>fish[1].position.x)
const previous=fish.map(f=>({position:f.position.clone(),rotation:f.quaternion.clone()}))
const point=new Vector3()
const [skin,fins]=fish[0].children
const tail=[], head=[], pectoral=[]
const span=values=>Math.max(...values)-Math.min(...values)
let overtaken=false, coasting=0, widest=0, deepest=0
for (let tick=0;tick<6000;tick++) {
  if (tick%900===120) school.startle()
  school.advance(.05)
  if (tick<80) {
    const pace=i=>fish[i].position.distanceTo(previous[i].position)/.05
    if (pace(0)<.15 && pace(1)>.85) coasting++
    if (fish[1].position.x>fish[0].position.x+.6) overtaken=true
  }
  for (const [i,f] of fish.entries()) {
    const {position,rotation}=previous[i]
    assert(f.position.distanceTo(position)<.12,'Fish jumped forward')
    assert(f.quaternion.angleTo(rotation)<.19,'Fish turned abruptly')
    assert(f.position.x+f.position.z>=-3.85,'Fish swam into the back-left kelp')
    for (let j=0;j<i;j++) {
      assert(f.position.distanceTo(fish[j].position)>.86,'The shoal bunched up in a turn')
    }
    position.copy(f.position)
    rotation.copy(f.quaternion)
  }
  if (tick<100) {
    // Measure the mesh in local space, independent of travel and banking.
    tail.push(fins.getVertexPosition(8,point).z)
    head.push(skin.getVertexPosition(56*33,point).z)
    pectoral.push(fins.morphTargetInfluences[3])
  }
  if (tick%25!==0) continue
  school.group.updateMatrixWorld(true)
  for (const f of fish) for (const mesh of f.children) {
    for (let j=tick%13;j<mesh.geometry.attributes.position.count;j+=13) {
      mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld)
      widest=Math.max(widest,Math.abs(point.x))
      deepest=Math.max(deepest,Math.abs(point.z))
      assert(Math.abs(point.x)<limitX && Math.abs(point.z)<limitZ && point.y>1.45 && point.y<3.15,
        'Fish left the open water')
    }
  }
}
assert(overtaken && coasting>6,'A faster fish should pass the coasting leader')
assert(widest>4.5 && deepest>2,'The shoal should use the wider swimming area')
assert(span(tail)>.18 && span(head)<.01 && span(pectoral)>.75)

const quiet=schoolWithSeed(9), startled=schoolWithSeed(9)
startled.startle()
const gap=()=>quiet.group.children[0].position.distanceTo(startled.group.children[0].position)
startled.advance(0)
assert.equal(gap(),0)
for (let n=0;n<10;n++) {
  quiet.advance(.05)
  startled.advance(.05)
}
assert(gap()>.2,'Tap should cause a brief burst of speed')

// A tap on the smallest fish's fin should reach its neighbors later.
const tapped=schoolWithSeed(23), control=schoolWithSeed(23)
tapped.startle(tapped.group.children[1].children[1])
const travelDifference=i=>tapped.group.children[i].position.distanceTo(control.group.children[i].position)
for (let n=1;n<=10;n++) {
  tapped.advance(.05)
  control.advance(.05)
  if (n===2) {
    assert(travelDifference(1)>.02,'Tapped fish did not respond first')
    assert(travelDifference(0)+travelDifference(2)<.001,'Other fish reacted in unison')
  }
}
assert(travelDifference(0)>.1 && travelDifference(2)>.1,'The rest of the shoal did not follow')
