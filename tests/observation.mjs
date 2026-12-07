import assert from 'node:assert/strict'
import {Raycaster, Vector3} from 'three'
import {createAquarium} from '../src/aquarium.ts'
import {createCrawl} from '../src/crawl.ts'
import {createGroundHeight} from '../src/ground.ts'
import {observationDirection} from '../src/observationView.ts'
import {createSeaSlug} from '../src/seaSlug.ts'

const aquarium=createAquarium()
aquarium.tank.updateMatrixWorld(true)
const ray=new Raycaster()
const point=new Vector3()
const obstacles=[...aquarium.surfaces,...aquarium.seaweed.group.children]
const model=createSeaSlug()
createCrawl(model.slug,aquarium,.564,10,false,.45).advance(0)
model.poseBody(0,.08)
model.settleOnGround(createGroundHeight(aquarium.surfaces))
const samples=model.viewSamples()
const target=model.slug.position.clone()
target.y+=.14
const preferred=new Vector3(.32,.34,1).normalize()
const direction=observationDirection(target,2.2,preferred,samples,obstacles)
const eye=target.clone().addScaledVector(direction,2.2)
for (const sample of samples) {
  ray.set(eye,point.subVectors(sample,eye).normalize())
  ray.far=eye.distanceTo(sample)-.005
  assert.equal(ray.intersectObjects(obstacles,false).length,0,'The focused specimen is hidden')
}

// The entire base of each broad blade on the sloping right rock reaches the rock.
const blades=aquarium.seaweed.group.children[2]
const stride=blades.geometry.attributes.position.count/9
ray.ray.direction.set(0,-1,0)
ray.far=Infinity
for (let stem=0;stem<9;stem++) for (let side=0;side<7;side++) {
  blades.getVertexPosition(stem*stride+side,point).applyMatrix4(blades.matrixWorld)
  ray.ray.origin.set(point.x,4,point.z)
  assert(point.y<=ray.intersectObjects(aquarium.surfaces,false)[0].point.y)
}
for (let i=0;i<24;i++) {
  aquarium.seaweed.advance(.4)
  for (const plant of aquarium.seaweed.group.children) {
    const geometry=plant.geometry
    for (let j=0;j<geometry.attributes.position.count;j++) {
      plant.getVertexPosition(j,point)
      assert(geometry.boundingBox.containsPoint(point) && geometry.boundingSphere.containsPoint(point))
    }
  }
}
console.log('Focus visibility, anchored blades and sway bounds verified')
