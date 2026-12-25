import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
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

// Bake shell chips into the grain and height maps so the animal's foot can
// pass over them. A broken rim and radial fluting distinguish the larger fans.
function scatterShells(rgb:Uint8ClampedArray, relief:Uint8ClampedArray, size:number) {
  for (let n=0;n<105;n++) {
    const cx=Math.floor(size*hash(n,12)), cy=Math.floor(size*hash(n,74))
    const angle=hash(n,48)*Math.PI*2, cos=Math.cos(angle), sin=Math.sin(angle)
    const radius=2+hash(n,8)**4*10, extent=Math.ceil(radius*1.4)
    const warmth=hash(n,52), fan=radius>7
    for (let j=-extent;j<=extent;j++) for (let i=-extent;i<=extent;i++) {
      const x=(i*cos-j*sin)/radius, y=(i*sin+j*cos)/radius
      const theta=Math.atan2(x,y+.72)
      const flute=Math.cos(theta*32)
      const edge=fan ? Math.max(Math.hypot(x,y+.72)-1.45-.04*flute,Math.abs(theta)-.68)
        : Math.hypot(x,.65*y)-.56
      const margin=edge+.18*(hash(i+n,j)-.5)
      if (margin>.24) continue
      const k=((cy+j+size)%size)*size+(cx+i+size)%size
      const shell=1-smooth(margin,-.09,.04)
      const shadow=.64+.36*smooth(margin,-.04,.24)
      const tone=228+13*flute+18*y
      rgb[4*k]=lerp(rgb[4*k]*shadow,tone+16*warmth,shell)
      rgb[4*k+1]=lerp(rgb[4*k+1]*shadow,tone-39*warmth,shell)
      rgb[4*k+2]=lerp(rgb[4*k+2]*shadow,tone-71*warmth,shell)
      relief[k]=lerp(relief[k],174+16*flute+40*y,shell)
    }
  }
}

function reliefMaterial(rock: boolean) {
  const size = 512
  const width = rock ? size*2 : size
  const rgb = new Uint8ClampedArray(width*size*4), relief = new Uint8ClampedArray(width*size)
  for (let y=0; y<size; y++) for (let x=0; x<width; x++) {
    const u = (x+.5)/width, v = (y+.5)/size
    const grit = hash(x,y)
    const i = y*width+x
    let r:number, g:number, b:number, depth:number
    if (rock) {
      const ring = Math.sin(Math.PI*v), lon = 2*Math.PI*u
      const px = -1.4*ring*Math.cos(lon), py = -.72*Math.cos(Math.PI*v), pz = ring*Math.sin(lon)
      const large = mineralNoise(px,py,pz,3), patch = mineralNoise(px,py,pz,12)
      const chips = mineralNoise(px+.035*large,py,pz,61)
      const pores = mineralNoise(px,py,pz,115)
      const band = 22*(py+.19*px+.16*pz)+large*4+patch*.9+.36*chips
      const seam = Math.abs(Math.sin(band))
      const vein = (1-smooth(seam,.035,.19))*smooth(large,.36,.70)
      const fissure = (1-smooth(seam,.04,.28))*(1-smooth(large,.27,.49))
      const pit = (1-smooth(.7*chips+.3*pores,.13,.38))*(.5+.5*patch)
      // Rose coralline crusts have a chalky growing edge; olive films settle
      // in darker patches. Use the same masks in the relief and colour maps.
      const growth = .44*large+.28*patch+.18*chips+.10*pores
      const crust = smooth(growth,.648,.694)
      const rim = smooth(growth,.63,.66)*(1-smooth(growth,.66,.70))
      const moss = 1-smooth(growth,.30,.45)
      const strata = 52*(large-.5)+50*(patch-.5)+35*(chips-.5)+30*(pores-.5)+26*(grit-.5)
        +14*Math.cos(band)+54*vein-64*fissure-77*pit+39*rim
      r = 162+strata+50*crust-35*moss
      g = 175+strata-75*crust-15*moss
      b = 182+strata-42*crust-83*moss
      depth = 126+52*(patch-.5)+72*(chips-.5)+54*(pores-.5)+22*(grit-.5)
        -81*pit-50*fissure+18*vein+34*crust+14*rim
    } else {
      const large = noise(u,v,5), patch = noise(u,v,19)
      // Offset grains within cells, with occasional pale shell or dark mineral chips.
      const cells = 78, cx = Math.floor(u*cells), cy = Math.floor(v*cells)
      const seed = hash(cx,cy)
      const dx = u*cells-cx-.25-.5*hash(cx+7,cy)
      const dy = v*cells-cy-.25-.5*hash(cx,cy+11)
      const radius = Math.hypot((dx+.32*dy)/(.12+.14*seed),dy/.20)
      const coarse=smooth(.66*large+.34*patch,.32,.72)
      const grain = 1-smooth(radius,.5+.28*coarse,.90+.46*coarse)
      const tone = 29*(large-.5)+21*(patch-.5)+(28+32*coarse)*(grit-.5)
      const mineral = seed<.21 ? -82 : seed>.73 ? 51 : -25
      r = 224+tone+grain*mineral
      g = 203+tone+grain*mineral
      b = 165+tone+grain*(mineral+(seed>.84 ? 12 : 0))
      depth = 104+(38+59*coarse)*grain+34*(grit-.5)+18*(patch-.5)
    }
    rgb[4*i] = r
    rgb[4*i+1] = g
    rgb[4*i+2] = b
    rgb[4*i+3] = 255
    relief[i] = depth
  }
  if (!rock) scatterShells(rgb,relief,size)
  const map = new T.DataTexture(new Uint8Array(rgb.buffer),width,size)
  const bumpMap = new T.DataTexture(new Uint8Array(relief.buffer),width,size,T.RedFormat)
  map.colorSpace = T.SRGBColorSpace
  for (const tex of [map,bumpMap]) {
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.magFilter = T.LinearFilter
    tex.minFilter = T.LinearMipmapLinearFilter
    tex.anisotropy = 4
    tex.generateMipmaps = true
    tex.needsUpdate = true
  }
  return new T.MeshStandardMaterial({map,bumpMap,bumpScale:rock ? 1.35 : .38,vertexColors:true,roughness:rock ? .76 : .94})
}

