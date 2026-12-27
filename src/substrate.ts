import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {seaweedBeds} from './seaweed.ts'
import {createShoreLife} from './shoreLife.ts'
import {indexTerrain,pickVisible} from './sightLines.ts'
import {halfWidth,halfDepth} from './tankDimensions.ts'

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
      // Short cross fractures meet the softer bedding planes. Warp them
      // with the same 3D minerals on either side of the texture seam.
      const joint = Math.abs(Math.sin(7*px-3*py+5*pz+3*large+patch+.17*chips))
      const split = (1-smooth(joint,.02,.13))*smooth(patch,.26,.68)
      const fissure = Math.max(split,(1-smooth(seam,.04,.28))*(1-smooth(large,.27,.49)))
      const pit = (1-smooth(.7*chips+.3*pores,.13,.38))*(.5+.5*patch)
      // Thin, broken coralline growth follows the pores in the rock. Leave
      // the cracks exposed and fade into an olive film on the darker faces.
      const growth = .44*large+.28*patch+.18*chips+.10*pores
      const crust = smooth(growth,.53,.73)*(.32+.68*pores)*(1-.85*fissure)
      const rim = (1-smooth(Math.abs(growth-.615),.005,.053))*chips
      const moss = 1-smooth(growth,.30,.54)
      const strata = 52*(large-.5)+57*(patch-.5)+64*(chips-.5)+54*(pores-.5)+39*(grit-.5)
        +14*Math.cos(band)+44*vein-80*fissure-82*pit+17*rim
      r = 160+strata+42*crust-28*moss
      g = 159+strata-66*crust-4*moss
      b = 149+strata-21*crust-46*moss
      depth = 132+51*(patch-.5)+73*(chips-.5)+67*(pores-.5)+30*(grit-.5)
        -78*pit-78*fissure+16*vein+21*crust+9*rim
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
      const mineral = seed<.29 ? -115 : seed>.73 ? 60 : -38
      r = 232+tone+grain*mineral
      g = 218+tone+grain*mineral
      b = 188+tone+grain*(mineral+(seed>.84 ? 12 : 0))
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
  const slate = new T.Color(0xa3b3c0), ochre = new T.Color(0xf5ccaf), olive = new T.Color(0xa6b074)
  const color = new T.Color(), phase = seed*2.31
  for (let i=0; i<pos.count; i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
    // Shift the shared mineral map without splitting the seam or either pole.
    const v=uv.getY(i)
    // Give the broad, exposed crowns more of the available texture.
    const shift = pebble ? .14*Math.sin(phase) : -.12
    uv.setXY(i,uv.getX(i)+seed*.381,v+shift*Math.sin(v*Math.PI))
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
    color.multiplyScalar((.76+.24*smooth(y,-.45,.65))*(1-.44*seam-.50*cleft+.54*wear))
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

// Exposed strata rise behind the crawl route and break into lower ledges
// on the sand. Each row is centre X/Z, half spans, height and bedding dip.
const ledges=[
  [-3.62,-1.98,.75,.61,.68,-.14],[-3.08,-2.27,.83,.39,.95,-.12],
  [-3.87,-1.36,.53,.49,.42,-.19],[-2.25,-2.28,.72,.37,.55,.13],
  [-1.48,-2.37,.61,.32,.42,-.16],[-.85,-2.31,.69,.35,.26,-.12],
  [.46,-2.46,.74,.24,.33,.14],[1.42,-2.43,.62,.26,.41,.10],
  [2.38,-2.45,.85,.25,.65,.19],[3.28,-2.37,.78,.32,.88,.13],
  [4.08,-2.14,.32,.50,1.06,-.14],[4.23,-1.45,.19,.53,.28,.12],
  [4.09,-.22,.32,.65,.33,-.12],[4.03,.58,.36,.48,.24,-.16],
  // The gaps between the three feeding rocks shelter lower colonies.
  [-1.57,-.21,.80,.57,.64,-.15],[-1.77,-.34,.47,.46,.88,.10],
  [-1.12,.15,.61,.39,.35,-.18],[-2.03,.23,.35,.36,.24,.16],
  [1.67,-.41,.68,.48,.48,.15],[2.02,-.07,.44,.47,.32,-.09],
  [1.39,.14,.41,.37,.22,.15],
  // Rubble fans at the near corners, stepping down towards the glass.
  [-3.89,1.17,.52,.56,.46,.14],[-3.52,1.74,.66,.53,.36,-.13],
  [-3.02,2.11,.49,.44,.23,-.07],[-2.53,2.36,.46,.29,.14,.05],
  [3.93,1.58,.45,.69,.43,.16],[3.59,2.02,.54,.47,.25,.15],
  [3.05,2.31,.54,.28,.18,-.07],[2.63,2.44,.32,.18,.13,.05],
  [-.55,1.91,.49,.35,.18,.13],[.04,2.19,.43,.29,.15,-.14],
  [.68,2.11,.41,.32,.26,-.14],[.98,2.21,.24,.19,.14,-.15],
  // A broken ridge at the back leaves a low, open channel in the middle.
  [-4.61,-2.66,.94,.72,1.85,-.17],[-4.53,-1.98,.68,.59,1.26,.13],
  [-5.17,-2.05,.53,.78,.78,-.23],[-4.34,-1.22,.66,.55,.61,-.18],
  [-3.51,-2.93,1.01,.53,1.24,-.14],[-2.27,-2.96,.92,.49,.81,-.17],
  [4.48,-2.73,.88,.71,1.35,.18],[4.77,-2.05,.70,.62,.91,.16],
  [5.1,-1.22,.46,.79,.48,-.16],[3.54,-2.99,.89,.46,.62,-.11],
]

function shoreRocks() {
  const positions:number[]=[], colors:number[]=[], uvs:number[]=[], indices:number[]=[]
  const slate=new T.Color(0x94a6ae), tan=new T.Color(0xe2b590), tint=new T.Color()
  const columns=22
  // Inset layers leave small dark recesses beneath the sunlit rims.
  const layers=[[.94,-.22],[1,.19],[.86,.29],[.94,.34],[.89,.54],[.73,.62],
    [.84,.68],[.78,.86],[.59,.95],[.30,.98],[0,1]]
  for (const [n,[cx,cz,w,d,h,dip]] of ledges.entries()) {
    const base=positions.length/3
    const angle=6.28*hash(n,45)
    for (const [row,[radius,level]] of layers.entries()) {
      for (let j=0;j<=columns;j++) {
        const a=2*Math.PI*j/columns
        const edge=.90+.07*Math.sin(3*a+angle)+.05*Math.cos(7*a-angle)+.08*hash(j%columns,n)
        const r=radius*edge
        const x=r*Math.cos(a), z=r*Math.sin(a)
        const chip=mineralNoise(x+n,level,z,5)-.5
        const rise=level+dip*x-.14*z+.10*chip+.028*Math.sin(12*x+angle)
        positions.push(cx+w*(x+.08*z),row===0 ? -.12 : h*rise,cz+d*z)
        uvs.push(j/columns+.17*n,.1+.84*(row/(layers.length-1))+.07*radius*chip)
        const cavity=row===2 || row===5
        tint.copy(slate).lerp(tan,.32+.28*Math.sin(angle)+.26*x)
        tint.multiplyScalar((.42+.7*smooth(level,0,.96))*(1+.62*chip)*(cavity ? .38 : 1))
        colors.push(tint.r,tint.g,tint.b)
        if (j===columns || row===layers.length-1) continue
        const k=base+row*(columns+1)+j, next=k+columns+1
        indices.push(k,next,k+1)
        if (row<layers.length-2) indices.push(k+1,next,next+1)
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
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
  const geo = new T.BoxGeometry(2*halfWidth,.32,2*halfDepth,80,8,50)
  const pos = geo.getAttribute('position'), normals = geo.getAttribute('normal'), uv = geo.getAttribute('uv')
  const colors:number[] = []
  const sites:T.Vector3[]=[], deposits:T.Vector3[]=[]
  const beds = rocks.map(({position,scale,rotation}) => ({
    x:position.x,z:position.z,w:scale.x,d:scale.z,cos:Math.cos(rotation.y),sin:Math.sin(rotation.y),
  }))
  for (let i=0; i<pos.count; i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
    const phase = 5.8*z+.9*x+.8*Math.sin(1.7*x)
    const wave = Math.sin(phase)
    const patch = noise((x+5)/9,(z+3)/6,5)
    let rise = .036+.022*wave+.028*(patch-.5)
    // Ripples collect on the exposed sand in front of the reef. Their lee
    // faces are steeper and darker than their gently sloping crests.
    const shoal=smooth(z,2.05,2.85)*(.55+.45*patch)
    const driftPhase=10.4*z+1.7*x+1.2*Math.sin(1.65*x+.8*z)+2*patch
    const driftWave=Math.sin(driftPhase)+.24*Math.sin(2*driftPhase)
    rise+=shoal*(.055+.036*driftWave)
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
      // Keep loose shingle off the sloped feeding surfaces at the rock edges.
      if (distance<(bed.w>.4 ? 1 : .78)) buried=true
      if (bed.w>.4) {
        const lee=smooth(x-bed.x,-1,.7)
        rise+=(.012+.037*lee)*Math.exp(-((distance-1.04)**2)*17)*(.4+.9*patch)
      }
      if (bed.w<.4 && distance<1.75) {
        rise+=.12*bed.w*(1-smooth(distance,.66,1.75))*(.6+.4*Math.sin(9*x+6*z))
      }
    }
    const wall=Math.min(halfWidth-Math.abs(x),halfDepth-Math.abs(z))
    if (y>.15) pos.setY(i,y+rise)
    if (normals.getY(i)>.5 && wall>.17 && !buried) {
      const drift=noise(x/9,z/6,16)
      const pocket=smooth(contact,.015,.73)*(.13+.55*drift)
      if (hash(i,203)<pocket) {
        sites.push(new T.Vector3(x+.078*(hash(i,7)-.5),rise,z+.078*(hash(i,47)-.5)))
      } else if (wall<.9 && hash(i,203)<pocket*1.55+.52*smooth(drift,.58,.95)) {
        deposits.push(new T.Vector3(x,rise,z))
      }
    }
    const ripple = Math.sin(phase*2+.55*Math.sin(x*3+z*2)+patch*2)
    const ridge = (.065*wave+.115*ripple-.048*ripple*ripple)*(.35+.92*patch)+shoal*.15*driftWave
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
  return {floor,sites:sites.concat(deposits)}
}

// Sample the same height field used by crawling feet. Bake the horizon
// around each patch of sand once, including the gaps between small pebbles.
export function shadeSand(floor:T.Mesh<T.BoxGeometry,T.MeshStandardMaterial>,heightAt:(x:number,z:number)=>number) {
  const {width,depth}=floor.geometry.parameters
  // Keep the bake cost fixed and sample at the centre of each texel.
  const cols=432, density=cols/width, rows=Math.round(depth*density)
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
  const sites=[[-2.68,2.81,.19,.34],[-2.50,2.87,.11,2.1],[-.73,2.52,.14,4.1],
    [1.49,2.65,.18,-.73],[3.76,2.94,.15,1.9],[3.63,2.98,.09,1.1]]
  const ray=new T.Raycaster(undefined,new T.Vector3(0,-1,0))
  floor.updateMatrixWorld()
  return sites.map(([x,z,size,yaw],index)=>{
    ray.ray.origin.set(x,2,z)
    const y=pickVisible(ray,[floor])!.point.y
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
    const x=(2*random()-1)*(halfWidth-.32), z=(2*random()-1)*(halfDepth-.24)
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
  const shelves=new T.Mesh(shoreRocks(),stone)
  shelves.castShadow=true
  const {floor,sites} = sandBed(rocks)
  indexTerrain(floor)
  indexTerrain(shelves)
  // Use the same baked gravel triangles for rendering, food, picking and contact.
  const stones=rocks.slice(3).map(mesh=>{
    mesh.updateMatrix()
    return mesh.geometry.clone().applyMatrix4(mesh.matrix)
  })
  const gravelBed=new T.Mesh(mergeGeometries([...stones,...shingle(sites),...shellFragments(floor)]),gravel)
  let sample=0
  const {colonies,reefs}=createShoreLife(shelves,()=>hash(sample++,79))
  indexTerrain(gravelBed)
  indexTerrain(colonies)
  const surfaces=[floor,centerRock,leftRock,rightRock,gravelBed,shelves,colonies]
  return {floor,surfaces,centerRock,leftRock,rightRock,reefs}
}
