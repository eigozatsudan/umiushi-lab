import * as T from 'three'
import {paintLeafMantle} from './leafSlug.ts'
import type {Species} from './species.ts'

const width = 512, height = 256
const smooth = T.MathUtils.smoothstep

function seededRandom(seed:number) {
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
}

// Tile the grain around the body so the dorsal UV seam catches the same light.
function grainTexture() {
  const data = new Uint8Array(width*height)
  const random=seededRandom(1097)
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

// Paint small groups of raised flecks into the same UVs as the pigment.
// Wrap the vertical coordinate so clusters can cross the dorsal seam.
function granules(variant:number) {
  const field=new Float32Array(width*height)
  const random=seededRandom(1741+Math.imul(variant,2654435761))
  for (let group=0;group<165;group++) {
    const u=.16+.76*random(), v=(random()-.5)*.405
    const size=1.9+2.6*random()
    const count=1+Math.floor(4*random())
    for (let i=0;i<count;i++) {
      const angle=2*Math.PI*random(), orbit=i ? size*(1.3+1.75*random()) : 0
      const cx=u*width+orbit*Math.cos(angle), cy=v*height+.52*orbit*Math.sin(angle)
      const rx=size*(i ? .28+.42*random() : 1), ry=rx*(.48+.26*random())
      for (let y=Math.floor(cy-ry);y<=cy+ry;y++) for (let x=Math.floor(cx-rx);x<=cx+rx;x++) {
        const r2=((x-cx)/rx)**2+((y-cy)/ry)**2
        if (r2>=1) continue
        const j=((y+height)%height)*width+x
        field[j]=Math.max(field[j],(1-r2)**1.5)
      }
    }
  }
  return field
}

// Lay out the two flanks independently. Record distance to the nearest
// patch so that dark borders and pale centres follow the same contour.
function flankSpots(variant:number,blue:boolean) {
  const random=seededRandom(941+Math.imul(variant,2654435761))
  const field=new Float32Array(width*height).fill(2)
  function dab(u:number,v:number,rx:number,ry:number) {
    const cx=u*width, cy=v*height
    const tilt=random()-.5
    for (let y=Math.floor(cy-2*ry);y<=cy+2*ry;y++) {
      const dy=(y-cy)/ry
      const center=cx+tilt*dy*rx
      for (let x=Math.max(0,Math.floor(center-2*rx));x<Math.min(width,center+2*rx);x++) {
        const index=((y+height)%height)*width+x
        const dx=(x-center)/rx
        field[index]=Math.min(field[index],Math.sqrt(dx*dx+dy*dy))
      }
    }
  }
  for (const side of [-1,1]) {
    const count=(blue ? 5 : 4)+Math.floor(3*random())
    for (let i=0;i<count;i++) {
      const u=.17+.66*(i+.23+.54*random())/count
      const v=side*((blue ? .075 : .103)+.062*random())
      const size=(blue ? 14 : 22)*(.62+.64*random())
      dab(u,v,size,size*(.36+.22*random()))
      if (random()<.55) dab(u+.021,v+side*.01,.7*size,.32*size)
    }
    for (let i=0;i<14;i++) {
      const size=3+5*random()
      dab(.18+.69*random(),side*((blue ? .145 : .04)+.048*random()),size,.56*size)
    }
  }
  return field
}

// One strip wraps around each cross-section: satin on the back, glossy at
// both thin lips and matte underneath. All residents share this linear map.
function roughnessStrip() {
  const rows=128
  const pixels=new Uint8Array(rows*4)
  for (let y=0;y<rows;y++) {
    const angle=(y+.5)*2*Math.PI/rows
    const lip=Math.abs(Math.sin(angle))**10
    const underside=smooth(-Math.cos(angle),.15,.85)
    const roughness=.35-.17*lip+.22*underside
    pixels.fill(Math.round(255*roughness),y*4,y*4+4)
  }
  return filtered(new T.DataTexture(pixels,1,rows))
}

export const mantleRoughness=roughnessStrip()

// Ground, light pigment, dark marking, accent and underside for each species.
const palettes = {
  blue: [0x031d84,0x0780ff,0x03164a,0xffdc18,0x258dd8],
  dancer: [0xb50a26,0xff4926,0x852538,0xffe9d6,0xe6a994],
  anna: [0x107ccd,0x78d9ff,0x091121,0xff880b,0xdae9ef],
  verconis: [0xe79709,0xffec3b,0x102863,0x084fda,0xe6c753],
  dragon: [0xb5c6d0,0xe1e4db,0x183583,0x3699d1,0x466eb6],
  exoptata: [0xaf69aa,0xe8b2cf,0xa25799,0xf5dbea,0xe6b5d0],
}

function mantleRelief(variant:number,species:Species) {
  if (species==='blue' || species==='anna' || species==='verconis' || species==='dancer') return granules(variant)
}

// The pigment and the gently rounded tops of the markings share their contour.
// Keep a shallow groove just outside each raised spot.
function spotHeight(distance:number) {
  return 74*(1-smooth(distance,0,1.12))-22*(1-smooth(Math.abs(distance-1.04),.015,.21))
}

function paintMantle(variant:number,species:Species,relief?:Float32Array,heights?:Uint8ClampedArray) {
  const pixels = new Uint8Array(width*height*4)
  if (species === 'leaf') {
    paintLeafMantle(pixels,width,height,variant)
  } else {
    const [ground,light,dark,accent,foot] = palettes[species].map(hex => new T.Color(hex))
    const ivory = new T.Color(0xffeed9), color = new T.Color()
    const grain = skinGrain.image.data
    const shift = (variant%997)*2.39996
    const azure=new T.Color(0x58c7f0)
    const honey=new T.Color(0xe7891d)
    const spots=species==='blue' || species==='verconis' ? flankSpots(variant,species==='blue') : undefined
    for (let y=0; y<height; y++) {
      const v = (y+.5)/height, side = v>.5 ? v-1 : v
      const across = Math.abs(side), top = Math.cos(2*Math.PI*v)
      for (let x=0; x<width; x++) {
        const u = (x+.5)/width, index = y*width+x
        const fleck = grain[index]/255
        const cloud = Math.sin(18*u+2*Math.cos(6.283*v)+shift)*Math.cos(18.85*v+13*u)
        const drift = .005*Math.sin(19*u+shift)+.007*(fleck-.5)
        const margin = Math.abs(across-.25+drift)
        let reliefHeight=0
        color.copy(ground).lerp(light,.35+.22*cloud+.4*(fleck-.45))
        color.lerp(foot,smooth(-top,0,.85))
        if (species === 'blue' || species === 'anna') {
          // The coloured rim closes around the mantle, leaving a blue tail behind it.
          const cap = Math.min(u-.115,1-u)
          // Follow the arc over the tail and keep the band the same physical
          // width as the circumference of the head shrinks towards the mouth.
          const flank=.224-Math.hypot(across,1.4*Math.max(0,.275-u))+drift
          const nose=((top-.16)/(2*Math.PI)+drift)*Math.min(1,(1-u)*12)
          const edge=T.MathUtils.lerp(flank,nose,smooth(u,.83,.924))
          const dorsal = smooth(top,-.04,.32)
          if (species === 'blue') {
            const stripe = Math.abs(side-drift-.009*Math.sin(11*u+shift))
            const length = smooth(u,.24,.33)*(1-smooth(u,.77,.89))
            const stripeWidth=(.015+.004*Math.sin(27*u+shift)+.003*cloud)*length
            const spot=spots![index]+.30*(fleck-.5)+.08*cloud
            reliefHeight=spotHeight(spot)
            const marking=Math.max(smooth(length,0,.18)*(1-smooth(stripe,stripeWidth-.003,stripeWidth+.004)),
              1-smooth(spot,.74,1.02))
            color.lerp(azure,.26*smooth(across,.10,.22)*dorsal)
            color.lerp(dark,.65*(1-smooth(spot,.89,1.34)))
            color.lerp(azure,.33*(1-smooth(Math.abs(spot-1.31),.015,.18)))
            color.lerp(honey,marking).lerp(accent,smooth(marking,.48,1))
            color.lerp(ivory,.38*(1-smooth(spot,.12,.65)))
            color.lerp(honey,.46*(1-smooth(Math.abs(spot-.74),.02,.20)))
          } else {
            const end=Math.max(0,.375-u,u-.759)
            const stripe=.15-Math.hypot(across,end*1.02)+drift+.007*cloud
            color.lerp(ivory,.90*(1-smooth(stripe,-.014,.01))*dorsal)
            color.lerp(dark,(1-smooth(Math.abs(stripe),.010,.019))*dorsal)
            color.lerp(dark,.95*smooth(fleck,.61,.75)*smooth(stripe,.012,.03)*dorsal)
          }
          color.lerp(dark,.38*(1-smooth(Math.abs(edge-.029),.001,.012))*dorsal)
          color.lerp(accent,1-smooth(Math.abs(edge),.015,.030))
          color.lerp(ivory,.54*(1-smooth(Math.abs(edge+.012),.002,.008)))
          // Irregular pale beads just inside the rim, with a darker hollow
          // below each one. Vary both rows independently between individuals.
          const arc=88*u+shift+7*side+1.4*cloud
          const centre=.041+.009*Math.sin(29*u+shift+9*side)
          const size=.009+.003*Math.sin(63*u+13*side+shift)
          const bead=Math.hypot((edge-centre)/size,Math.sin(arc)/(.43+10*size))
          const row=smooth(cap,.05,.11)*smooth(Math.cos(39*u+side*24+shift),-.97,-.42)
          reliefHeight+=row*spotHeight(bead)+32*(1-smooth(Math.abs(edge),.002,.027))
          color.lerp(dark,.66*row*(1-smooth(bead,1,1.8)))
          color.lerp(ivory,.92*row*(1-smooth(bead,.42,1.12)))
        } else if (species === 'dancer') {
          const mottling = fleck+.17*cloud
          color.lerp(ivory,.68*smooth(mottling,.59,.83))
          const islands=Math.abs(.52*Math.sin(51*u+shift+11*side+2*cloud)+.48*Math.cos(75*side+cloud)+.54*(fleck-.5))
          const pigment=smooth(islands,.61,.8)*smooth(top,-.15,.55)
          color.lerp(ivory,.66*pigment).lerp(ground,.68*pigment*smooth(islands,.8,.97))
          const lace=Math.abs(margin-.047-.009*Math.sin(79*u+6*cloud))
          reliefHeight=29*pigment+24*(1-smooth(lace,0,.012))
          color.lerp(ivory,.67*(1-smooth(lace,.001,.008)))
          color.lerp(dark,.68*(1-smooth(Math.abs(margin-.029),.003,.011)))
          color.lerp(accent,1-smooth(margin,.009,.027))
        } else if (species === 'verconis') {
          const patch=spots![index]+.38*(fleck-.5)+.10*cloud
          reliefHeight=spotHeight(patch)
          color.lerp(dark,1-smooth(patch,.80,1.12))
          color.lerp(accent,1-smooth(patch,.64,.90))
          color.lerp(azure,.52*(1-smooth(patch,.22,.68)))
        } else if (species === 'dragon') {
          // This animal floats inverted. The ventral stripes face the surface.
          const stripe = Math.abs(across-.385-drift)
          const keel=Math.abs(.5-across)
          color.lerp(ivory,.8*(1-smooth(keel,.02,.082)))
          color.lerp(azure,.65*(1-smooth(Math.abs(keel-.052),.004,.015)))
          color.lerp(accent,1-smooth(stripe,.031,.050))
          color.lerp(dark,1-smooth(stripe,.010,.024))
          color.lerp(azure,.53*(1-smooth(Math.abs(stripe-.029),.001,.008)))
          const barbs=Math.sin(106*u+32*keel+shift)
          color.lerp(light,.68*smooth(barbs,.45,.95)*smooth(keel,.055,.069)*(1-smooth(keel,.09,.11)))
          const chevron=Math.sin(63*u-37*keel+shift+.6*cloud)
          const flank=smooth(keel,.15,.18)*(1-smooth(keel,.24,.29))*smooth(u,.05,.3)
          color.lerp(dark,.53*flank*smooth(chevron,.36,.96))
          color.lerp(azure,.62*flank*smooth(-chevron,.45,.95))
        } else {
          color.lerp(accent,.42*smooth(fleck,.63,.82))
          const thread=Math.abs(across-.098-.014*cloud-.012*Math.sin(14*u+shift))
          color.lerp(ivory,.84*(1-smooth(thread,.003,.014))*smooth(u,.08,.24)*(1-smooth(u,.78,.94)))
          const pearls=Math.hypot(Math.sin(49*u+shift+5*side)/.31,(across-.036+.012*cloud)/.014)
          color.lerp(ivory,.86*(1-smooth(pearls,.38,1)))
        }
        if (relief) {
          // Soft occlusion inside the gill pocket, around the paired sheaths
          // and in the crease that separates the mantle from the foot.
          const sheath=Math.hypot((u-.85)*1.28,across-.105)
          const pocket=Math.hypot((u-(species==='verconis' ? .423 : .292))*.85,side)
          const collar=Math.min(sheath,pocket*(species==='dancer' ? .54 : .78))
          color.multiplyScalar(.21+.79*smooth(collar,.018,.067))
          color.lerp(light,.37*(1-smooth(Math.abs(collar-.04),0,.006)))
          const shadow=1-smooth(Math.abs(across-.306),.008,.05)
          color.multiplyScalar(1-.65*shadow*smooth(Math.min(u-.075,1-u),0,.13))
          const speck=relief[index]
          if (heights) heights[index]=82+73*(fleck-.5)+121*speck+reliefHeight-26*shadow
          // Preserve the fine surface grain in the shade between highlights.
          color.multiplyScalar(1+.32*(fleck-.5)+.009*Math.min(0,reliefHeight))
          if (speck>0) {
            const glint=species==='blue' || species==='anna' ? azure : ivory
            color.lerp(glint,.58*speck).lerp(ivory,.46*speck**3)
          }
          // Longitudinal piping sets off the muscular foot below the mantle.
          // These short transverse folds compress with the moving sole.
          const sidewall=across-.37+.009*Math.sin(21*u+shift+side*6)+.009*(fleck-.5)
          const fade=smooth(u,.04,.2)*(1-smooth(u,.84,.98))
          const folds=.5+.5*Math.sin(210*u+7*cloud+side*42)
          color.lerp(dark,.42*fade*(1-smooth(Math.abs(sidewall+.026),.003,.026)))
          color.lerp(ivory,fade*(.22+.32*folds)*(1-smooth(Math.abs(sidewall-.016),.008,.051)))
          color.lerp(light,.78*fade*(1-smooth(Math.abs(sidewall),.002,.009)))
        }
        color.convertLinearToSRGB()
        // Grain can push an already saturated pigment past the byte range.
        pixels[index*4] = Math.min(255,Math.round(255*color.r))
        pixels[index*4+1] = Math.min(255,Math.round(255*color.g))
        pixels[index*4+2] = Math.min(255,Math.round(255*color.b))
        pixels[index*4+3] = 255
      }
    }
  }
  return pixels
}

function pigmentMap(pixels:Uint8Array) {
  const texture = new T.DataTexture(pixels,width,height)
  texture.colorSpace = T.SRGBColorSpace
  return filtered(texture)
}

export function createMantleTexture(variant=0,species:Species='blue',relief=mantleRelief(variant,species)) {
  return pigmentMap(paintMantle(variant,species,relief))
}

export function createMantlePixels(variant:number,species:Species) {
  const relief=mantleRelief(variant,species)
  const heights=relief && new Uint8ClampedArray(width*height)
  return {pixels:paintMantle(variant,species,relief,heights),heights}
}
export type MantlePixels=ReturnType<typeof createMantlePixels>

export function createMantleSkin(variant:number,species:Species,prepared=createMantlePixels(variant,species)) {
  const {pixels,heights}=prepared
  const map=pigmentMap(pixels)
  if (!heights) return {map,bumpMap:skinGrain}
  const bumpMap=filtered(new T.DataTexture(new Uint8Array(heights.buffer),width,height,T.RedFormat))
  return {map,bumpMap}
}