function stoneShape(seed: number, pebble: boolean) {
  const geo = new T.SphereGeometry(1,pebble ? 20 : 44,pebble ? 14 : 28)
  const pos = geo.getAttribute('position')
  const uv = geo.getAttribute('uv')
  const colors:number[] = []
  const slate = new T.Color(0xa5c2d3), ochre = new T.Color(0xe2b596), olive = new T.Color(0x96ac67)
  const color = new T.Color(), phase = seed*2.31
  for (let i=0; i<pos.count; i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
    // Shift the shared mineral map without splitting the seam or either pole.
    const v=uv.getY(i)
    uv.setXY(i,uv.getX(i)+seed*.381,v+.14*Math.sin(phase)*Math.sin(v*Math.PI))
    const lobe = Math.sin(3.1*x+1.8*z+phase)*Math.cos(3.6*z-2*y)+.5*Math.sin(6.5*y+2*x+phase)
    const band = 7*y+1.3*x-.72*z+.26*Math.sin(5*z+phase)
    const seam = (1-smooth(Math.abs(Math.sin(band+phase)),.04,.26))*smooth(1-y,0,.55)
    // A low shelf in the middle, a tilted outcrop on the left and a
    // weathered cleft on the right. Keep the feeding patches gently sloped.
    const wear=pebble ? 0 : (mineralNoise(x,y,z,5)-.5)*smooth(y,.67,.92)
    const cleft=!pebble && seed===3 ? Math.exp(-((x+.33*z+.38+.09*y)**2)*53)*smooth(y,.70,.91) : 0
    const radius = 1+.115*lobe-.049*seam+.064*wear-.021*cleft
    let profile = pebble ? y : 1.42*Math.max(0,y)**2-.42+.58*Math.min(0,y)
    if (!pebble) {
      if (seed===1) profile-=.28*smooth(y,.66,1)
      if (seed===2) profile+=.32*(x-.5*z)*smooth(y,.24,.91)
      profile+=.046*wear-.082*cleft
    }
    pos.setXYZ(i,x*radius+.074*y*z,profile*(.97+.13*lobe)+.075*x-.04*z,z*radius-.08*x*y)
    const warm = .39+.22*Math.cos(phase)+.27*Math.sin(band+.65*lobe)+.12*lobe
    color.copy(slate).lerp(ochre,warm)
    color.lerp(olive,.53*smooth(y,-.1,.8)*smooth(lobe,-.55,.8))
    if (pebble) color.multiplyScalar((.32+.18*seed)*(.72+.52*mineralNoise(x,y,z,7)))
    color.multiplyScalar((.76+.24*smooth(y,-.45,.65))*(1-.32*seam-.50*cleft+.24*wear))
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

// Small washed stones gather at the feet of outcrops and around holdfasts.
// Build them into the existing gravel mesh so picking and foot contact agree.
function shingle(sites:T.Vector3[]) {
  const stone=new T.SphereGeometry(1,7,4)
  const palette=[0x597071,0x978377,0xc59977,0xe8d3ac,0x85816e,0x46515a]
    .map(hex=>new T.Color(hex))
  const tint=new T.Color()
  return sites.map(({x,y,z},seed)=>{
    const geo=stone.clone()
    const pos=geo.getAttribute('position')
    const colors:number[]=[]
    const radius=.022+.078*hash(seed,86)**2
    const pigment=palette[Math.floor(hash(seed,41)*palette.length)]
    for (let i=0;i<pos.count;i++) {
      const u=pos.getX(i),v=pos.getY(i),w=pos.getZ(i)
      const grain=mineralNoise(u+seed,v,w,2)
      const r=radius*(.78+.42*grain)
      pos.setXYZ(i,r*(1.25*u+.18*v),r*(.55*v-.13*u),r*w)
      tint.copy(pigment).multiplyScalar((.45+.57*smooth(v,-.4,.65))*(.75+.48*grain))
      colors.push(tint.r,tint.g,tint.b)
    }
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    return geo.rotateY(6.28*hash(seed,43)).translate(x,y-.11*radius,z)
  })
}

function sandBed(rocks:T.Mesh[]) {
  const geo = new T.BoxGeometry(9,.32,5.5,80,8,50)
  const pos = geo.getAttribute('position'), normals = geo.getAttribute('normal'), uv = geo.getAttribute('uv')
  const colors:number[] = []
  const sites:T.Vector3[]=[]
  const beds = rocks.map(({position,scale,rotation}) => ({
    x:position.x,z:position.z,w:scale.x,d:scale.z,cos:Math.cos(rotation.y),sin:Math.sin(rotation.y),
  }))
  for (let i=0; i<pos.count; i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
    const phase = 5.8*z+.9*x+.8*Math.sin(1.7*x)
    const wave = Math.sin(phase)
    const patch = noise((x+5)/9,(z+3)/6,5)
    let rise = .036+.022*wave+.028*(patch-.5)
    let contact = 0, buried=false
    for (const [rootX,rootZ] of seaweedBeds) {
      const dx=(x-rootX+.06)/.36, dz=(z-rootZ)/.24
      const mound=Math.exp(-dx*dx-dz*dz)
      rise+=.075*mound
      contact=Math.max(contact,mound)
    }
    const edge = Math.abs(normals.getY(i))<.5
    if (edge) uv.setXY(i,(Math.abs(normals.getX(i))>.5 ? z : x)*.73,y*.73)
    else uv.setXY(i,x*.73+.085*Math.sin(z*2.3)+.14*patch,z*.73+.09*Math.sin(x*1.83)+.12*patch)
    for (const bed of beds) {
      const dx=x-bed.x, dz=z-bed.z
      const distance = Math.hypot((dx*bed.cos-dz*bed.sin)/bed.w,(dx*bed.sin+dz*bed.cos)/bed.d)
      contact = Math.max(contact,1-smooth(distance,.84,1.24))
      if (distance<.78) buried=true
      if (bed.w>.4) {
        const lee=smooth(x-bed.x,-1,.7)
        rise+=(.012+.037*lee)*Math.exp(-((distance-1.04)**2)*17)*(.4+.9*patch)
      }
      if (bed.w<.4 && distance<1.75) {
        rise+=.12*bed.w*(1-smooth(distance,.66,1.75))*(.6+.4*Math.sin(9*x+6*z))
      }
    }
    const wall=Math.min(4.5-Math.abs(x),2.75-Math.abs(z))
    if (y>.15) pos.setY(i,y+rise)
    if (normals.getY(i)>.5 && wall>.17 && !buried) {
      const pocket=smooth(contact,.015,.73)*(.13+.55*noise(x/9,z/6,16))
      if (hash(i,203)<pocket) {
        sites.push(new T.Vector3(x+.078*(hash(i,7)-.5),rise,z+.078*(hash(i,47)-.5)))
      }
    }
    const ripple = Math.sin(phase*2+.55*Math.sin(x*3+z*2)+patch*2)
    const ridge = (.065*wave+.115*ripple-.048*ripple*ripple)*(.35+.92*patch)
    // The exposed sand section shows fine layers of darker, compacted sediment.
    const layer = Math.sin(56*y+3*patch+.8*wave)
    const section = .44+.30*smooth(y,-.16,.15)+.105*layer+.17*(patch-.5)
    const shade = (1-.63*contact+.15*(patch-.5)+ridge*(1-contact))*(.59+.41*smooth(wall,0,.33))
    const value = edge ? section : shade
    colors.push(value*(.91+.13*patch),value*(.94+.06*patch),value*(.98-.18*patch))
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.computeVertexNormals()
  const floor = new T.Mesh(geo,reliefMaterial(false))
  floor.position.y = -.16
  return {floor,sites}
}

// Sample the same height field used by crawling feet. Bake the horizon
// around each patch of sand once, including the gaps between small pebbles.
export function shadeSand(floor:T.Mesh<T.BoxGeometry,T.MeshStandardMaterial>,heightAt:(x:number,z:number)=>number) {
  const {width,depth}=floor.geometry.parameters
  const density=48, cols=width*density, rows=depth*density
  const shade=new Uint8Array(cols*rows)
  const heights=new Float32Array(shade.length)
  for (let row=0;row<rows;row++) for (let col=0;col<cols;col++) {
    heights[row*cols+col]=heightAt((col+.5)/density-width/2,(row+.5)/density-depth/2)
  }
  const directions=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)])
  for (let row=0;row<rows;row++) for (let col=0;col<cols;col++) {
    const k=row*cols+col
    let shadow=0
    for (const [dx,dz] of directions) {
      let slope=0
      for (const radius of [1,2,5,12,19]) {
        const x=Math.round(col+radius*dx), z=Math.round(row+radius*dz)
        if (x<0 || x>=cols || z<0 || z>=rows) continue
        slope=Math.max(slope,(heights[z*cols+x]-heights[k])*density/radius)
      }
      shadow+=smooth(slope,.10,.94)
    }
    shade[k]=255*(1-Math.min(.95,shadow*.24))
  }
  const map=new T.DataTexture(shade,cols,rows,T.RedFormat)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  const uv=floor.geometry.getAttribute('uv').clone()
  const pos=floor.geometry.getAttribute('position')
  for (let i=0;i<pos.count;i++) uv.setXY(i,pos.getX(i)/width+.5,pos.getZ(i)/depth+.5)
  floor.geometry.setAttribute('uv1',uv)
  map.channel=1
  floor.material.aoMap=map
  // The small stones are below the shadow map's resolution. Use the same
  // horizon to soften the direct light in the crevices between them.
  const prior=floor.material.onBeforeCompile
  floor.material.onBeforeCompile=function(shader,renderer) {
    prior.call(this,shader,renderer)
    shader.fragmentShader=shader.fragmentShader.replace('#include <aomap_fragment>',`
      #include <aomap_fragment>
      reflectedLight.directDiffuse *= mix(.30,1.,ambientOcclusion);
    `)
  }
}

