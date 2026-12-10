import * as T from 'three'
import {seaweedBeds} from './seaweed.ts'

const smooth = T.MathUtils.smoothstep
const lerp = T.MathUtils.lerp

// Periodic value noise keeps the colour and relief continuous across UV repeats.
function hash(x:number, y:number) {
  let h = Math.imul(x+17,374761393)+Math.imul(y+31,668265263)
  h = Math.imul(h^(h>>>13),1274126177)
  return ((h^(h>>>16))>>>0)/4294967296
}

function noise(u:number, v:number, period:number) {
  const x = u*period, y = v*period
  const col = Math.floor(x), row = Math.floor(y)
  const x0 = T.MathUtils.euclideanModulo(col,period), y0 = T.MathUtils.euclideanModulo(row,period)
  const x1 = (x0+1)%period, y1 = (y0+1)%period
  const dx = smooth(x-col,0,1), dy = smooth(y-row,0,1)
  return lerp(lerp(hash(x0,y0),hash(x1,y0),dx),lerp(hash(x0,y1),hash(x1,y1),dx),dy)
}

// Sample minerals in the volume of the stone so that steep faces and the crown
// have the same grain size, without extra texture reads in the render loop.
function mineralNoise(x:number,y:number,z:number,frequency:number) {
  const a=x*frequency, b=y*frequency, c=z*frequency
  const ix=Math.floor(a), iy=Math.floor(b), iz=Math.floor(c)
  const dx=smooth(a-ix,0,1), dy=smooth(b-iy,0,1)
  function slice(k:number) {
    const row = iy+k*137
    return lerp(lerp(hash(ix,row),hash(ix+1,row),dx),lerp(hash(ix,row+1),hash(ix+1,row+1),dx),dy)
  }
  return lerp(slice(iz),slice(iz+1),smooth(c-iz,0,1))
}

function reliefMaterial(rock: boolean) {
  const size = 512
  const rgb = new Uint8Array(size*size*4), relief = new Uint8Array(size*size)
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const u = (x+.5)/size, v = (y+.5)/size
    const grit = hash(x,y)
    const i = y*size+x
    let r:number, g:number, b:number, depth:number
    if (rock) {
      const ring = Math.sin(Math.PI*v), lon = 2*Math.PI*u
      const px = -1.4*ring*Math.cos(lon), py = -.72*Math.cos(Math.PI*v), pz = ring*Math.sin(lon)
      const large = mineralNoise(px,py,pz,3), patch = mineralNoise(px,py,pz,12)
      const chips = mineralNoise(px+.035*large,py,pz,61)
      const seam = Math.abs(Math.sin(18*(py+.19*px+.16*pz)+large*3+patch*.6))
      const vein = (1-smooth(seam,.018,.115))*smooth(large,.34,.75)
      const pit = (1-smooth(chips,.14,.33))*(.55+.45*patch)
      const strata = 35*(large-.5)+22*(patch-.5)+22*(chips-.5)+17*(grit-.5)
      r = 171+strata+33*vein-32*pit
      g = 176+strata+25*vein-32*pit
      b = 169+strata+16*vein-29*pit
      depth = 128+68*(chips-.5)+25*(grit-.5)-54*pit-15*vein
    } else {
      const large = noise(u,v,5), patch = noise(u,v,19)
      // Offset grains within cells, with occasional pale shell or dark mineral chips.
      const cells = 72, cx = Math.floor(u*cells), cy = Math.floor(v*cells)
      const seed = hash(cx,cy)
      const dx = u*cells-cx-.25-.5*hash(cx+7,cy)
      const dy = v*cells-cy-.25-.5*hash(cx,cy+11)
      const radius = Math.hypot((dx+.32*dy)/(.12+.14*seed),dy/.20)
      const grain = 1-smooth(radius,.65,1.13)
      const tone = 17*(large-.5)+12*(patch-.5)+25*(grit-.5)
      const mineral = seed<.16 ? -48 : seed>.84 ? 36 : -13
      r = 213+tone+grain*mineral
      g = 195+tone+grain*mineral
      b = 162+tone+grain*(mineral+(seed>.84 ? 12 : 0))
      depth = 104+68*grain+34*(grit-.5)+18*(patch-.5)
    }
    rgb[4*i] = Math.min(255,r)
    rgb[4*i+1] = Math.min(255,g)
    rgb[4*i+2] = Math.min(255,b)
    rgb[4*i+3] = 255
    relief[i] = depth
  }
  const map = new T.DataTexture(rgb,size,size)
  const bumpMap = new T.DataTexture(relief,size,size,T.RedFormat)
  map.colorSpace = T.SRGBColorSpace
  for (const tex of [map,bumpMap]) {
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.magFilter = T.LinearFilter
    tex.minFilter = T.LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.needsUpdate = true
  }
  return new T.MeshStandardMaterial({map,bumpMap,bumpScale:rock ? .014 : .006,vertexColors:true,roughness:rock ? .79 : .94})
}

