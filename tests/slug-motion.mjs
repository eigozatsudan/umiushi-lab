import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createAquarium} from '../src/aquarium.ts'
import {createCrawl} from '../src/crawl.ts'
import {createSeaSlug} from '../src/seaSlug.ts'

const aquarium=createAquarium()
const ground=aquarium.heightAt
const model=createSeaSlug(0,'blue')
const {slug}=model
const [body,left,right,gill]=slug.children
const crawl=createCrawl(slug,aquarium,.988,60,false,.45)
crawl.advance(0)
const foot=new Vector3()
const frame=phase=>{
  model.poseBody(phase,.08,0,0,0,crawl.reflex)
  model.settleOnGround(ground)
  return model.footPosition(new Vector3())
}

// Resting individuals probe independently while the same foot stays planted.
foot.copy(frame(0))
const hornAngles=[], opening=[]
for (let i=0;i<=80;i++) {
  assert(frame(i*Math.PI/40).distanceTo(foot)<1e-7)
  hornAngles.push(left.rotation.z-right.rotation.z)
  opening.push(gill.children[0].rotation.z)
}
const span=values=>Math.max(...values)-Math.min(...values)
assert(span(hornAngles)>.2)
assert(span(opening)>.3)
const rest=left.quaternion.clone()
frame(0)
assert(left.quaternion.angleTo(rest)<1e-6,'Phase wrap must be continuous')

// The free rim ripples even with the sole and mouth planted. Compare two
// sections and both sides so a rigid lift of the whole body cannot pass.
for (const kind of ['blue','anna','verconis','dancer']) {
  const animal=createSeaSlug(2,kind)
  const [mantle,horn]=animal.slug.children
  const club=horn.children[0]
  const positions=club.geometry.attributes.position
  let tip=0
  for (let i=1;i<positions.count;i++) if (positions.getY(i)>positions.getY(tip)) tip=i
  const rings=kind==='dancer' ? 84 : 40, slices=kind==='dancer' ? 56 : 40
  const height=(row,col)=>mantle.getVertexPosition(row*(slices+1)+col,new Vector3()).y
  const flat=()=>0
  const samples=[], tipPosition=new Vector3()
  const base=club.getVertexPosition(0,new Vector3())
  for (let i=0;i<=48;i++) {
    animal.poseBody(i*Math.PI/24,.08)
    animal.settleOnGround(flat)
    const edge=height(rings/2,slices/4)
    samples.push([edge,edge-height(rings/2,3*slices/4),edge-height(rings/4,slices/4),
      height(rings/2,slices/2),height(rings,0),club.getVertexPosition(tip,tipPosition).z])
    assert(club.getVertexPosition(0,new Vector3()).distanceTo(base)<1e-6)
  }
  const variation=samples[0].map((_,i)=>span(samples.map(row=>row[i])))
  assert(variation.slice(0,3).every(delta=>delta>.025),kind+' needs a travelling wave at rest')
  if (kind==='dancer') assert(variation[0]<.065,'The resting mantle should only ripple gently')
  assert(variation[3]<1e-6 && variation[4]<1e-6,kind+' lifted its foot or mouth')
  assert(variation[5]>.07,kind+' club tip is rigid')
  assert(samples[0].every((start,i)=>Math.abs(start-samples.at(-1)[i])<1e-6))
  animal.poseBody(0,.08,0,0,0,1)
  const folded=club.getVertexPosition(tip,new Vector3())
  assert(folded.x<positions.getX(tip)-.1,kind+' did not curl the club back')
  assert(club.getVertexPosition(0,new Vector3()).distanceTo(base)<1e-6)
  // Check the rounded front at the largest steering and gait amplitudes.
  const point=new Vector3()
  for (const turn of [-1,1]) for (let step=0;step<24;step++) {
    animal.poseBody(step*Math.PI/12,1,0,0,turn)
    for (let i=(rings-3)*(slices+1);i<mantle.geometry.attributes.position.count;i++) {
      mantle.getVertexPosition(i,point)
      assert(Math.hypot(point.x,point.z)<=animal.slug.userData.crawlRadius,kind+' nose exceeded route clearance')
    }
  }
  animal.dispose()
}

// Inspect the plume in its own frame so a rigid rotation cannot pass as flex.
{
  const plume=gill.children[0]
  const root=new Vector3(),tip=new Vector3()
  const positions=plume.geometry.attributes.position
  let end=0
  for (let i=1;i<positions.count;i++) if (positions.getY(i)>positions.getY(end)) end=i
  plume.getVertexPosition(0,root)
  plume.getVertexPosition(end,tip)
  frame(.8)
  assert(plume.getVertexPosition(0,new Vector3()).distanceTo(root)<1e-6)
  assert(plume.getVertexPosition(end,new Vector3()).distanceTo(tip)>.05)
  frame(2*Math.PI)
  assert(plume.getVertexPosition(end,new Vector3()).distanceTo(tip)<1e-6)
}

