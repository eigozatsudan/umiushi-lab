import assert from 'node:assert/strict'
import {Box3, Group, Matrix4, PerspectiveCamera, Raycaster, Vector3} from 'three'
import {OBB} from 'three/addons/math/OBB.js'
import {createAquarium} from '../src/aquarium.ts'
import {seaweedBeds} from '../src/seaweed.ts'
import {createCrawl} from '../src/crawl.ts'
import {createOverviewFraming, keepCameraAboveGround, startObservationSearch, observationDistance} from '../src/observationView.ts'
import {createSightLines} from '../src/sightLines.ts'
import {createSeaSlug} from '../src/seaSlug.ts'
import {createSnail} from '../src/snail.ts'
import {createSurfaceDrift} from '../src/surfaceDrift.ts'
import {halfWidth,halfDepth,limitX,limitZ,waterLevel} from '../src/tankDimensions.ts'

const aquarium=createAquarium()
aquarium.tank.updateMatrixWorld(true)
const overview=createOverviewFraming(aquarium.tank)
// Zooming out from below the swimmer must preserve the orbit above the tank base.
const waterlineCamera=new PerspectiveCamera(35,1.4,.1,80)
const swimmerTarget=new Vector3(2,2.3,-1)
const bearing=new Vector3(.6,-.36,.8).normalize()
for (const distance of [3.6,12,24]) {
  const original=swimmerTarget.clone().addScaledVector(bearing,distance)
  waterlineCamera.position.copy(original)
  waterlineCamera.lookAt(swimmerTarget)
  keepCameraAboveGround(waterlineCamera,swimmerTarget,()=>0)
  const offset=waterlineCamera.position.clone().sub(swimmerTarget)
  assert(waterlineCamera.position.y>=waterlineCamera.near)
  assert(Math.abs(offset.length()-distance)<1e-9)
  assert(Math.abs(Math.atan2(offset.x,offset.z)-Math.atan2(bearing.x,bearing.z))<1e-9)
  assert(waterlineCamera.getWorldDirection(new Vector3()).dot(offset.normalize())<-.999999)
  if (original.y>=waterlineCamera.near) assert(waterlineCamera.position.equals(original))
}
const heightAt=aquarium.heightAt
// A low overview orbit after panning into the left rock, at minimum zoom.
const overviewCamera=new PerspectiveCamera(35,1.4,.1,80)
overviewCamera.position.set(-2.206,.138,-.525)
const overviewTarget=overviewCamera.position.clone().sub(new Vector3(.98,.063,.18).normalize().multiplyScalar(2.2))
assert(overviewCamera.position.y<heightAt(overviewCamera.position.x,overviewCamera.position.z))
keepCameraAboveGround(overviewCamera,overviewTarget,heightAt)
const overviewEye=overviewCamera.position
assert(overviewEye.y>=heightAt(overviewEye.x,overviewEye.z)+overviewCamera.near)
assert(Math.abs(overviewEye.distanceTo(overviewTarget)-2.2)<1e-9)
// After a downward pan, a horizontal sightline can also be inside a rock.
const lowTarget=new Vector3(0,.15,0)
waterlineCamera.position.copy(lowTarget).addScaledVector(bearing,2.2)
keepCameraAboveGround(waterlineCamera,lowTarget,()=>.8)
assert(waterlineCamera.position.y>=.8+waterlineCamera.near)
assert(Math.abs(waterlineCamera.position.distanceTo(lowTarget)-2.2)<1e-9)
// Looking back across the tank at a dipping swimmer can put the eye inside the right rock.
swimmerTarget.set(-2.37,2.24,.43)
waterlineCamera.position.set(2.63,.17,-1.09)
const originalOffset=waterlineCamera.position.clone().sub(swimmerTarget)
assert(waterlineCamera.position.y<heightAt(waterlineCamera.position.x,waterlineCamera.position.z))
keepCameraAboveGround(waterlineCamera,swimmerTarget,heightAt)
const eyePosition=waterlineCamera.position
assert(eyePosition.y>=heightAt(eyePosition.x,eyePosition.z)+waterlineCamera.near)
const raisedOffset=eyePosition.clone().sub(swimmerTarget)
assert(Math.abs(raisedOffset.length()-originalOffset.length())<1e-9)
assert(Math.abs(Math.atan2(raisedOffset.x,raisedOffset.z)-Math.atan2(originalOffset.x,originalOffset.z))<1e-9)

