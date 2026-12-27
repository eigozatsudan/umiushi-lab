import * as T from 'three'
import {footprintPlanes} from './ground.ts'

const pigments = {
  kelp:[0x243820,0xb3cf54],
  ribbon:[0x0e3d3c,0x81ba7b],
  red:[0x621a37,0xeb714e],
  amber:[0x593316,0xdab34a],
}
type Frond = keyof typeof pigments

// Root X/Z, height, form and horizontal spread. Narrow ribbon beds occupy
// the strip between the back glass and the animals' circuit.
export const seaweedBeds:[number,number,number,Frond,number,number][] = [
  [-5.38,-1.61,1.60,'kelp',.75,.72],[-1.88,-2.36,1.32,'red',.85,.7],
  [3.54,-2.42,1.94,'kelp',.90,.49],[4.23,-1.20,.82,'red',.64,.79],
  [-5.04,.96,.96,'kelp',1,1],[1.36,-.58,1.26,'amber',1,1],
  [-3.62,-2.01,1.95,'kelp',1,1],
  [-1.28,-3.07,1.62,'ribbon',1,.46],[2.56,-3.10,2.25,'ribbon',.73,.38],
  [5.22,-3.06,1.02,'ribbon',.55,.45],[-5.30,-2.87,1.28,'red',.75,.55],
  // Stagger the taller plants behind the rocks, keeping the middle open.
  [-2.42,-3.03,1.36,'amber',.82,.58],[-.87,-2.48,.92,'kelp',1.14,.50],
  [.78,-3.14,1.45,'kelp',.88,.44],[1.18,-2.58,1.02,'red',.91,.32],
  [5.31,-.16,1.58,'ribbon',.55,.75],[5.14,.66,1.05,'kelp',.85,1],
  // Low clusters frame the front corners without screening the feeding rocks.
  [-5.12,2.26,.72,'amber',.84,.92],[-4.61,2.62,.53,'red',1.15,1],
  [-3.19,2.11,.57,'kelp',1.15,1],[5.03,2.12,.74,'red',1,1],
  [4.43,2.63,.52,'ribbon',1,.92],
]