function stoneShape(seed: number, pebble: boolean) {
  const geo = new T.SphereGeometry(1,pebble ? 20 : 44,pebble ? 14 : 28)
  const pos = geo.getAttribute('position')
  const colors:number[] = []
  const slate = new T.Color(0xb0bfc0), ochre = new T.Color(0xc4aa8d), olive = new T.Color(0x939b77)
  const color = new T.Color(), phase = seed*2.31
  for (let i=0; i<pos.count; i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
    const lobe = Math.sin(3.1*x+1.8*z+phase)*Math.cos(3.6*z-2*y)+.5*Math.sin(6.5*y+2*x+phase)
    const band = 7*y+1.3*x-.72*z+.26*Math.sin(5*z+phase)
    const seam = (1-smooth(Math.abs(Math.sin(band+phase)),.04,.26))*smooth(1-y,0,.55)
    const radius = 1+.115*lobe-.049*seam
    // Shape a rounded crown and a sloping foot, with the equator below the sand.
    const profile = pebble ? y : 1.42*Math.max(0,y)**2-.42+.58*Math.min(0,y)
    pos.setXYZ(i,x*radius+.074*y*z,profile*(.97+.13*lobe)+.075*x-.04*z,z*radius-.08*x*y)
    const warm = .35+.29*Math.sin(band+.65*lobe)+.17*lobe
    color.copy(slate).lerp(ochre,warm)
    color.lerp(olive,.53*smooth(y,-.1,.8)*smooth(lobe,-.55,.8))
    color.multiplyScalar((.76+.24*smooth(y,-.45,.65))*(1-.18*seam))
    colors.push(color.r,color.g,color.b)
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.computeVertexNormals()
  // Smooth the duplicated vertices in the source sphere.
  const normals = geo.getAttribute('normal')
  const cols = geo.parameters.widthSegments, rows = geo.parameters.heightSegments
  const n = new T.Vector3(), other = new T.Vector3()
  for (let j=0; j<=rows; j++) {
    const first=j*(cols+1), last=first+cols
    if (j===0 || j===rows) {
      for (let i=first;i<=last;i++) normals.setXYZ(i,0,j===0?1:-1,0)
    } else {
      n.fromBufferAttribute(normals,first).add(other.fromBufferAttribute(normals,last)).normalize()
      normals.setXYZ(first,n.x,n.y,n.z)
      normals.setXYZ(last,n.x,n.y,n.z)
    }
  }
  return geo
}

function sandBed(rocks:T.Mesh[]) {
  const geo = new T.BoxGeometry(9,.32,5.5,80,1,50)
  const pos = geo.getAttribute('position'), normals = geo.getAttribute('normal'), uv = geo.getAttribute('uv')
  const colors:number[] = []
  const beds = rocks.map(({position,scale,rotation}) => ({
    x:position.x,z:position.z,w:scale.x,d:scale.z,cos:Math.cos(rotation.y),sin:Math.sin(rotation.y),
  }))
  for (let i=0; i<pos.count; i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
    const wave = Math.sin(5.8*z+.9*x+.8*Math.sin(1.7*x))
    const patch = noise((x+5)/9,(z+3)/6,5)
    let rise = .036+.022*wave+.028*(patch-.5)
    for (const [rootX,rootZ] of seaweedBeds) {
      const dx=(x-rootX+.06)/.36, dz=(z-rootZ)/.24
      rise+=.075*Math.exp(-dx*dx-dz*dz)
    }
    const edge = Math.abs(normals.getY(i))<.5
    if (edge) uv.setXY(i,(Math.abs(normals.getX(i))>.5 ? z : x)*.73,y*.73)
    else uv.setXY(i,x*.73,z*.73)
    let contact = 0
    for (const bed of beds) {
      const dx=x-bed.x, dz=z-bed.z
      const distance = Math.hypot((dx*bed.cos-dz*bed.sin)/bed.w,(dx*bed.sin+dz*bed.cos)/bed.d)
      contact = Math.max(contact,1-smooth(distance,.84,1.24))
      if (bed.w<.4 && distance<1.75) {
        rise+=.12*bed.w*(1-smooth(distance,.66,1.75))*(.6+.4*Math.sin(9*x+6*z))
      }
    }
    if (y>0) pos.setY(i,y+rise)
    const value = (y<0 ? .68 : 1)-.23*contact+.06*(patch-.5)+.028*wave
    colors.push(value,value*(.98+.02*patch),value*(.92+.08*patch))
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.computeVertexNormals()
  const floor = new T.Mesh(geo,reliefMaterial(false))
  floor.position.y = -.16
  return floor
}

export function createSubstrate(random: () => number) {
  const stone = reliefMaterial(true)
  const gravel = stone.clone()
  gravel.bumpScale = .002
  function rock(geometry:T.BufferGeometry,x:number,z:number,y:number,w:number,h:number,d:number) {
    const mesh = new T.Mesh(geometry,w<.4 ? gravel : stone)
    mesh.position.set(x,y,z)
    mesh.scale.set(w,h,d)
    mesh.rotation.y = random()*3
    return mesh
  }
  const centerRock = rock(stoneShape(1,false),.28,.58,.20,2.12,.58,1.15)
  const leftRock = rock(stoneShape(2,false),-2.5,-1,.22,1.3,.83,.97)
  const rightRock = rock(stoneShape(3,false),3,-1.2,.19,1,.64,.86)
  const rocks = [centerRock,leftRock,rightRock]
  // Sand collects in irregular patches on the lowest exposed stone.
  const sediment=new T.Color(0xffe5b5), pigment=new T.Color()
  for (const mesh of rocks) {
    const pos=mesh.geometry.getAttribute('position'), colors=mesh.geometry.getAttribute('color')
    for (let i=0;i<pos.count;i++) {
      const x=pos.getX(i), z=pos.getZ(i), y=mesh.position.y+mesh.scale.y*pos.getY(i)
      const pocket=mineralNoise(x,y,z,4)
      const coating=(1-smooth(y,.045,.105+.15*pocket))*(.42+.48*pocket)
      pigment.fromBufferAttribute(colors,i).lerp(sediment,coating)
      colors.setXYZ(i,pigment.r,pigment.g,pigment.b)
    }
  }
  const pebbles = [0,1,2,3].map(seed=>stoneShape(seed,true))
  for (let i=0; i<44; i++) {
    const r = .045+random()*.18
    const x=random()*8.6-4.3, z=random()*5.2-2.6
    const burial=.12+.52*hash(i,27)
    const mesh=rock(pebbles[i%pebbles.length],x,z,.036+r*(.32-burial),r*1.4,r*.63,r)
    mesh.rotation.z=.32*(hash(i,31)-.5)
    rocks.push(mesh)
  }
  // A partly buried cluster on the front-right shoulder of the central rock.
  const cluster=[[1.23,1.81,.15],[1.34,1.97,.10],[1.13,2.12,.08],[1.45,1.86,.055],[1.28,2.19,.065]]
  cluster.forEach(([x,z,r],i)=>{
    const pebble=rocks[rocks.length-cluster.length+i]
    pebble.position.set(x,.049,z)
    pebble.scale.set(r*1.35,r*.57,r)
  })
  const floor = sandBed(rocks)
  return {floor,surfaces:[floor,...rocks],centerRock,leftRock,rightRock}
}