const {min,max}=new Box3().setFromObject(aquarium.tank)
// The sand and water end just inside the glass, even at the new corners.
for (const mesh of [aquarium.floor,aquarium.waterSurface]) {
  const bounds=new Box3().setFromObject(mesh)
  assert(Math.abs(bounds.min.x+halfWidth)<1e-5 && Math.abs(bounds.max.x-halfWidth)<1e-5)
  assert(Math.abs(bounds.min.z+halfDepth)<1e-5 && Math.abs(bounds.max.z-halfDepth)<1e-5)
}
assert(max.x>halfWidth && max.x<halfWidth+.02 && min.x<-halfWidth)
assert(max.z>halfDepth && max.z<halfDepth+.02 && min.z<-halfDepth)
for (const aspect of [390/844,.8,1.1,390/320,496/330,2.1,3.5]) {
  const camera=new PerspectiveCamera(35,aspect,.1,80)
  camera.position.copy(overview.target).addScaledVector(overview.direction,overview.distance(camera.fov,aspect))
  camera.lookAt(overview.target)
  camera.updateMatrixWorld()
  for (const x of [min.x,max.x]) for (const y of [min.y,max.y]) for (const z of [min.z,max.z]) {
    const corner=new Vector3(x,y,z).project(camera)
    assert(Math.max(Math.abs(corner.x),Math.abs(corner.y))<=.961 && Math.abs(corner.z)<1,
      `Tank overview clips a corner at aspect ${aspect}`)
  }
}
const ray=new Raycaster()
const point=new Vector3()
const obstacles=[...aquarium.surfaces,...aquarium.seaweed.group.children]
const prepareSightLines=createSightLines(obstacles,[])
function observationDirection(target,fit,preferred,samples,blocked=prepareSightLines()) {
  const search=startObservationSearch(target,fit,preferred,samples,blocked)
  while (!search.advance()) { /* simulate successive render frames */ }
  return search.direction
}
// A gap in the leaves exposes just the centre. Pick the clear flank before
// the first full sweep of this many samples could possibly finish.
{
  const target=new Vector3(), preferred=new Vector3(0,1,1).normalize()
  const samples=Array.from({length:300},(_,i)=>new Vector3(i%2 ? 1 : -1,0,0))
  let rays=0
  const search=startObservationSearch(target,2,preferred,samples,(eye,sample)=>{
    rays++
    return eye.z>0 && sample.x!==0
  })
  while (rays<8) assert(!search.advance())
  assert(search.direction.z<0,'The initial view still points through the leaves')
  assert(preferred.z>0,'Searching must not rotate the caller’s direction')
}
const model=createSeaSlug()
createCrawl(model.slug,aquarium,.564,10,false,.45).advance(0)
model.poseBody(0,.08)
model.settleOnGround(heightAt)
const samples=model.viewSamples()
const target=model.slug.position.clone()
target.y+=.14
const preferred=new Vector3(.32,.34,1).normalize()
const direction=observationDirection(target,2.2,preferred,samples)
const eye=target.clone().addScaledVector(direction,2.2)
for (const sample of samples) {
  ray.set(eye,point.subVectors(sample,eye).normalize())
  ray.far=eye.distanceTo(sample)-.005
  assert.equal(ray.intersectObjects(obstacles,false).length,0,'The focused specimen is hidden')
}

// Rock-edge poses and the inverted surface swimmer must fit, including every appendage.
for (const kind of ['verconis','dragon','leaf','dancer']) {
  const specimen=createSeaSlug(0,kind)
  if (kind==='dragon') createSurfaceDrift(specimen.slug,.37).advance(0,false)
  else createCrawl(specimen.slug,aquarium,.6125,10,false,.45).advance(0)
  specimen.poseBody(1,.8)
  if (kind!=='dragon') specimen.settleOnGround(heightAt)
  const {center,corners}=specimen.viewBounds()
  for (const aspect of [1.32,2.08]) {
    const camera=new PerspectiveCamera(35,aspect,.1,80)
    const fit=angle=>observationDistance(corners,angle,camera.fov,aspect)
    const view=observationDirection(center,fit,preferred,specimen.viewSamples())
    camera.position.copy(center).addScaledVector(view,fit(view))
    camera.lookAt(center)
    camera.updateMatrixWorld()
    specimen.slug.traverse(mesh=>{
      if (!mesh.isMesh) return
      for (let i=0; i<mesh.geometry.attributes.position.count; i++) {
        mesh.getVertexPosition(i,point).applyMatrix4(mesh.matrixWorld).project(camera)
        assert(Math.max(Math.abs(point.x),Math.abs(point.y))<=.761 && Math.abs(point.z)<1,
          `${kind} exceeds the observation frame at aspect ${aspect}`)
      }
    })
  }
}