function bladeTexture() {
  const width = 128, height = 256
  const pixels = new Uint8ClampedArray(width*height*4)
  for (let y=0; y<height; y++) {
    const t = y/(height-1)
    for (let x=0; x<width; x++) {
      const side = x/(width-1)*2-1
      const rib = Math.exp(-side*side*390)
      const fibres = Math.sin(83*side+3*Math.sin(10*t+side))
      const fleck = Math.sin(53*t+5*side)*Math.sin(21*side-16*t)
      const vein = Math.abs(Math.sin(55*t-4*Math.abs(side)+.62*Math.sin(21*t+side)))
      const branching = (1-T.MathUtils.smoothstep(vein,.03,.26))*(1-Math.abs(side))
      const edge = T.MathUtils.smoothstep(Math.abs(side),.81,1)
      const spores = smoothCluster(side,t)
      const tone = 202+38*rib+7*fibres+14*fleck+23*branching+32*edge
      const i = 4*(y*width+x)
      pixels[i] = tone+12*rib+12*edge+39*spores
      pixels[i+1] = tone-60*spores
      pixels[i+2] = tone-30*edge-85*spores
      pixels[i+3] = 255
    }
  }
  const texture = new T.DataTexture(new Uint8Array(pixels.buffer),width,height)
  texture.colorSpace = T.SRGBColorSpace
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

function smoothCluster(side:number,t:number) {
  const patch=Math.sin(19*side+27*t)*Math.cos(32*t-3*side)
  const grain=Math.sin(89*side+6*Math.sin(32*t))*Math.cos(184*t)
  return T.MathUtils.smoothstep(patch+.68*grain,1.03,1.43)
}

function createClump(height:number, form:Frond, spreadX:number, spreadZ:number,
  random:()=>number, rootHeight:(x:number,z:number)=>number) {
  const branched = form==='amber' || form==='red'
  const ribbon = form==='ribbon'
  const positions: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = []
  const distant:number[]=[]
  const [dark,light] = pigments[form].map(hex=>new T.Color(hex))
  const pigment = new T.Color()
  // Small pear-shaped floats share the stipe's mesh and current poses.
  function airBladder(base:T.Vector3,angle:number,radius:number) {
    const start=positions.length/3
    for (let i=0;i<=5;i++) {
      const t=i/5, r=radius*(.06+Math.sin(Math.PI*t)*(.6+.8*t))
      pigment.copy(dark).lerp(light,.16+.84*t)
      for (let j=0;j<7;j++) {
        const a=j*2*Math.PI/7
        positions.push(base.x+radius*t*1.55*Math.cos(angle)+r*Math.cos(a),
          base.y+radius*t*2.7,base.z+radius*t*1.55*Math.sin(angle)+r*Math.sin(a))
        colors.push(pigment.r,pigment.g,pigment.b)
        uvs.push(.5+.4*Math.cos(a),t)
        if (i===5) continue
        const k=start+i*7+j, next=start+i*7+(j+1)%7
        indices.push(k,k+7,next,next,k+7,next+7)
        distant.push(k,k+7,next,next,k+7,next+7)
      }
    }
  }

  function blade(base:T.Vector3,angle:number,length:number,reach:number,width:number,young=false) {
    const phase = young ? angle : random()*2*Math.PI
    const twist = young ? 1.4*Math.sin(angle) : (random()-.5)*1.9
    const tint = young ? .19 : random()*.25
    const wear=young ? 0 : T.MathUtils.smoothstep(Math.cos(phase),-.2,.95)
    const droop=(ribbon ? .065 : .115)*(.72+.28*Math.sin(phase))
    const rows = young ? 12 : branched ? 9 : 38, cols = 6
    const start = positions.length/3
    for (let row=0; row<=rows; row++) {
      const t = row/rows
      const arc = reach*(.25*t+.75*t*t)
      // The last third bends out of the plane of the blade. Ease the folds
      // into the tip so the low-detail silhouette follows the same curve.
      const tip=Math.max(0,(t-.68)/.32)**2
      const rise = young ? Math.sin(1.95*t) : t-droop*tip
      const wobble = length*(ribbon ? .14 : .085)*t*Math.sin((ribbon ? 7 : 5)*t+phase)
      const cx = base.x+Math.cos(angle)*arc-Math.sin(angle)*wobble
      const cz = base.z+Math.sin(angle)*arc+Math.cos(angle)*wobble
      const yaw = angle+twist*(t+.68*tip)+.28*Math.sin(5*t+phase)
      const taper = Math.sin(Math.PI*t**(ribbon ? .8 : 1.24))
      const spread = width*(.025+.975*taper**(ribbon ? .44 : .62))*(1-.26*tip)
      for (let col=0; col<=cols; col++) {
        const side = 2*col/cols-1
        const ripple = (1-.65*tip)*Math.sin((young || branched ? 8 : 19)*t+phase+side*1.8)
        const frill = (1-tip)*Math.sin((young || branched ? 14 : 36)*t+phase+3*side)
        const lobes = form==='red' ? .31*Math.sin(18*t+phase) : .055*frill
        const notch = Math.max(0,Math.sin(57*t+phase*8))**8*Math.max(0,Math.sin(phase+side*2+t*6))
        const span = side*spread*(1+.11*ripple+lobes-.18*notch*side**4)
        const fold = spread*(.27*(1-side*side)+.085*(col===3 ? 1 : 0)+side*side*(.31*ripple+.13*frill))
        positions.push(cx-Math.sin(yaw)*span+Math.cos(yaw)*fold,
          base.y+length*rise+.18*span*Math.sin(yaw-angle),cz+Math.cos(yaw)*span+Math.sin(yaw)*fold)
        const tone = .04+tint+.52*t+.21*Math.abs(side)**3+.06*ripple
        pigment.copy(dark).lerp(light,tone).multiplyScalar(.52+.56*T.MathUtils.smoothstep(t,0,.42))
        const age=wear*T.MathUtils.smoothstep(t+.055*ripple,.61,1)
        pigment.r+=age*.24
        pigment.g*=1-age*.57
        pigment.b*=1-age*.68
        colors.push(pigment.r,pigment.g,pigment.b)
        uvs.push(col/cols,t)
        if (row<rows && col<cols) {
          const a = start+row*(cols+1)+col, b = a+cols+1
          indices.push(a,a+1,b,a+1,b+1,b)
        }
      }
    }
    // Reuse the same vertices and current poses at distance. Keep the midrib
    // and both margins, reducing tessellation between them.
    const step=branched || young ? 3 : 2
    for (let row=0;row<rows;row+=step) for (let col=0;col<cols;col+=3) {
      const a=start+row*(cols+1)+col, b=a+step*(cols+1)
      distant.push(a,a+3,b,a+3,b+3,b)
    }
  }

  const base = new T.Vector3()
  const stemsPerClump = branched ? 6 : ribbon ? 16 : 9
  const count = height<.8 ? Math.round(stemsPerClump*2/3) : stemsPerClump
  const stems: number[] = []
  for (let n=0; n<count; n++) {
    stems.push(positions.length/3)
    const angle = n*2.4+random()*.65, size = height*(.50+.50*random())
    const dx = Math.cos(angle), dz = Math.sin(angle)
    const reach = (.19+.18*random())*size
    if (!branched) {
      const basal = !ribbon && n%3===2
      const radius = ribbon ? .08+.12*size : basal ? .14 : .06
      base.set(dx*radius,0,dz*radius)
      const width=size*(.075+.052*random())
      blade(base,angle,size*(basal ? .31 : 1),reach*(basal ? .85 : 1),ribbon ? .34*width : width)
      continue
    }
    // Each pair of lateral blades grows from the same curved stipe.
    const joints = 9, facets = 5, start = positions.length/3
    for (let k=0; k<=joints; k++) {
      const t = k/joints, radius = (.013-.008*t)*size
      base.set(dx*(.035+reach*t*t),size*t,dz*(.035+reach*t*t))
      for (let j=0; j<facets; j++) {
        const a = j*2*Math.PI/facets
        positions.push(base.x+radius*Math.cos(a),base.y,base.z+radius*Math.sin(a))
        colors.push(dark.r,dark.g,dark.b)
        uvs.push(.5,t)
        if (k<joints) {
          const i = start+k*facets+j, next = start+k*facets+(j+1)%facets
          indices.push(i,i+facets,next,next,i+facets,next+facets)
          distant.push(i,i+facets,next,next,i+facets,next+facets)
        }
      }
    }
    for (let k=2; k<=joints; k++) {
      const t = k/joints
      base.set(dx*(.035+reach*t*t),size*t,dz*(.035+reach*t*t))
      const len = size*(.09+.17*Math.sin(Math.PI*t))*(.8+.3*random())
      if (form==='amber' && (k+n)%3===0) airBladder(base,angle+2.8,.032*size)
      for (const side of [-1,1]) {
        blade(base,angle+side*(.95+.32*random()),len,len*(.82+.42*random()),len*(form==='red' ? .36 : .23))
      }
    }
    base.set(dx*.035,0,dz*.035)
    blade(base,angle+.32,.17*size,.24*size,.042*size)
  }
  // Short fans fill the gaps under the canopy. Keep the taller fronds' random
  // stream independent of the number of new shoots and anchor each separately.
  const shoots=height<1 ? 9 : 14
  for (let n=0;n<shoots;n++) {
    stems.push(positions.length/3)
    const angle=n*2.4+height
    const length=height*(.14+.21*(.5+.5*Math.sin(angle*3.2)))
    const reach=height*(.115+.045*Math.cos(angle*1.7))
    base.set(.037*Math.cos(angle),0,.037*Math.sin(angle))
    blade(base,angle,length,reach,length*(ribbon ? .125 : .25),true)
  }
  const geometry = new T.BufferGeometry()
  const rest = new T.Float32BufferAttribute(positions,3)
  geometry.setAttribute('position',rest)
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geometry.setIndex(indices)
  for (let i=0; i<rest.count; i++) {
    rest.setX(i,rest.getX(i)*spreadX)
    rest.setZ(i,rest.getZ(i)*spreadZ)
  }
  geometry.computeVertexNormals()
  // Precompute two current poses. Stipes and blades share the same displacement
  // at their junctions, with a phase lag and greater travel towards the tips.
  geometry.morphAttributes.position = []
  geometry.morphAttributes.normal = []
  const restNormals = geometry.getAttribute('normal')
  for (const phase of [0,Math.PI/2]) {
    const bent = rest.clone()
    for (let i=0; i<rest.count; i++) {
      const t = rest.getY(i)/height, x = rest.getX(i), z = rest.getZ(i)
      // Lag the free ends without separating any branches from their stipe.
      const tipLag=branched ? 0 : .78*T.MathUtils.smoothstep(uvs[2*i+1],.58,1)
      const wave = phase-(ribbon ? 4.2 : 2.7)*t+1.25*x+.95*z-tipLag
      const sway = height*.105*t*t
      bent.setXYZ(i,x+spreadX*sway*Math.sin(wave),rest.getY(i)-.16*sway*Math.cos(wave),z+.52*spreadZ*sway*Math.sin(wave+.8))
    }
    const pose = new T.BufferGeometry()
    pose.setIndex(geometry.index)
    pose.setAttribute('position',bent)
    pose.computeVertexNormals()
    const normals = pose.getAttribute('normal')
    for (let i=0; i<rest.count; i++) {
      bent.setXYZ(i,bent.getX(i)-rest.getX(i),bent.getY(i)-rest.getY(i),bent.getZ(i)-rest.getZ(i))
      normals.setXYZ(i,normals.getX(i)-restNormals.getX(i),normals.getY(i)-restNormals.getY(i),normals.getZ(i)-restNormals.getZ(i))
    }
    geometry.morphAttributes.position.push(bent)
    geometry.morphAttributes.normal.push(normals)
  }
  geometry.morphTargetsRelative = true
  // Translate each stem and all its branches together after baking the sway.
  stems.push(rest.count)
  for (let n=0; n<stems.length-1; n++) {
    let y=Infinity
    const roots=branched && n<count ? 5 : 7
    for (let i=stems[n]; i<stems[n]+roots; i++) {
      y=Math.min(y,rootHeight(rest.getX(i),rest.getZ(i))-rest.getY(i))
    }
    for (let i=stems[n]; i<stems[n+1]; i++) rest.setY(i,rest.getY(i)+y)
  }

  // The two signed morph weights trace an ellipse about each rest vertex.
  const bounds = new T.Box3()
  const [a,b] = geometry.morphAttributes.position
  const point = new T.Vector3(), extent = new T.Vector3()
  for (let i=0; i<rest.count; i++) {
    extent.set(Math.hypot(a.getX(i),b.getX(i)),Math.hypot(a.getY(i),b.getY(i)),Math.hypot(a.getZ(i),b.getZ(i)))
    bounds.expandByPoint(point.fromBufferAttribute(rest,i).sub(extent))
    bounds.expandByPoint(point.fromBufferAttribute(rest,i).add(extent))
  }
  geometry.boundingBox=bounds
  geometry.boundingSphere=bounds.getBoundingSphere(new T.Sphere())
  return {geometry,near:geometry.index!,far:new T.Uint16BufferAttribute(distant,1)}
}

export function createSeaweed(surfaceAt:(x:number,z:number)=>number, random: () => number) {
  const group = new T.Group()
  const material = new T.MeshStandardMaterial({
    map:bladeTexture(), vertexColors:true, roughness:.58, side:T.DoubleSide,
  })
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_physical_pars_fragment>',`
      #include <lights_physical_pars_fragment>
      void lightBlade(IncidentLight light, vec3 position, vec3 normal, vec3 viewDir,
          vec3 coatNormal, PhysicalMaterial blade, inout ReflectedLight result) {
        RE_Direct_Physical(light,position,normal,viewDir,coatNormal,blade,result);
        float across = abs(2.0*vMapUv.x-1.0);
        float tip = smoothstep(.52,1.0,vMapUv.y);
        float thin = mix(smoothstep(.09,.93,across),1.0,.76*tip);
        float backlight = saturate(.16-.84*dot(normal,light.direction));
        vec3 through = mix(blade.diffuseColor,sqrt(blade.diffuseColor),.28*thin);
        result.directDiffuse += light.color*through*vec3(1.0,.95,.62)*(.09+.74*thin)*backlight;
      }
      #undef RE_Direct
      #define RE_Direct lightBlade
    `)
  }
  const clumps = seaweedBeds.map(([x,z,height,form,spreadX,spreadZ]) => {
    const rootHeight=(dx:number,dz:number)=>surfaceAt(x+dx,z+dz)-.008
    const {geometry,near,far}=createClump(height,form,spreadX,spreadZ,random,rootHeight)
    const mesh = new T.Mesh(geometry,material)
    mesh.position.set(x,0,z)
    group.add(mesh)
    const bounds=geometry.boundingSphere!.clone().translate(mesh.position)
    const lag=form==='ribbon' ? .13 : form==='kelp' ? .44 : .68
    return {mesh,near,far,bounds,height,phase:.62*x+.40*z-lag*height,lag}
  })
  const frustum=new T.Frustum(), viewProjection=new T.Matrix4()
  function setDetail(camera:T.PerspectiveCamera) {
    // Plants outside the view still cast shadows. Keep their cheaper mesh
    // even when the tracking camera passes close behind them.
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const scale=.5*camera.projectionMatrix.elements[5]
    for (const {mesh,near,far,bounds,height} of clumps) {
      const fraction=scale*height/camera.position.distanceTo(bounds.center)
      if (fraction<.28 || !frustum.intersectsSphere(bounds)) mesh.geometry.setIndex(far)
      else if (fraction>.34) mesh.geometry.setIndex(near)
    }
    return frustum
  }
  let elapsed = 0
  function advance(seconds: number) {
    elapsed += seconds
    const tide = elapsed*.82+.22*Math.sin(elapsed*.38)
    for (const {mesh,phase,lag} of clumps) {
      const angle=tide+phase+(.66-lag)*Math.sin(1.7*tide+phase)
      mesh.morphTargetInfluences![0] = Math.cos(angle)
      mesh.morphTargetInfluences![1] = Math.sin(angle)
    }
  }
  advance(0)
  return {group,advance,setDetail,canopies:clumps.map(({mesh})=>footprintPlanes(mesh))}
}
