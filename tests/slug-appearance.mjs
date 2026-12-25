import assert from 'node:assert/strict'
import {Box3,Vector3} from 'three'
import {createSeaSlug} from '../src/seaSlug.ts'

const flat=()=>0
function silhouette(kind) {
  const animal=createSeaSlug(0,kind)
  animal.poseBody(0,.08)
  animal.settleOnGround(flat)
  const [mantle]=animal.slug.children
  const size=new Box3().setFromObject(mantle,true).getSize(new Vector3())
  const foot=animal.footPosition(new Vector3())
  assert(foot.y>=0 && foot.y<.01,kind+' sole must stay planted')
  if (kind==='blue') {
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
