import {halfWidth,halfDepth} from './tankDimensions.ts'
import * as T from 'three'
import type {Specimen} from './specimenManager'

// A top-down mask shared by sand, gravel and rock. Follow the deformed foot,
// so a raised head or a swimming tail casts a wider, softer shadow.
export function createContactShade() {
  const width=360, density=width/(2*halfWidth), depth=Math.round(2*halfDepth*density)
  const pixels=new Uint8Array(width*depth)
  const map=new T.DataTexture(pixels,width,depth,T.RedFormat)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  const point=new T.Vector3()
  type Stamp={x:number,z:number,radius:number,gap:number}
  const stamps:Stamp[]=[]
  let count=0, changed=false
  function record(x:number,z:number,radius:number,gap:number) {
    const stamp=stamps[count++]
    if (!stamp) stamps.push({x,z,radius,gap})
    else {
      if (stamp.x===x && stamp.z===z && stamp.radius===radius && stamp.gap===gap) return
      stamp.x=x
      stamp.z=z
      stamp.radius=radius
      stamp.gap=gap
    }
    changed=true
  }
  function dab({x,z,radius,gap}:Stamp) {
    const cx=(x+halfWidth)*density-.5, cz=(z+halfDepth)*density-.5
    const size=(radius+.18*gap)*density
    const intensity=230/(1+5*gap)
    const start=Math.max(0,Math.ceil(cx-size)), end=Math.min(width-1,cx+size)
    const sizeSquared=size*size
    for (let j=Math.max(0,Math.ceil(cz-size));j<=Math.min(depth-1,cz+size);j++) {
      const rowSquared=(j-cz)**2
      for (let i=start;i<=end;i++) {
        const d=((i-cx)**2+rowSquared)/sizeSquared
        if (d>=1) continue
        const k=j*width+i
        pixels[k]=Math.max(pixels[k],intensity*(1-d)*(1-.5*d))
      }
    }
  }
  function update(residents:readonly Specimen[],snail:T.Group,heightAt:(x:number,z:number)=>number) {
    count=0
    changed=false
    for (const resident of residents) {
      if (!resident.crawl) continue
      for (let i=1;i<10;i++) {
        const t=i/10
        resident.footPosition(point,t)
        const gap=Math.max(0,point.y-heightAt(point.x,point.z))
        record(point.x,point.z,resident.slug.scale.x*(.44+.47*Math.sin(t*Math.PI)),gap)
      }
    }
    record(snail.position.x,snail.position.z,.26,0)
    // Camera changes and gill movement alone do not alter the footprint.
    if (!changed && count===stamps.length) return
    stamps.length=count
    pixels.fill(0)
    for (const stamp of stamps) dab(stamp)
    map.needsUpdate=true
  }
  return {map,update}
}