// At eight seconds the surface drifter crosses the view of #001 on the right rock.
createCrawl(model.slug,aquarium,.2875,30,false,.45).advance(0)
model.poseBody(.28*8,.08)
model.settleOnGround(heightAt)
const dragon=createSeaSlug(5,'dragon')
const drift=createSurfaceDrift(dragon.slug,.86)
let phase=5*2*Math.PI/9
for (let i=0; i<=480; i++) {
  const dt=i===0 ? 0 : 1/60
  const activity=drift.advance(dt,false)
  phase+=dt*(.28+.52*activity)
  dragon.poseBody(phase,.08+.92*activity,drift.crossflow)
}
aquarium.seaweed.advance(8)
const prepareResidents=createSightLines(obstacles,[model.slug,dragon.slug])
const posed=model.viewBounds(), sightlines=model.viewSamples()
const fit=angle=>observationDistance(posed.corners,angle,35,1.32)
const sideView=new Vector3(.28,.85,1).normalize().applyAxisAngle(new Vector3(0,1,0),model.slug.rotation.y)
const clear=observationDirection(posed.center,fit,sideView,sightlines,prepareResidents(model.slug))
const viewpoint=posed.center.clone().addScaledVector(clear,fit(clear))
for (const sample of sightlines) {
  ray.set(viewpoint,point.subVectors(sample,viewpoint).normalize())
  ray.far=viewpoint.distanceTo(sample)-.005
  assert.equal(ray.intersectObject(dragon.slug,true).length,0,'Another resident hides the subject')
}

// A fully obstructed search must yield across frames regardless of machine speed.
let rays=0
const obstructed=startObservationSearch(posed.center,fit,sideView,sightlines,()=>{rays++; return true})
assert.equal(obstructed.advance(),false)
assert(rays>0 && rays<=128)
while (!obstructed.advance()) { /* finish the bounded search */ }

// Cover the whole trail, including the projecting feelers and shell.
const snail=createSnail(heightAt)
const snailTrail=new Box3()
for (let i=0;i<=1500;i++) {
  snail.advance(i===0 ? 0 : .1)
  snailTrail.expandByObject(snail.group)
}
assert(snailTrail.min.x>=-limitX && snailTrail.max.x<=limitX &&
  snailTrail.min.z>=-limitZ && snailTrail.max.z<=limitZ,'Snail crosses the glass')

// Check both routes against the full swaying canopy and each other.
const crawler=new Group()
const footprint=new OBB(new Vector3(),new Vector3(.70,4,.60))
const heading=new Matrix4()
const canopies=aquarium.seaweed.group.children.map(plant=>
  plant.geometry.boundingBox.clone().applyMatrix4(plant.matrixWorld))
for (const canopy of canopies) assert(!snailTrail.intersectsBox(canopy),'Snail touches a swaying plant')
for (let i=0;i<720;i++) {
  createCrawl(crawler,aquarium,i/720,30,false,.45).advance(0)
  footprint.center.copy(crawler.position)
  footprint.rotation.setFromMatrix4(heading.makeRotationY(crawler.rotation.y))
  assert(!footprint.intersectsBox3(snailTrail),`Snail trail crosses the crawl route at ${i}/720`)
  for (const canopy of canopies) {
    assert(!footprint.intersectsBox3(canopy),`Swaying leaves cross the crawl route at ${i}/720`)
  }
}

