import assert from 'node:assert/strict'
import {Box3,Frustum,Matrix4,PerspectiveCamera,Vector3} from 'three'
import {createSeaSlug} from '../src/seaSlug.ts'
import {createSlugBody} from '../src/slugBody.ts'

const flat=()=>0
function checkBlueMarkings(material) {
  const rgb=material.map.image.data
  const {width,height,data}=material.bumpMap.image
  let spots=0, background=0, spotHeight=0, backgroundHeight=0
  for (let i=0;i<data.length;i++) {
    const r=rgb[4*i],g=rgb[4*i+1],b=rgb[4*i+2]
    assert(!(r<30 && g>170 && b<80),'A clipped red channel turned the yellow pigment green')
    // Only compare the flanks. Exclude the dorsal stripe and the mantle lip.
    const v=(Math.floor(i/width)+.5)/height
    const side=Math.min(v,1-v)
    if (side<.06 || side>.15) continue
    if (r>230 && g>170 && b<135) {
      spots++
      spotHeight+=data[i]
    } else if (b>100 && r<50 && g<130) {
      background++
      backgroundHeight+=data[i]
    }
  }
  assert(spots && background && spotHeight/spots>backgroundHeight/background,
    'Yellow spots must be raised above the surrounding blue skin')
}

function silhouette(kind) {
  const animal=createSeaSlug(0,kind)
  animal.poseBody(0,.08)
  animal.settleOnGround(flat)
  const [mantle]=animal.slug.children
  const size=new Box3().setFromObject(mantle,true).getSize(new Vector3())
  const foot=animal.footPosition(new Vector3())
  assert(foot.y>=0 && foot.y<.01,kind+' sole must stay planted')
  if (kind==='blue') {
    checkBlueMarkings(mantle.material)
    const mouth=animal.mouthPosition(new Vector3())
    assert(Math.abs(mouth.z+.17)<.03 && Math.abs(mouth.x-1.30)<.01,'Relaxed mouth must align with feeding seats')
    assert(mouth.y-foot.y<.03,'The rounded head lifted the mouth out of reach')
  }
  animal.dispose()
  return size.z/size.y
}

// Compare the unscaled bodies without letting the size of the gills or horns
// stand in for a difference in mantle shape.
const blue=silhouette('blue'), anna=silhouette('anna')
assert(silhouette('verconis')<blue && blue<anna && anna<silhouette('dancer'))

// Lowering detail must leave posed attachment and framing points intact.
const camera=new PerspectiveCamera(35,1,.1,80)
for (const kind of ['blue','dancer','dragon','exoptata']) {
  const model=createSeaSlug(3,kind)
  model.poseBody(1.2,.8)
  const samples=model.viewSamples()
  const full=new Map()
  model.slug.traverse(mesh=>{if (mesh.isMesh) full.set(mesh.geometry,mesh.geometry.index)})
  const count=()=>Array.from(full.keys()).reduce((sum,g)=>sum+g.index.count,0)
  const near=count()
  camera.position.z=25
  model.setDetail(camera)
  assert(count()<near*.8,kind+' distant detail should cut triangle count')
  for (const geometry of full.keys()) {
    const {index,attributes}=geometry
    assert.equal(index.count%3,0)
    assert(index.array.every(i=>i<attributes.position.count))
  }
  assert.deepEqual(model.viewSamples(),samples)
  const buffer=model.viewSamples()
  const first=buffer[0]
  first.set(99,99,99)
  buffer.push(first)
  assert.equal(model.viewSamples(buffer),buffer)
  assert.equal(buffer[0],first)
  assert.deepEqual(buffer,samples)
  const body=model.slug.children[0].geometry
  const mobile=new Frustum()
  camera.position.z=32
  model.setDetail(camera,mobile)
  assert.equal(body.index.count,full.get(body).count/4,kind+' distant mantle')
  assert(body.index.array.every(i=>i<body.attributes.position.count))
  assert.deepEqual(model.viewSamples(),samples)
  camera.position.z=23
  model.setDetail(camera,mobile)
  assert.equal(body.index.count,full.get(body).count/4,'A small shift should retain the coarser mesh')
  camera.position.z=3
  model.setDetail(camera,mobile)
  for (const [geometry,index] of full) assert.equal(geometry.index,index)
  camera.position.z=25
  model.setDetail(camera)
  model.setDetail()
  assert.equal(count(),near,'Portraits always use close-up detail')
  const limbs=[]
  model.slug.traverse(mesh=>{
    if (!mesh.isMesh) return
    mesh.castShadow=true
    if (mesh.parent!==model.slug) limbs.push(mesh)
  })
  const frustum=new Frustum()
  function frame(x) {
    camera.position.set(x,0,3)
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    model.setDetail(camera,frustum)
  }
  frame(10)
  assert(model.slug.children[0].castShadow)
  assert(limbs.length && limbs.every(mesh=>!mesh.castShadow))
  frame(0)
  assert(limbs.every(mesh=>mesh.castShadow))
  frame(10)
  model.setDetail()
  assert(limbs.every(mesh=>mesh.castShadow),'Portraits must restore the appendage shadows')
  model.dispose()
}

// Measure the unposed skirt at both ends and the raised back above its shoulders.
{
  const {position,rings,slices}=createSlugBody(3,'dancer')
  const section=u=>Math.round(u*rings)*(slices+1)
  const width=u=>position.getZ(section(u)+slices/4)-position.getZ(section(u)+3*slices/4)
  assert(width(.2)<.6*width(.5) && width(.85)<.78*width(.5),'The skirt should taper at both ends')
  const middle=section(.5)
  const shoulders=.5*(position.getY(middle+slices/8)+position.getY(middle+7*slices/8))
  assert(position.getY(middle)-shoulders>.1,'Keep the rounded back distinct from the free margin')
}

// Work in the fan's local coordinates to distinguish flex from a rigid tilt.
const animal=createSeaSlug(7,'exoptata')
const fans=animal.slug.children.slice(5).map(joint=>joint.children[0])
animal.poseBody(0,.08)
const point=new Vector3()
const tips=fans.map(mesh=>{
  const positions=mesh.geometry.attributes.position
  let tip=0
  for (let i=1;i<positions.count;i++) if (positions.getY(i)>positions.getY(tip)) tip=i
  return {mesh,tip,start:mesh.getVertexPosition(tip,new Vector3()),root:mesh.getVertexPosition(0,new Vector3())}
})
animal.poseBody(0,.08,0,0,0,1)
for (const {mesh,tip,start,root} of tips) {
  assert(mesh.getVertexPosition(0,point).distanceTo(root)<1e-6)
  assert(Math.abs(mesh.getVertexPosition(tip,point).z)<Math.abs(start.z)-.025,'Tips must draw in on wake')
}
animal.poseBody(0,1)
const weights=fans.map(mesh=>mesh.morphTargetInfluences[0])
assert(Math.max(...weights)-Math.min(...weights)>.4,'Rows should bend at different times')
animal.poseBody(2*Math.PI,.08)
for (const {mesh,tip,start} of tips) assert(mesh.getVertexPosition(tip,point).distanceTo(start)<1e-6)
animal.dispose()