// The sole stretches beneath the back. The head and tail can bend at
// different times without detaching the mounted details from the skin.
{
  const animal=createSeaSlug(), mantle=animal.slug.children[0]
  const at=i=>mantle.getVertexPosition(i,new Vector3())
  animal.poseBody(Math.PI/2,1)
  const top=at(20*41),sole=at(20*41+20)
  animal.poseBody(-Math.PI/2,1)
  assert(sole.x-at(20*41+20).x>2*(top.x-at(20*41).x))
  // The head can sweep widely while the middle of the sole glides straight.
  const centre=[], nose=[]
  for (let step=0;step<32;step++) {
    animal.poseBody(0,1,0,0,0,0,{footPhase:step*Math.PI/16})
    centre.push(at(20*41+20).z)
    nose.push(at(40*41).z)
  }
  assert(span(centre)<.035 && span(nose)>.28)
  animal.poseBody(.4,.08,0,0,1,0,{tailTurn:0})
  const head=at(40*41),tail=at(0)
  animal.poseBody(.4,.08,0,0,1,0,{tailTurn:1})
  assert(head.equals(at(40*41)))
  assert(tail.z-at(0).z>.16)
}

// An accepted tap first draws the crown in, then releases it more slowly.
assert(crawl.wake())
assert.equal(crawl.reflex,0)
let peak=0,peakAt=0
for (let i=0;i<180;i++) {
  const prior=crawl.reflex
  const activity=crawl.advance(1/60)
  model.poseBody(i/60,.08+.92*activity,0,0,crawl.bend*activity,crawl.reflex)
  model.settleOnGround(ground)
  assert(Math.abs(crawl.reflex-prior)<.09)
  if (crawl.reflex>peak) { peak=crawl.reflex; peakAt=i }
  if (i===21) {
    assert(left.scale.y<.6 && right.scale.y<.6 && gill.scale.y<.7)
    assert(!crawl.wake())
    assert.equal(crawl.reflex,1)
  }
}
assert(peak===1 && peakAt<24)
assert.equal(crawl.reflex,0)
assert.equal(left.scale.y,1)

const held=createCrawl(createSeaSlug().slug,aquarium,.25,60,false,.45)
held.wake()
held.advance(.35)
const slot=held.progress
assert.equal(held.reflex,1)
held.advance(3,undefined,undefined,1,undefined,true)
assert.equal(held.progress,slot)
assert.equal(held.reflex,0)

// A blocked stretch raises the head, not the entire foot. The leading edge
// returns to its solved height and the patrol slot stays reserved throughout.
{
  const animal=createSeaSlug()
  const patrol=createCrawl(animal.slug,aquarium,.25,60,false,.45)
  const flat=()=>0
  patrol.advance(0)
  const sample=()=>{
    animal.poseBody(.7,.08,0,0,0,0,{probe:patrol.probe})
    animal.settleOnGround(flat)
    return [animal.footPosition(new Vector3()).y,animal.mouthPosition(new Vector3()).y]
  }
  const [base,rest]=sample()
  assert(patrol.wake(.26,9))
  let previous=rest,peak=rest
  for (let frame=0;frame<240;frame++) {
    patrol.advance(1/30,.26,()=>false,9)
    const [foot,nose]=sample()
    assert.equal(patrol.progress,.25)
    assert(Math.abs(foot-base)<1e-6)
    assert(Math.abs(nose-previous)<.008)
    previous=nose
    peak=Math.max(peak,nose)
  }
  assert(peak-rest>.14)
  assert.equal(previous,rest)
}

// Check the short oral lobes as the head sweeps around rock edges.
for (const kind of ['blue','dancer','anna','verconis']) {
  const animal=createSeaSlug(0,kind)
  const patrol=createCrawl(animal.slug,aquarium,0,60,false,.45)
  const lobes=animal.slug.children.filter(joint=>joint.isGroup).slice(-2)
  const vertex=new Vector3()
  let tucked=false
  for (let i=0;i<160;i++) {
    patrol.setProgress(i/160)
    patrol.advance(0)
    animal.poseBody(i*.18,1,0,0,patrol.bend,0,{probe:Math.max(0,Math.sin(i))})
    animal.settleOnGround(ground)
    animal.slug.updateMatrixWorld()
    for (const joint of lobes) {
      const mesh=joint.children[0]
      if (joint.scale.y<1) tucked=true
      for (let j=0;j<mesh.geometry.attributes.position.count;j++) {
        mesh.getVertexPosition(j,vertex).applyMatrix4(mesh.matrixWorld)
        assert(vertex.y>=ground(vertex.x,vertex.z)-1e-6,kind+' oral lobe entered the rock')
        const {position,scale,userData}=animal.slug
        assert(Math.hypot(vertex.x-position.x,vertex.z-position.z)<=userData.crawlRadius*scale.x+1e-6,
          kind+' oral lobe extended past its route clearance')
      }
    }
  }
  assert(tucked,kind+' never tucked a lobe')
}