// Fluted valves half buried in the sand. Their ridges catch light at low
// angles, where the smaller shell fragments in the sand texture flatten out.
function shellFragments(floor:T.Mesh) {
  const sites=[[-2.68,1.89,.16,.34],[-2.56,1.91,.09,2.1],[-.43,2.13,.12,4.1],
    [1.49,2.08,.15,-.73],[2.92,1.66,.14,1.9],[2.84,1.78,.08,1.1]]
  const ray=new T.Raycaster(undefined,new T.Vector3(0,-1,0))
  floor.updateMatrixWorld()
  return sites.map(([x,z,size,yaw],index)=>{
    ray.ray.origin.set(x,2,z)
    const y=ray.intersectObject(floor,false)[0].point.y
    const shell=new T.PlaneGeometry(1,1,24,6)
    const {position,uv}=shell.attributes
    const colors:number[]=[]
    const coral=new T.Color(index%2 ? 0xd98c76 : 0xe7bb98)
    const ivory=new T.Color(0xfff3d4), tone=new T.Color()
    for (let i=0;i<position.count;i++) {
      const u=uv.getX(i),v=uv.getY(i),a=(u-.5)*1.93
      const flute=.5+.5*Math.cos(16*Math.PI*u)
      const r=.10+v*(.86+.04*flute)
      const arch=Math.sin(Math.PI*u)*Math.sin(Math.PI*v)
      const rise=(.32+.1*flute)*arch-.11+.05*v
      position.setXYZ(i,size*r*Math.sin(a),size*rise,size*(.48-r*Math.cos(a)))
      tone.copy(coral).lerp(ivory,v*.6+.35*flute).multiplyScalar(.63+.35*arch)
      colors.push(tone.r,tone.g,tone.b)
    }
    shell.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    shell.computeVertexNormals()
    return shell.rotateY(yaw).translate(x,y,z)
  })
}

export function createSubstrate(random: () => number) {
  const stone = reliefMaterial(true)
  const gravel = stone.clone()
  gravel.map = null
  gravel.bumpScale = 1.2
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
      const coating=(1-smooth(y,.045,.078+.12*pocket))*(.34+.34*pocket)
      pigment.fromBufferAttribute(colors,i).lerp(sediment,coating).multiplyScalar(.21+.79*smooth(y,.025,.26))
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
  const {floor,sites} = sandBed(rocks)
  // Use the same baked gravel triangles for rendering, food, picking and contact.
  const stones=rocks.slice(3).map(mesh=>{
    mesh.updateMatrix()
    return mesh.geometry.clone().applyMatrix4(mesh.matrix)
  })
  const gravelBed=new T.Mesh(mergeGeometries([...stones,...shingle(sites),...shellFragments(floor)]),gravel)
  return {floor,surfaces:[floor,centerRock,leftRock,rightRock,gravelBed],centerRock,leftRock,rightRock}
}
