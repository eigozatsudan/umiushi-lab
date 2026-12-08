import * as T from 'three'
import {paintLeafMantle} from './leafSlug.ts'
import type {Species} from './species.ts'

const width = 512, height = 256
const smooth = T.MathUtils.smoothstep

// Tile the grain around the body so the dorsal UV seam catches the same light.
function grainTexture() {
  const data = new Uint8Array(width*height)
  let seed = 1097
  function random() {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0
    return seed/4294967296
  }
  function layer(step: number, weight: number) {
    const cols = width/step, rows = height/step
    const grid = Float32Array.from({length:cols*rows},random)
    for (let y=0; y<height; y++) {
      const row = Math.floor(y/step), dy = smooth(y%step/step,0,1)
      for (let x=0; x<width; x++) {
        const col = Math.floor(x/step), dx = smooth(x%step/step,0,1)
        const next = (col+1)%cols, lower = (row+1)%rows*cols
        const top = T.MathUtils.lerp(grid[row*cols+col],grid[row*cols+next],dx)
        const bottom = T.MathUtils.lerp(grid[lower+col],grid[lower+next],dx)
        data[y*width+x] += Math.round(weight*T.MathUtils.lerp(top,bottom,dy))
      }
    }
  }
  layer(16,60)
  layer(4,120)
  layer(1,74)
  const texture = new T.DataTexture(data,width,height,T.RedFormat)
  return filtered(texture)
}

function filtered(texture: T.DataTexture) {
  texture.wrapT = T.RepeatWrapping
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.magFilter = T.LinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

export const skinGrain = grainTexture()

// One strip wraps around each cross-section: satin on the back, glossy at
// both thin lips and matte underneath. All residents share this linear map.
function roughnessStrip() {
  const rows=128
  const pixels=new Uint8Array(rows*4)
  for (let y=0;y<rows;y++) {
    const angle=(y+.5)*2*Math.PI/rows
    const lip=Math.abs(Math.sin(angle))**10
    const underside=smooth(-Math.cos(angle),.15,.85)
    const roughness=.42-.24*lip+.15*underside
    pixels.fill(Math.round(255*roughness),y*4,y*4+4)
  }
  return filtered(new T.DataTexture(pixels,1,rows))
}

export const mantleRoughness=roughnessStrip()

// Ground, light pigment, dark marking, accent and underside for each species.
const palettes = {
  blue: [0x1257a2,0x488cd5,0x0d2445,0xffdf66,0x387db1],
  dancer: [0xac2738,0xf18159,0x982d32,0xffe9d6,0xe6a994],
  anna: [0x3987b9,0x8dcbea,0x131e32,0xffab28,0xdae9ef],
  verconis: [0xc2a52e,0xf4d850,0x16356f,0x2161bd,0xd5bf52],
  dragon: [0xb5c6d0,0xe1e4db,0x183583,0x3699d1,0x466eb6],
  exoptata: [0xaf69aa,0xe8b2cf,0xa25799,0xf5dbea,0xe6b5d0],
}

export function createMantleTexture(variant = 0, species: Species = 'blue') {
  const pixels = new Uint8Array(width*height*4)
  if (species === 'leaf') {
    paintLeafMantle(pixels,width,height)
  } else {
    const [ground,light,dark,accent,foot] = palettes[species].map(hex => new T.Color(hex))
    const ivory = new T.Color(0xffeed9), color = new T.Color()
    const grain = skinGrain.image.data
    const shift = variant%3
    for (let y=0; y<height; y++) {
      const v = (y+.5)/height, side = v>.5 ? v-1 : v
      const across = Math.abs(side), top = Math.cos(2*Math.PI*v)
      for (let x=0; x<width; x++) {
        const u = (x+.5)/width, index = y*width+x
        const fleck = grain[index]/255
        const cloud = Math.sin(18*u+2*Math.cos(6.283*v))*Math.cos(18.85*v+13*u)
        const drift = .005*Math.sin(19*u+shift)+.007*(fleck-.5)
        const margin = Math.abs(across-.25+drift)
        color.copy(ground).lerp(light,.35+.22*cloud+.4*(fleck-.45))
        color.lerp(foot,smooth(-top,0,.85))
        if (species === 'blue' || species === 'anna') {
          // The coloured rim closes around the mantle, leaving a blue tail behind it.
          const cap = Math.min((u-.115)*1.65,(.994-u)*1.55)
          const edge = Math.min(.25-across+drift,cap)
          const dorsal = smooth(top,-.04,.32)
          if (species === 'blue') {
            const stripe = Math.abs(side-drift-.006*Math.sin(11*u+shift))
            const length = smooth(u,.25,.31)*(1-smooth(u,.79,.86))
            color.lerp(accent,length*(1-smooth(stripe,.008,.017)))
            const lane = Math.abs(across-.10-.027*Math.sin(17*u+shift+side*6)+.011*(fleck-.5))
            const spot = Math.hypot(lane/(.029+.006*cloud),Math.sin(25*u+.5*Math.sin(16*u)+side*9+shift)/.54)
            color.lerp(accent,(1-smooth(spot,.68,1.1))*smooth(cap,.07,.17))
            const ink = Math.hypot((u-.83+.045*shift)/.017,(side+.123)/.023)
            color.lerp(dark,1-smooth(ink,.6,1.2))
          } else {
            const stripe = Math.min(.15-across+drift,Math.min(u-.25,.88-u)*1.6)
            color.lerp(dark,(1-smooth(Math.abs(stripe),.009,.017))*dorsal)
            color.lerp(dark,.70*smooth(fleck,.60,.80)*smooth(stripe,.012,.03)*dorsal)
            color.lerp(ivory,.76*(1-smooth(edge,.032,.077))*smooth(edge,0,.02)*dorsal)
          }
          color.lerp(accent,1-smooth(Math.abs(edge),.011,.026))
        } else if (species === 'dancer') {
          const mottling = fleck+.17*cloud
          color.lerp(ivory,.68*smooth(mottling,.59,.83))
          color.lerp(accent,1-smooth(margin,.009,.027))
        } else if (species === 'verconis') {
          const track = across-.14-.033*Math.sin(15*u+side*8)
          const patch = Math.hypot(track/.033,Math.sin(18*u+side*9)/.84)
          color.lerp(dark,1-smooth(patch,.80,1.12))
          color.lerp(accent,1-smooth(patch,.64,.90))
        } else if (species === 'dragon') {
          // This animal floats inverted. The ventral stripes face the surface.
          const stripe = Math.abs(across-.385-drift)
          color.lerp(accent,1-smooth(stripe,.031,.050))
          color.lerp(dark,1-smooth(stripe,.010,.024))
        } else {
          color.lerp(accent,.42*smooth(fleck,.63,.82))
        }
        color.convertLinearToSRGB()
        pixels[index*4] = Math.round(255*color.r)
        pixels[index*4+1] = Math.round(255*color.g)
        pixels[index*4+2] = Math.round(255*color.b)
        pixels[index*4+3] = 255
      }
    }
  }
  const texture = new T.DataTexture(pixels,width,height)
  texture.colorSpace = T.SRGBColorSpace
  return filtered(texture)
}
