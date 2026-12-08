import assert from 'node:assert/strict'
import {Ray, Vector3} from 'three'
import {createAquarium} from '../src/aquarium.ts'
import {createCrawl} from '../src/crawl.ts'
import {createGroundHeight} from '../src/ground.ts'
import {createSeaSlug} from '../src/seaSlug.ts'

const aquarium = createAquarium()
const {slug, poseBody, settleOnGround} = createSeaSlug()
const {advance, wake} = createCrawl(slug, aquarium)
const heightAt = createGroundHeight(aquarium.surfaces)
const body = slug.children[0]
const ray = new Ray(new Vector3(),new Vector3(0,-1,0))
const vertex = new Vector3()
const visited = new Set()
// Index the original world-space triangles so each vertical ray tests only
// its local faces. Heights still come from exact triangle intersections.
const cells=new Map()
const cell=value=>Math.floor(value/.2)
for (const mesh of aquarium.surfaces) {
  const {index,attributes}=mesh.geometry
  const positions=Array.from({length:attributes.position.count},(_,i)=>
    new Vector3().fromBufferAttribute(attributes.position,i).applyMatrix4(mesh.matrixWorld))
  for (let i=0;i<(index?.count ?? positions.length);i+=3) {
    const [a,b,c]=[i,i+1,i+2].map(j=>positions[index ? index.getX(j) : j])
    const face={a,b,c,mesh}
    for (let x=cell(Math.min(a.x,b.x,c.x));x<=cell(Math.max(a.x,b.x,c.x));x++) {
      for (let z=cell(Math.min(a.z,b.z,c.z));z<=cell(Math.max(a.z,b.z,c.z));z++) {
        const key=x+','+z
        if (!cells.has(key)) cells.set(key,[])
        cells.get(key).push(face)
      }
    }
  }
}
const hit=new Vector3()
function originalHeight(x,z) {
  ray.origin.set(x,4,z)
  let height=-Infinity, support
  for (const {a,b,c,mesh} of cells.get(cell(x)+','+cell(z)) ?? []) {
    if (ray.intersectTriangle(a,b,c,true,hit) && hit.y>height) {
      height=hit.y
      support=mesh
    }
  }
  assert(support,'Missing tank surface')
  visited.add(support)
  return height
}

assert.equal(advance(.25),0)
wake()
assert(advance(.25)>0)
let phase=0
let paused=false
let resumed=false
const prior=new Vector3()
for (let t=0; t<=1200; t++) {
  prior.copy(slug.position)
  const activity=advance(t===0 ? 0 : 1)
  if (t>0 && activity===0 && prior.x===slug.position.x && prior.z===slug.position.z) paused=true
  if (paused && activity>.5 && prior.x!==slug.position.x) resumed=true
  phase+=(t===0 ? 0 : 1)*(.28+.52*activity)
  poseBody(phase,.08+.92*activity)
  settleOnGround(heightAt)
  slug.updateMatrixWorld()
  // Probe the rendered (morphed) mesh against the original tank triangles.
  for(let i=t%13; i<body.geometry.attributes.position.count; i+=13) {
    body.getVertexPosition(i,vertex).applyMatrix4(body.matrixWorld)
    const surfaceY=originalHeight(vertex.x,vertex.z)
    assert(vertex.y>=surfaceY, `Body below terrain at t=${t}, vertex=${i}`)
  }
}
for(const surface of [aquarium.centerRock,aquarium.rightRock,aquarium.leftRock,aquarium.surfaces[0]]) {
  assert(visited.has(surface))
}
assert(paused && resumed)
console.log('Ground contact, rest and restart passed over 1200 simulated seconds.')

// Check the poses from the rock-edge regressions at the scale used in the tank.
for (const [species,progress,pose,strength] of [
  ['blue',.565,0,.08], ['blue',.6125,245,1], ['exoptata',.9,144,1],
  ['leaf',.8875,4*2*Math.PI/9,.08], ['leaf',.5175,405.72,1], ['exoptata',.758125,594.37,1],
]) {
  const model=createSeaSlug(0,species)
  const mantle=model.slug.children[0]
  createCrawl(model.slug,aquarium,progress,20,false,.45).advance(0)
  model.poseBody(pose,strength)
  model.settleOnGround(heightAt)
  model.slug.updateMatrixWorld()
  let closest=Infinity
  const meshes=[mantle]
  if (species==='exoptata' || species==='leaf') {
    for (const joint of model.slug.children.slice(1)) meshes.push(...joint.children)
  }
  for (const mesh of meshes) {
    for (let i=0; i<mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i,vertex)
      if (mesh===mantle) assert(mesh.geometry.boundingSphere.containsPoint(vertex),'Picking sphere misses the posed mantle')
      vertex.applyMatrix4(mesh.matrixWorld)
      const gap=vertex.y-originalHeight(vertex.x,vertex.z)
      assert(gap>=0,'An appendage or the mantle intersects the rock')
      if (mesh===mantle) closest=Math.min(closest,gap)
    }
  }
  assert(closest<.025,'The resting foot has no contact near the ledge')
}
console.log('Rock-edge contact, appendage clearance and picking bounds verified.')

