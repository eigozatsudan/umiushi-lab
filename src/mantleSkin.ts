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

// Paint small groups of raised flecks into the same UVs as the pigment.
// Wrap the vertical coordinate so clusters can cross the dorsal seam.
function granules(variant:number) {
  const field=new Float32Array(width*height)
  let seed=1741+Math.imul(variant,2654435761)
  function random() {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
  for (let group=0;group<165;group++) {
    const u=.16+.76*random(), v=(random()-.5)*.405
    const size=1.7+2.3*random()
    const count=1+Math.floor(4*random())
    for (let i=0;i<count;i++) {
      const angle=2*Math.PI*random(), orbit=i ? size*(1.3+1.75*random()) : 0
      const cx=u*width+orbit*Math.cos(angle), cy=v*height+.52*orbit*Math.sin(angle)
      const rx=size*(i ? .28+.42*random() : 1), ry=rx*(.48+.26*random())
      for (let y=Math.floor(cy-ry);y<=cy+ry;y++) for (let x=Math.floor(cx-rx);x<=cx+rx;x++) {
        const r2=((x-cx)/rx)**2+((y-cy)/ry)**2
        if (r2>=1) continue
        const j=((y+height)%height)*width+x
        field[j]=Math.max(field[j],(1-r2)**2)
      }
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
    const roughness=.42-.24*lip+.15*underside
    pixels.fill(Math.round(255*roughness),y*4,y*4+4)
  }
  return filtered(new T.DataTexture(pixels,1,rows))
}

export const mantleRoughness=roughnessStrip()

// Ground, light pigment, dark marking, accent and underside for each species.
const palettes = {
  blue: [0x093e91,0x3389d6,0x0d2445,0xffd34a,0x387db1],
  dancer: [0xac2738,0xf18159,0x982d32,0xffe9d6,0xe6a994],
  anna: [0x3987b9,0x8dcbea,0x131e32,0xffab28,0xdae9ef],
  verconis: [0xc2a52e,0xf4d850,0x16356f,0x2161bd,0xd5bf52],
  dragon: [0xb5c6d0,0xe1e4db,0x183583,0x3699d1,0x466eb6],
  exoptata: [0xaf69aa,0xe8b2cf,0xa25799,0xf5dbea,0xe6b5d0],
}

function mantleRelief(variant:number,species:Species) {
  if (species==='blue' || species==='anna' || species==='verconis' || species==='dancer') return granules(variant)
}

export function createMantleTexture(variant=0,species:Species='blue',relief=mantleRelief(variant,species)) {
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
    for (let y=0; y<height; y++) {
      const v = (y+.5)/height, side = v>.5 ? v-1 : v
      const across = Math.abs(side), top = Math.cos(2*Math.PI*v)
      for (let x=0; x<width; x++) {
        const u = (x+.5)/width, index = y*width+x
        const fleck = grain[index]/255
        const cloud = Math.sin(18*u+2*Math.cos(6.283*v)+shift)*Math.cos(18.85*v+13*u)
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
            const stripe = Math.abs(side-drift-.009*Math.sin(11*u+shift))
            const length = smooth(u,.25,.31)*(1-smooth(u,.79,.86))
            const stripeWidth=.014+.004*Math.sin(27*u+shift)
            const lane = across-.104-.031*Math.sin(17*u+shift+side*6)+.014*(fleck-.5)
            const spot = Math.hypot(lane/(.032+.008*cloud),Math.sin(25*u+.62*Math.sin(16*u)+side*9+shift)/.55)
            const flecks=Math.hypot((across-.177+.022*cloud)/.013,Math.sin(41*u+side*17+shift)/.34)
            const mask=smooth(cap,.07,.17)
            const marking=Math.max(length*(1-smooth(stripe,stripeWidth-.005,stripeWidth+.004)),
              mask*(1-smooth(Math.min(spot,flecks),.73,1.07)))
            color.lerp(azure,.46*smooth(across,.12,.22)*dorsal)
            color.lerp(dark,.74*mask*(1-smooth(spot,.91,1.48)))
            color.lerp(azure,.55*mask*(1-smooth(Math.abs(spot-1.43),.035,.21)))
            color.lerp(honey,marking).lerp(accent,smooth(marking,.48,1))
            color.lerp(ivory,.37*mask*(1-smooth(spot,.12,.65)))
            const ink = Math.hypot((u-.83+.045*(variant%3))/.017,(side+.123)/.023)
            color.lerp(dark,1-smooth(ink,.6,1.2))
          } else {
            const stripe = Math.min(.15-across+drift,Math.min(u-.25,.88-u)*1.6)
            color.lerp(dark,(1-smooth(Math.abs(stripe),.009,.017))*dorsal)
            color.lerp(dark,.70*smooth(fleck,.60,.80)*smooth(stripe,.012,.03)*dorsal)
            color.lerp(ivory,.76*(1-smooth(edge,.032,.077))*smooth(edge,0,.02)*dorsal)
          }
          color.lerp(dark,.38*(1-smooth(Math.abs(edge-.029),.001,.012))*dorsal)
          color.lerp(accent,1-smooth(Math.abs(edge),.011,.026))
          color.lerp(ivory,.54*(1-smooth(Math.abs(edge+.012),.002,.008)))
          // Pigment collects around the two rhinophore sheaths and gill pocket.
          const sheath=Math.hypot((u-.85)*1.35,across-.105)
          const pocket=Math.hypot((u-.292)*1.15,side)
          const collar=Math.min(sheath,pocket*.62)
          color.lerp(dark,.66*(1-smooth(collar,.018,.046)))
          color.lerp(light,.64*(1-smooth(Math.abs(collar-.028),0,.006)))
          // Irregular pale beads just inside the rim, with a darker hollow
          // below each one. Vary both rows independently between individuals.
          const arc=88*u+shift+7*side+1.4*cloud
          const centre=.036+.012*Math.sin(29*u+shift+9*side)
          const size=.009+.003*Math.sin(63*u+13*side+shift)
          const bead=Math.hypot((edge-centre)/size,Math.sin(arc)/(.43+10*size))
          const row=smooth(cap,.05,.11)*smooth(Math.cos(39*u+side*24+shift),-.97,-.42)
          color.lerp(dark,.66*row*(1-smooth(bead,1,1.8)))
          color.lerp(ivory,.92*row*(1-smooth(bead,.42,1.12)))
        } else if (species === 'dancer') {
          const mottling = fleck+.17*cloud
          color.lerp(ivory,.68*smooth(mottling,.59,.83))
          const islands=Math.abs(.52*Math.sin(51*u+shift+11*side)+.48*Math.cos(75*side+cloud)+.4*(fleck-.5))
          const pigment=smooth(islands,.61,.8)*smooth(top,-.15,.55)
          color.lerp(ivory,.66*pigment).lerp(ground,.68*pigment*smooth(islands,.8,.97))
          const lace=Math.abs(margin-.047-.009*Math.sin(79*u+6*cloud))
          color.lerp(ivory,.67*(1-smooth(lace,.001,.008)))
          color.lerp(dark,.68*(1-smooth(Math.abs(margin-.029),.003,.011)))
          color.lerp(accent,1-smooth(margin,.009,.027))
        } else if (species === 'verconis') {
          const track = across-.14-.033*Math.sin(15*u+side*8+shift)+.014*(fleck-.5)
          const patch = Math.hypot(track/(.035+.01*cloud),Math.sin(18*u+side*9+shift)/.84)
          color.lerp(dark,1-smooth(patch,.80,1.12))
          color.lerp(accent,1-smooth(patch,.64,.90))
          color.lerp(azure,.52*(1-smooth(patch,.22,.68)))
          const satellite=Math.hypot((track+.063+.012*cloud)/.014,Math.sin(32*u+shift+14*side)/.41)
          const mask=smooth(u,.12,.29)*(1-smooth(u,.8,.95))
          color.lerp(dark,mask*(1-smooth(satellite,.67,1.14)))
          color.lerp(azure,.72*mask*(1-smooth(satellite,.23,.66)))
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
          const speck=relief[index]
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

export function createMantleSkin(variant:number,species:Species) {
  const relief=mantleRelief(variant,species)
  const map=createMantleTexture(variant,species,relief)
  if (!relief) return {map,bumpMap:skinGrain}
  const heights=skinGrain.image.data.map((value,i)=>Math.round(.54*value+116*relief[i]))
  const bumpMap=filtered(new T.DataTexture(heights,width,height,T.RedFormat))
  return {map,bumpMap}
}
