import assert from 'node:assert/strict'
import {Box3,Group,Raycaster,Vector3} from 'three'
import {createAquarium} from '../src/aquarium.ts'
import {createCrawl} from '../src/crawl.ts'
import {pickVisible} from '../src/sightLines.ts'
import {halfDepth,halfWidth,waterLevel} from '../src/tankDimensions.ts'

const {surfaces,heightAt,centerRock,leftRock,rightRock,feedingObstacles}=createAquarium()
const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0))
const tables=[[-1.63,-.23],[1.77,-.24],[-3.71,1.36],[3.03,2.33],[-4.50,-2.57],[-4.42,-1.91],[4.69,-2.38]]
const colonies=heightAt.contactAt(...tables[0]).mesh
// Compare the indexed terrain hits with Three's full triangle scan, including
// steep and grazing rays and the short occlusion rays used for touch picking.
const probe=new Raycaster()
for (const eye of [[0,12,0],[2,5,10],[-4,1.5,1],[4,-2,.5]]) {
  probe.ray.origin.set(...eye)
  for (const [x,z] of [...tables,[.1,1.8],[-2,1],[0,0],[7,7]]) {
    probe.ray.direction.set(x,.25,z).sub(probe.ray.origin).normalize()
    probe.near=0
    probe.far=Infinity
    const expected=probe.intersectObjects(surfaces)[0]
    const actual=pickVisible(probe,surfaces)
    assert(actual?.object===expected?.object,'Wrong surface at '+[x,z]+' from '+eye)
    if (!expected) continue
    assert(actual.point.distanceTo(expected.point)<1e-7)
    probe.far=expected.distance-.001
    assert.equal(pickVisible(probe,surfaces),undefined)
    probe.near=expected.distance+.001
    probe.far=Infinity
    assert(pickVisible(probe,surfaces)?.object===probe.intersectObjects(surfaces)[0]?.object)
  }
}
for (const [x,z] of tables) {
  ray.ray.origin.set(x,waterLevel,z)
  const hits=ray.intersectObjects(surfaces)
  assert.equal(hits[0].object,colonies,'Expected to see the coral above the ledge')
  assert(feedingObstacles.reefs.some(planes=>planes.every(plane=>plane.distanceToPoint(hits[0].point)<=0)),
    'A coral table is missing from the feeding route obstacles')
  const rock=hits.find(hit=>hit.object!==colonies)
  assert(rock && rock.point.y>.1 && hits[0].point.y>rock.point.y+.07)
  assert(Math.abs(heightAt.surfaceAt(x,z)-hits[0].point.y)<1e-6,'Picking and terrain disagree')
}

// Keep the textured branches inside the panes and away from crawling feet.
const bounds=new Box3().setFromObject(colonies,true)
assert(bounds.min.y>0 && bounds.max.y<waterLevel)
assert(bounds.min.x>-halfWidth && bounds.max.x<halfWidth)
assert(bounds.min.z>-halfDepth && bounds.max.z<halfDepth)
const path=createCrawl(new Group(),{centerRock,leftRock,rightRock},0,60,false,.45)
const point=new Vector3()
for (let i=0;i<360;i++) {
  path.pointAt(i/360,point)
  for (const dx of [-.22,0,.22]) for (const dz of [-.22,0,.22]) {
    assert.notEqual(heightAt.contactAt(point.x+dx,point.z+dz).mesh,colonies,
      'A colony crosses the crawl route at '+i+'/360')
  }
}
