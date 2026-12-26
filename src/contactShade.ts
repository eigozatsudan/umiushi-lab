import {halfWidth,halfDepth} from './tankDimensions.ts'
import * as T from 'three'
import type {Specimen} from './specimenManager'

// A top-down mask shared by sand, gravel and rock. Follow the deformed foot,
// so a raised head or a swimming tail casts a wider, softer shadow.
export function createContactShade() {
  // This mask is cleared and uploaded every frame, including on mobile.
  const width=360, density=width/(2*halfWidth), depth=Math.round(2*halfDepth*density)
  const pixels=new Uint8Array(width*depth)
  const map=new T.DataTexture(pixels,width,depth,T.RedFormat)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  const point=new T.Vector3()
  function dab(x:number,z:number,radius:number,gap:number) {
    const cx=(x+halfWidth)*density-.5, cz=(z+halfDepth)*density-.5
    const size=(radius+.18*gap)*density
    const intensity=230/(1+5*gap)
    for (let j=Math.max(0,Math.ceil(cz-size));j<=Math.min(depth-1,cz+size);j++) {
      for (let i=Math.max(0,Math.ceil(cx-size));i<=Math.min(width-1,cx+size);i++) {
        const d=((i-cx)**2+(j-cz)**2)/(size*size)
        if (d>=1) continue
        const k=j*width+i
        pixels[k]=Math.max(pixels[k],intensity*(1-d)*(1-.5*d))
      }
    }
  }
  function update(residents:readonly Specimen[],snail:T.Group,heightAt:(x:number,z:number)=>number) {
    pixels.fill(0)
    for (const resident of residents) {
      if (!resident.crawl) continue
      for (let i=1;i<10;i++) {
        const t=i/10
        resident.footPosition(point,t)
        const gap=Math.max(0,point.y-heightAt(point.x,point.z))
        dab(point.x,point.z,resident.slug.scale.x*(.44+.47*Math.sin(t*Math.PI)),gap)
      }
    }
    dab(snail.position.x,snail.position.z,.26,0)
    map.needsUpdate=true
  }
  return {map,update}
}