// Beside the back rock the nearest fan must not lift the trunk off the sand.
const exoptata=createSeaSlug(7,'exoptata')
createCrawl(exoptata.slug,aquarium,.53823,30,false,.45).advance(0)
exoptata.poseBody(2,.08)
exoptata.settleOnGround(heightAt)
exoptata.slug.updateMatrixWorld()
const trunk=exoptata.slug.children[0], footGaps=new Map()
for (let i=0;i<trunk.geometry.attributes.uv.count;i++) {
  const section=trunk.geometry.attributes.uv.getX(i)
  trunk.getVertexPosition(i,vertex).applyMatrix4(trunk.matrixWorld)
  const gap=vertex.y-heightAt(vertex.x,vertex.z)
  footGaps.set(section,Math.min(footGaps.get(section) ?? Infinity,gap))
}
assert(Math.max(...footGaps.values())<.025,'Cerata force the trunk into an arch')

const resting=createSeaSlug()
const still=createCrawl(resting.slug,aquarium,.562,30,false,.45)
const planted=resting.slug.children[0].geometry.attributes.position
let samples=0
const countGround=(x,z)=>{samples++; return heightAt(x,z)}
const version=planted.version
let lowest=Infinity, highest=-Infinity
for (let tick=0;tick<=720;tick++) {
  assert.equal(still.advance(tick ? 1/30 : 0),0)
  resting.poseBody(.28*tick/30,.08)
  samples=0
  resting.settleOnGround(countGround)
  if (tick) assert.equal(samples,0)
  assert.equal(planted.version,version+1)
  lowest=Math.min(lowest,resting.slug.position.y)
  highest=Math.max(highest,resting.slug.position.y)
}
assert(highest-lowest<.005,'Idle breathing moved the planted foot across the cliff edge')
still.wake()
const effort=still.advance(.2)
resting.poseBody(1,.08+.92*effort)
resting.settleOnGround(countGround)
assert(samples>0 && planted.version>version+1,'Crawling must refit the planted foot')

// A single point of contact still allows the whole middle of the foot to arch above a ledge.
const anna=createSeaSlug(6,'anna')
const mantle=anna.slug.children[0]
const foot=[]
const uv=mantle.geometry.getAttribute('uv')
for (let i=0; i<uv.count; i++) {
  if (uv.getX(i)>=.25 && uv.getX(i)<=.75 && uv.getY(i)===.5) foot.push(i)
}
assert(foot.length>10)
for (let step=0; step<240; step++) {
  createCrawl(anna.slug,aquarium,step/240,20,false,.45).advance(0)
  anna.poseBody(0,.08)
  anna.settleOnGround(heightAt)
  anna.slug.updateMatrixWorld()
  const gaps=foot.map(i=>{
    mantle.getVertexPosition(i,vertex).applyMatrix4(mantle.matrixWorld)
    return vertex.y-originalHeight(vertex.x,vertex.z)
  })
  gaps.sort((a,b)=>a-b)
  assert(gaps[0]>=0,'The middle of the foot penetrates the terrain')
  assert(gaps[Math.floor(gaps.length/2)]<.12,'Half the central foot floats above the terrain at '+step+'/240')
}

// When the right flank reaches this ledge, the left rim still lies over flat sand.
createCrawl(slug,aquarium,251/480,20,false,.45).advance(0)
poseBody(0,.08)
settleOnGround(heightAt)
slug.updateMatrixWorld()
const rim=[]
const bodyUV=body.geometry.getAttribute('uv')
for (let i=0; i<bodyUV.count; i++) {
  if (bodyUV.getY(i)!==.25 || bodyUV.getX(i)<.58 || bodyUV.getX(i)>.76) continue
  rim.push(body.getVertexPosition(i,new Vector3()).applyMatrix4(body.matrixWorld))
}
assert(rim.length>=4)
for (let i=1; i<rim.length-1; i++) {
  const [a,b,c]=rim.slice(i-1,i+2)
  const changeInRise=(c.y-b.y)-(b.y-a.y)
  assert(Math.abs(changeInRise)<Math.hypot(b.x-a.x,b.z-a.z),'Rock contact kinks the opposite mantle rim')
}
