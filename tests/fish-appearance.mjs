import assert from 'node:assert/strict'
import {Box3,Vector3} from 'three'
import {schoolWithSeed} from './support/fish.mjs'

const school=schoolWithSeed(57)
const [skin,fins]=school.group.children[0].children
const point=new Vector3()
const rest=skin.geometry.attributes.position
const cheeks=[], snout=[]
for (let i=0;i<rest.count;i++) {
  const {x,y}=point.fromBufferAttribute(rest,i)
  if (x>.16 && x<.2 && Math.abs(y)<.02) cheeks.push(i)
  if (x>.401) snout.push(i)
}

// Measure the deformed width, so a sideways sweep of the whole head
// cannot count as opening the gills.
function extent(indices,axis) {
  const bounds=new Box3()
  for (const i of indices) bounds.expandByPoint(skin.getVertexPosition(i,point))
  return bounds.getSize(point)[axis]
}
const widths=[], openings=[]
for (let i=0;i<60;i++) {
  school.advance(.05)
  widths.push(extent(cheeks,'z'))
  openings.push(extent(snout,'y'))
}
const span=values=>Math.max(...values)-Math.min(...values)
assert(span(widths)>.006 && span(widths)<.015,'Gill covers should expand slightly with each breath')
assert(span(openings)>.002 && span(openings)<.006,'The jaw should make small breathing movements')
assert(openings[widths.indexOf(Math.max(...widths))]>.003,'The gills should expand as the jaw opens')

// After a long glide, updating visibility without advancing time should
// not reset the fish's breathing or the spread of its fins.
const poses=[skin,fins].map(mesh=>mesh.morphTargetInfluences.slice())
school.advance(0)
assert.deepEqual([skin,fins].map(mesh=>mesh.morphTargetInfluences),poses)