// Broad and narrow blades both stay rooted as the current changes.
ray.ray.direction.set(0,-1,0)
ray.far=Infinity
for (const [index,blades] of aquarium.seaweed.group.children.entries()) {
  const form=seaweedBeds[index][3]
  if (form!=='kelp' && form!=='ribbon') continue
  const uv=blades.geometry.attributes.uv
  for (let i=0;i<uv.count;i++) {
    if (uv.getY(i)!==0) continue
    blades.getVertexPosition(i,point).applyMatrix4(blades.matrixWorld)
    ray.ray.origin.set(point.x,4,point.z)
    const surface=ray.intersectObjects(aquarium.surfaces,false)[0].point.y
    assert(Math.abs(heightAt.surfaceAt(point.x,point.z)-surface)<1e-6,'Indexed root height differs from the visible ground')
    assert(point.y<=surface)
  }
}
for (const plant of aquarium.seaweed.group.children) {
  const canopy=plant.geometry.boundingBox.clone().applyMatrix4(plant.matrixWorld)
  assert(canopy.max.y<waterLevel,'Swaying blades on the reef extend above the water')
  assert(canopy.min.x>=-halfWidth && canopy.max.x<=halfWidth && canopy.min.z>=-halfDepth && canopy.max.z<=halfDepth,
    'Swaying blades extend beyond the glass')
}
for (let i=0;i<24;i++) {
  aquarium.seaweed.advance(.4)
  for (const [index,plant] of aquarium.seaweed.group.children.entries()) {
    const geometry=plant.geometry
    for (let j=0;j<geometry.attributes.position.count;j++) {
      plant.getVertexPosition(j,point)
      assert(geometry.boundingBox.containsPoint(point) && geometry.boundingSphere.containsPoint(point))
      point.add(plant.position)
      assert(aquarium.seaweed.canopies[index].every(plane=>plane.distanceToPoint(point)<1e-6))
    }
  }
}
// Zooming out simplifies each canopy without changing its pose or losing the close-up mesh.
const detailCamera=new PerspectiveCamera(35,1,.1,80)
const plants=aquarium.seaweed.group.children
const originalIndices=plants.map(plant=>plant.geometry.index)
// A running search and a subsequent one must both match the triangles Three.js
// actually draws, even if reduced motion keeps all morph weights unchanged.
const frond=plants[1]
let vertexReads=0
const vertexPosition=frond.getVertexPosition
frond.getVertexPosition=function(...args) {
  vertexReads++
  return vertexPosition.apply(this,args)
}
const prepareFrond=createSightLines([frond],[])
const runningSearch=prepareFrond()
assert(!runningSearch(new Vector3(9,0,0),new Vector3(9,0,1)))
assert.equal(vertexReads,0,'Do not pose every leaf to test a ray outside the clump')
frond.getVertexPosition=vertexPosition
function checkFrond() {
  const bounds=frond.geometry.boundingBox.clone().translate(frond.position)
  const blocked=prepareFrond()
  const hits=[]
  ray.ray.direction.set(0,0,1)
  for (let i=1;i<16;i++) for (let j=1;j<16;j++) {
    const x=bounds.min.x+(bounds.max.x-bounds.min.x)*i/16
    const y=bounds.min.y+(bounds.max.y-bounds.min.y)*j/16
    const from=new Vector3(x,y,bounds.min.z-1), to=new Vector3(x,y,bounds.max.z+1)
    ray.ray.origin.copy(from)
    const visible=ray.intersectObject(frond,false).length>0
    assert.equal(runningSearch(from,to),visible)
    assert.equal(blocked(from,to),visible)
    hits.push(visible)
  }
  return hits
}
const closeHits=checkFrond()
detailCamera.position.set(0,1,20)
aquarium.seaweed.setDetail(detailCamera)
assert.notDeepEqual(checkFrond(),closeHits,'The sightline test must cover a changed leaf silhouette')
for (const [i,plant] of plants.entries()) {
  const {index,attributes}=plant.geometry
  assert(index.count>0 && index.count<originalIndices[i].count)
  assert.equal(index.count%3,0)
  assert(index.array.every(vertex=>vertex<attributes.position.count))
}
for (const [i,plant] of plants.entries()) {
  detailCamera.position.copy(plant.geometry.boundingSphere.center).add(plant.position)
  detailCamera.position.z+=.3
  aquarium.seaweed.setDetail(detailCamera)
  assert.equal(plant.geometry.index,originalIndices[i])
  if (plant===frond) assert.deepEqual(checkFrond(),closeHits)
}
detailCamera.position.copy(frond.geometry.boundingSphere.center).add(frond.position)
detailCamera.position.z-=frond.geometry.boundingSphere.radius+.1
aquarium.seaweed.setDetail(detailCamera)
assert.notEqual(frond.geometry.index,originalIndices[1],'A plant behind the eye only needs its distant shadow mesh')
detailCamera.lookAt(frond.geometry.boundingSphere.center.clone().add(frond.position))
aquarium.seaweed.setDetail(detailCamera)
assert.equal(frond.geometry.index,originalIndices[1],'Turning back must restore the nearby leaves')
console.log('Focus visibility, snail clearance, anchored blades, sway bounds and detail levels verified')