// Isolate the extra swimming wave at the same phase and body effort.
{
  const animal=createSeaSlug(3,'dancer')
  const mantle=animal.slug.children[0]
  const span=stroke=>{
    const heights=[]
    for (let i=0;i<24;i++) {
      animal.poseBody(i*Math.PI/12,1,0,0,0,0,{stroke})
      heights.push(mantle.getVertexPosition(42*57+14,new Vector3()).y)
    }
    return Math.max(...heights)-Math.min(...heights)
  }
  const crawling=span(0)
  assert(crawling>.04 && crawling<.12,'Keep a small flutter while crawling')
  assert(span(1)>3*crawling)
}

{
  const animal=createSeaSlug(5,'dragon')
  const fans=animal.slug.children.slice(5,7).map(joint=>joint.children[0])
  function curls(flow,grasp=0) {
    animal.poseBody(.2,.25,flow,grasp)
    return fans.map(fan=>fan.morphTargetInfluences[0])
  }
  const [left,right]=curls(1), reversed=curls(-1)
  assert(left<reversed[0] && right>reversed[1])
  assert.deepEqual(curls(1,1),curls(-1,1))
  const body=animal.slug.children[0]
  const tail=body.getVertexPosition(0,new Vector3())
  const nose=body.getVertexPosition(40*41,new Vector3())
  curls(1,1)
  assert(body.getVertexPosition(0,new Vector3()).z-tail.z>.6)
  assert(nose.equals(body.getVertexPosition(40*41,new Vector3())))
}

// Test both signs of the path curvature and inspect the rendered mantle on
// the same ledges with the head turning and the tail tucked into the curve.
let min=0,max=0
const point=new Vector3(), nose=new Vector3()
for (let i=0;i<120;i++) {
  crawl.setProgress(i/120)
  crawl.advance(0)
  min=Math.min(min,crawl.bend)
  max=Math.max(max,crawl.bend)
  model.poseBody(i*.3,1)
  model.mouthPosition(nose)
  slug.worldToLocal(nose)
  model.poseBody(i*.3,1,0,0,crawl.bend,0,{tailTurn:Math.sin(i*.21)})
  model.mouthPosition(point)
  slug.worldToLocal(point)
  assert(Math.abs(point.z-nose.z+.22*crawl.bend)<1e-6)
  model.settleOnGround(ground)
  // The horn is mounted at u=.85 and v=.105, just inside the moving skin.
  const surface=body.getVertexPosition(34*41+4,point).lerp(body.getVertexPosition(34*41+5,nose),.2)
  surface.y-=.035
  assert(surface.distanceTo(right.position)<1e-6)
  slug.updateMatrixWorld()
  for (let j=i%9;j<body.geometry.attributes.position.count;j+=9) {
    body.getVertexPosition(j,point).applyMatrix4(body.matrixWorld)
    assert(point.y>=ground(point.x,point.z),'Turning head entered the rock')
  }
}
assert(min<-.25 && max>.25)

// A wake can move a projecting appendage even before the foot starts moving.
for (const [kind,slot] of [['leaf',.8875],['exoptata',.758125]]) {
  const animal=createSeaSlug(0,kind)
  createCrawl(animal.slug,aquarium,slot,60,false,.45).advance(0)
  for (const reflex of [0,.5,1,.25,0]) {
    animal.poseBody(.8,.08,0,0,0,reflex)
    animal.settleOnGround(ground)
    animal.slug.updateMatrixWorld()
    for (const joint of animal.slug.children.slice(1)) {
      const mesh=joint.children[0]
      for (let i=0;i<mesh.geometry.attributes.position.count;i++) {
        mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld)
        assert(point.y>=ground(point.x,point.z),kind+' touched the rock during a wake')
      }
    }
  }
}

// New markings persist across reloads and no longer repeat every three IDs.
const pigment=id=>createSeaSlug(id,'blue').slug.children[0].material.map.image.data
assert.deepEqual(pigment(0),body.material.map.image.data)
assert(!pigment(3).every((channel,i)=>channel===body.material.map.image.data[i]))
const relief=id=>createSeaSlug(id,'blue').slug.children[0].material.bumpMap.image.data
assert.deepEqual(relief(0),body.material.bumpMap.image.data)
assert.notDeepEqual(relief(3),body.material.bumpMap.image.data)
console.log('Resting detail, wake response, turning, attachment and individual markings verified')
