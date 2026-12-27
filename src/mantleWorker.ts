import {createMantlePixels} from './mantleSkin'
import type {Resident} from './populationStore'

// Paint the starting roster while the main thread builds the reef.
self.onmessage=({data}:MessageEvent<Resident[]>)=>{
  self.postMessage(null)
  const skins=data.map(({number,kind})=>createMantlePixels(number-1,kind))
  const transfer=skins.flatMap(({pixels,heights})=>heights ? [pixels.buffer,heights.buffer] : [pixels.buffer])
  self.postMessage(skins,{transfer})
}
