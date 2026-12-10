import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {createAquarium} from '../src/aquarium.ts'
import {createCrawl, residentCrawlScale, spaceCrawlers} from '../src/crawl.ts'
import {createSeaSlug} from '../src/seaSlug.ts'

const tank=createAquarium()
const start=.03125
const kinds=['blue','blue','blue','dancer','leaf','anna','exoptata','verconis']
function place(kind,progress) {
  const model=createSeaSlug(0,kind)
  const crawl=createCrawl(model.slug,tank,progress,60,kind==='dancer',.45)
  return {model,crawl}
}
const residents=kinds.map((kind,i)=>place(kind,(start+i/8)%1))
const axis=new Vector3(), point=new Vector3()
function furthest(slug,direction) {
  let maximum=-Infinity
  slug.traverse(mesh=>{
    if (!mesh.isMesh) return
    for (let j=0;j<mesh.geometry.attributes.position.count;j++) {
      mesh.getVertexPosition(j,point).applyMatrix4(mesh.matrixWorld)
      maximum=Math.max(maximum,point.dot(direction))
    }
  })
  return maximum
}
function checkClearance(phase) {
  for (const {model,crawl} of residents) {
    model.slug.scale.setScalar(residentCrawlScale(residents.length))
    crawl.advance(0)
    model.poseBody(phase,1)
    model.slug.updateMatrixWorld(true)
  }
  const ordered=residents.slice().sort((a,b)=>a.crawl.progress-b.crawl.progress)
  for (const [i,{model}] of ordered.entries()) {
    const next=ordered[(i+1)%ordered.length].model.slug
    axis.subVectors(next.position,model.slug.position).setY(0).normalize()
    const front=furthest(model.slug,axis)
    const back=-furthest(next,axis.negate())
    assert(front<back,'Adjacent posed models need clearance including their appendages')
  }
}
function fitRoster() {
  spaceCrawlers(residents.map(({crawl})=>crawl),residents[0].crawl)
  checkClearance(0)
}

// The midpoint of this gap originally put the new mantle inside its neighbour.
residents.push(place('blue',start+1/16))
fitRoster()
assert.equal(residents[0].crawl.progress,start)
for (const [i,kind] of ['exoptata','dancer','exoptata'].entries()) {
  residents.push(place(kind,(start+.45+i*.13)%1))
  fitRoster()
}
const leaderOrder=residents.slice().sort((a,b)=>a.crawl.progress-b.crawl.progress)
for (const {crawl} of residents) crawl.advance(60)
for (let tick=0;tick<120;tick++) {
  leaderOrder.forEach(({crawl},i)=>crawl.advance(.1,leaderOrder[(i+1)%leaderOrder.length].crawl.progress,()=>true,residents.length))
  if (tick%20===0) checkClearance(tick/10)
}
// Carry the tightest gaps around the bends and across the route's wrap point.
for (let i=0;i<32;i++) {
  for (const {crawl} of residents) crawl.setProgress((crawl.progress+1/32)%1)
  checkClearance(i)
}
residents.splice(3,1)
fitRoster()
residents.splice(4,1)
fitRoster()
