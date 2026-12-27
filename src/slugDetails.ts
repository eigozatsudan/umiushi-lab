import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import type {Species} from './species.ts'
export {createMantleTexture} from './mantleSkin.ts'

// A lathe repeats its profile around the axis, including the seam. For merged
// plumes and fans restart at each branch, sharing all colours and morphs.
const distantIndices=new WeakMap<T.BufferGeometry,T.BufferAttribute>()
function simplifyLathe(geometry:T.BufferGeometry,part:T.LatheGeometry,step:number,rowStep=1) {
  const {points,segments}=part.parameters, rows=points.length
  const indices:number[]=[]
  for (let base=0;base<geometry.attributes.position.count;base+=(segments+1)*rows) {
    for (let column=0;column<segments;column+=step) {
      for (let row=0;row<rows-1;row+=rowStep) {
        const a=base+column*rows+row, b=base+Math.min(column+step,segments)*rows+row
        const next=Math.min(rowStep,rows-1-row)
        indices.push(a,b,a+next,b+next,a+next,b)
      }
    }
  }
  distantIndices.set(geometry,new T.Uint16BufferAttribute(indices,1))
}

export function createSpecimenDetail(slug:T.Group,body:T.BufferGeometry,distantIndex:T.BufferAttribute) {
  const fullIndex=body.index!
  const geometries=new Set<T.BufferGeometry>()
  const appendages:T.Mesh[]=[]
  slug.traverse(part=>{
    if (!(part instanceof T.Mesh)) return
    if (part.parent!==slug) appendages.push(part)
    if (distantIndices.has(part.geometry)) geometries.add(part.geometry)
  })
  const levels=Array.from(geometries,geometry=>({geometry,near:geometry.index!,far:distantIndices.get(geometry)!}))
  const bounds=new T.Sphere()
  let detailed=true, offscreen=false
  return (camera?:T.PerspectiveCamera,frustum?:T.Frustum)=>{
    // Keep the body's shadow even when only its shadow reaches the viewport.
    const outside=!!frustum && !frustum.intersectsSphere(bounds.set(slug.position,2.2*slug.scale.x))
    if (offscreen!==outside) {
      offscreen=outside
      for (const mesh of appendages) mesh.castShadow=!outside
    }
    // Project the 2.6-unit body length onto the view. Leave a gap between
    // thresholds so a small head lift cannot toggle the mesh every frame.
    const fraction=camera ? 1.3*slug.scale.x*camera.projectionMatrix.elements[5]/camera.position.distanceTo(slug.position) : Infinity
    const distant=frustum && fraction<(body.index===fullIndex ? .16 : .20)
    const index=distant ? distantIndex : fullIndex
    if (body.index!==index) body.setIndex(index)
    const close=!outside && fraction>(detailed ? .24 : .30)
    if (detailed===close) return
    detailed=close
    for (const {geometry,near,far} of levels) geometry.setIndex(close ? near : far)
  }
}

// Short, flattened oral lobes emerge from beneath the leading edge of the mantle.
export function createOralLobe(kind:'blue'|'anna'|'dancer'|'verconis',side:number) {
  const [base,edge]={
    blue:[0x377eba,0xb4e2ff],anna:[0x8ec5de,0xffefd9],
    dancer:[0xda6954,0xffd2ae],verconis:[0xd8b83a,0xffea90],
  }[kind].map(hex=>new T.Color(hex))
  const profile=[[.052,0],[.057,.23],[.045,.52],[.032,.79],[.018,.94],[.002,1]]
  const shape=new T.LatheGeometry(profile.map(([r,t])=>new T.Vector2(r,t)),16)
  const positions=shape.getAttribute('position'), colors:number[]=[]
  const color=new T.Color()
  const size=kind==='dancer' ? 1.17 : 1
  for (let i=0;i<positions.count;i++) {
    const t=positions.getY(i), x=positions.getX(i), z=positions.getZ(i)
    positions.setXYZ(i,size*(.214*t-.44*z),size*(-side*.62*x+.09*t*t-.065*t),size*side*(.128*t-.04*t*t+.9*z))
    color.copy(base).lerp(edge,.18+.82*T.MathUtils.smoothstep(t,.48,1))
    colors.push(color.r,color.g,color.b)
  }
  shape.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  shape.computeVertexNormals()
  return shape
}

export function createTentacle(length: number, radius: number, baseColor: number, tipColor: number) {
  const profile = [[1,0],[.94,.19],[.69,.46],[.45,.72],[.21,.91],[.025,1]]
  const shape = new T.LatheGeometry(profile.map(([r,t]) => new T.Vector2(r*radius,t*length)),14)
  const pos = shape.getAttribute('position'), colors: number[] = []
  const base = new T.Color(baseColor), tip = new T.Color(tipColor), color = new T.Color()
  for (let i=0; i<pos.count; i++) {
    const t = pos.getY(i)/length
    pos.setX(i,pos.getX(i)+.20*length*t*t)
    color.copy(base).lerp(tip,T.MathUtils.smoothstep(t,.55,.95))
    colors.push(color.r,color.g,color.b)
  }
  shape.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  shape.computeVertexNormals()
  return shape
}

export function createRhinophore(species: Exclude<Species,'leaf'> = 'blue') {
  if (species === 'dragon') return createTentacle(.16,.035,0xb6cbd1,0x54759b)
  if (species === 'exoptata') {
    const stalk = createTentacle(.48,.060,0xeb762f,0xffa445)
    const parts: T.BufferGeometry[] = [stalk]
    // Small papillae occupy staggered rows along the rear of the club.
    for (let row=0; row<7; row++) {
      const t = .25+row*.085
      for (let j=0; j<4; j++) {
        const a = Math.PI+(j-1.5)*.71+.18*(row%2)
        const papilla = new T.SphereGeometry(1,8,5)
        papilla.scale(.018,.026,.017)
        papilla.rotateZ(.4*Math.cos(a))
        const r = .055*(1-.65*t)
        papilla.translate(.096*t*t+r*Math.cos(a),.48*t,r*Math.sin(a))
        const colors: number[] = [], pigment = new T.Color(0xffb047)
        for (let k=0; k<papilla.getAttribute('position').count; k++) colors.push(pigment.r,pigment.g,pigment.b)
        papilla.setAttribute('color',new T.Float32BufferAttribute(colors,3))
        parts.push(papilla)
      }
    }
    const club = mergeGeometries(parts)!
    parts.forEach(part => part.dispose())
    return club
  }
  const pigments = {
    blue:[0x175abb,0xd74019,0xffad42], anna:[0xe5eddf,0xed6d12,0xffcc43],
    dancer:[0xc73735,0xdf4836,0xffcab8], verconis:[0x27519d,0x102d7a,0x377de8],
  }[species].map(hex => new T.Color(hex))
  const [sheath,stalk,edge] = pigments
  // A folded lip around the opening, then a narrow stalk inside the pocket.
  const profile = [[.105,-.051],[.100,.012],[.078,.046],[.071,.068],[.060,.071],
    [.052,.059],[.050,.028],[.043,.027],[.042,.077],[.038,.112],[.038,.14]]
  const firstPlate=profile.length
  const layerHeight = (t:number) => .145+.27*(1-(1-t)**1.24)
  const layers = species==='dancer' ? 14 : 11
  for (let i=0; i<layers; i++) {
    const t = i/layers
    const y = layerHeight(t)
    const spacing = layerHeight((i+1)/layers)-y
    const stalkRadius = .037+.019*Math.sin(Math.PI*t)-.014*t
    const lip = .009+.020*Math.sin(Math.PI*(t+.05))
    profile.push([stalkRadius,y],[stalkRadius+lip,y+spacing*.43],[stalkRadius+.18*lip,y+spacing*.68])
  }
  profile.push([.023,.418],[.019,.437],[.011,.445],[.001,.448])
  const shape = new T.LatheGeometry(profile.map(([r,y]) => new T.Vector2(r,y)),24)
  const pos = shape.getAttribute('position'), colors: number[] = []
  const color = new T.Color()
  for (let i=0; i<pos.count; i++) {
    const layer = i%profile.length, y = pos.getY(i), x = pos.getX(i)
    const crest = layer>=firstPlate && layer<firstPlate+layers*3 && (layer-firstPlate)%3===1
    const slope = T.MathUtils.smoothstep(y,.13,.18)
    // The lamellae thin out along a narrow, unbroken ridge at the front.
    const ridge=T.MathUtils.smoothstep(x/Math.hypot(x,pos.getZ(i)),.78,.99)*slope
    const angle=2*Math.PI*Math.floor(i/profile.length)/24
    const pleat=layer<7 ? .008*Math.sin(6*angle+.45*Math.sin(3*angle))-.31*x : 0
    const curve=.056*(y/.448)**2
    const arch=slope*(.42*x+Math.hypot(x,pos.getZ(i))*(-.18*Math.cos(2*angle)+.06*Math.sin(3*angle+15*y)))
    pos.setXYZ(i,x*(1-(crest ? .25 : 0)*ridge)+curve,y+arch+pleat,pos.getZ(i))
    color.copy(sheath).lerp(stalk,T.MathUtils.smoothstep(y,.061,.14))
    if (layer===3 || layer===4) color.lerp(edge,.34+.19*Math.sin(6*angle))
    if (layer>=5 && layer<=7) color.multiplyScalar(.38)
    if (layer>=firstPlate && !crest) color.multiplyScalar(.46+.5*ridge)
    color.lerp(edge,y>.416 ? .96 : crest ? .42+.45*slope*y/.448 : .25*ridge)
    if (crest) color.multiplyScalar(1.38)
    color.multiplyScalar(.58+.42*T.MathUtils.smoothstep(y,-.026,.064))
    colors.push(color.r,color.g,color.b)
  }
  shape.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  shape.computeVertexNormals()
  // Bend the stalk along a circular arc. Rotate the plate cross-sections
  // with its tangent so the two sides retain their thickness at full flex.
  const bentPositions:T.BufferAttribute[]=[], bentNormals:T.BufferAttribute[]=[]
  for (const [dx,dz] of [[.32,-.948],[.32,.948],[-1,0]]) {
    const bent=shape.clone()
    const vertices=bent.getAttribute('position') as T.BufferAttribute
    const curvature=dx<0 ? 2.65 : 1.96
    for (let i=0;i<pos.count;i++) {
      const h=pos.getY(i)-.11
      if (h<=0) continue
      const a=curvature*h, c=Math.cos(a), s=Math.sin(a)
      const x=pos.getX(i), z=pos.getZ(i), radial=x*dx+z*dz
      const shift=(1-c)*(1/curvature-radial)
      vertices.setXYZ(i,x+shift*dx,.11+s*(1/curvature-radial),z+shift*dz)
    }
    bent.computeVertexNormals()
    bentPositions.push(vertices)
    bentNormals.push(bent.getAttribute('normal') as T.BufferAttribute)
    bent.dispose()
  }
  shape.morphAttributes.position=bentPositions
  shape.morphAttributes.normal=bentNormals
  simplifyLathe(shape,shape,3)
  return shape
}

export function createGillPlume(stemColor = 0xe98337, tipColor = 0xffe7bd) {
  // Merge the stem and tapered leaflets into one draw per plume.
  const pieces:T.LatheGeometry[]=[]
  const up=new T.Vector3(0,1,0)
  const stemPigment = new T.Color(stemColor), tipPigment = new T.Color(tipColor)
  const color = new T.Color()
  function branch(start:T.Vector3,end:T.Vector3,radius:number,tipRadius:number,arch=0) {
    const axis=end.clone().sub(start)
    const length = axis.length()
    const part = new T.LatheGeometry([
      new T.Vector2(radius,0),new T.Vector2(radius*.97,length*.36),
      new T.Vector2(radius*.56+tipRadius*.36,length*.72),new T.Vector2(tipRadius,length),
    ],6)
    if (arch) part.scale(.62,1,1.32)
    part.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,axis.normalize()))
    const positions = part.getAttribute('position'), colors: number[] = []
    for (let i=0; i<positions.count; i++) {
      const along=[0,.36,.72,1][i%4]
      positions.setY(i,positions.getY(i)-arch*4*along*(1-along))
      const highlight=arch ? .06+.92*along**2 : .74*(start.y+along*length)
      color.copy(stemPigment).lerp(tipPigment,highlight)
      // A pale central rib and darker inner vanes remain visible in shadow.
      if (!arch) color.lerp(tipPigment,.38*Math.max(0,Math.cos(2*Math.PI*Math.floor(i/4)/6)))
      else color.multiplyScalar(.74+.26*along)
      color.multiplyScalar(.45+.78*T.MathUtils.smoothstep(start.y+along*length,0,.16))
      colors.push(color.r,color.g,color.b)
    }
    part.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    if (arch) part.computeVertexNormals()
    part.translate(start.x,start.y,start.z)
    pieces.push(part)
  }
  const stem=(t:number)=>new T.Vector3(.23*t*t+.035*t,.55*t-.14*t*t,.031*Math.sin(Math.PI*t))
  for (let i=0;i<6;i++) {
    const t=i/6
    branch(stem(t),stem(t+1/6),.033-.028*t,.033-.028*(t+1/6))
  }
  // Stagger the two vanes. The lower leaflets cup the stem while the
  // tips bend outwards, exposing little pale pinnules along each edge.
  for(let i=1;i<=10;i++){
    for(const side of [-1,1]){
      const t=.086*i+.016*side, root=stem(t)
      const spread=.123*Math.sin(Math.PI*t)**.64*(1+.12*Math.sin(36*t+side))
      const arch=.022+.008*Math.sin(13*t+side)
      const end=root.clone().add(new T.Vector3(.025+.065*t*t+.019*side,.112-.046*t,side*spread))
      branch(root,end,.019,.002,arch)
      for (const f of [.38,.69]) {
        const mid=root.clone().lerp(end,f)
        mid.y-=arch*4*f*(1-f)
        branch(mid,mid.clone().add(new T.Vector3(.026*t,.047,side*spread*(.38-f*.21))),.009,.001,.006)
      }
    }
  }
  const geometry=mergeGeometries(pieces)!
  pieces.forEach(piece=>piece.dispose())
  // Bend all connected branchlets in the same local space. The root stays
  // fixed as the thin tips curl in and the two vanes fold towards the rib.
  const folded=geometry.clone()
  const pos=folded.getAttribute('position')
  for (let i=0;i<pos.count;i++) {
    const x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i)
    const t=T.MathUtils.clamp(y/.4,0,1)
    const bend=.46*t*t
    const rib=.031*Math.sin(Math.PI*t)
    const vane=z-rib
    pos.setXYZ(i,x*Math.cos(bend)-y*Math.sin(bend),
      x*Math.sin(bend)+y*Math.cos(bend)+.36*Math.abs(vane)*t,
      rib+vane*(1-.46*t))
  }
  folded.computeVertexNormals()
  geometry.morphAttributes.position=[pos]
  geometry.morphAttributes.normal=[folded.getAttribute('normal')]
  folded.dispose()
  simplifyLathe(geometry,pieces[0],2,2)
  return geometry
}

export function createCerataFan(surface: boolean, side: number, size: number, row: number) {
  const count=surface ? 9-row : 5
  const pieces:T.LatheGeometry[]=[]
  const color=new T.Color()
  const basePigment = new T.Color(surface ? 0xb9dfed : 0xe7b7ec)
  const middle = new T.Color(surface ? 0x2a7fbf : 0xfa743e)
  const band = new T.Color(surface ? 0x0b48a7 : 0x7c349f)
  const tip = new T.Color(surface ? 0x091e5b : 0xfff4e2)
  const glint = new T.Color(surface ? 0x4ce5ff : 0xffdfad)
  const profile=surface
    ? [[.021,0],[.035,.13],[.039,.32],[.037,.48],[.030,.61],[.026,.71],[.019,.82],[.011,.92],[.001,1]]
    : [[.026,0],[.037,.15],[.046,.34],[.047,.5],[.044,.61],[.036,.70],[.026,.81],[.020,.91],[.011,.975],[.001,1]]
  const up=new T.Vector3(0,1,0)
  const phase=row*2.4+side*.8
  const opening=(surface ? 1.6 : .85)*(1+.21*Math.sin(phase))
  for(let i=0;i<count;i++){
    const spread=i/(count-1)-.5
    const tilt=Math.sin(phase+2.6*i)
    const bend=Math.cos(phase+1.8*i)
    const length=size*(1-.55*Math.abs(spread))*(1+.15*tilt)
    const bandStart=(surface ? .37 : .53)+.048*bend, tipStart=.76+.045*tilt
    const shape=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y*length)),12)
    const positions=shape.getAttribute('position'), colors:number[]=[]
    for(let j=0;j<positions.count;j++){
      const t=positions.getY(j)/length
      const azimuth = 2*Math.PI*Math.floor(j/profile.length)/12
      // A sinuous core, pale flanks and a narrow luminous band just below
      // the coloured tip. Keep the lower half of neighbouring fingers distinct.
      const core=Math.cos(azimuth+.38*Math.sin(7*t+i))**4
      const veil=Math.sin(Math.PI*t)
      color.copy(basePigment).lerp(middle,(.28+.72*core)*veil)
      color.lerp(band,T.MathUtils.smoothstep(t,bandStart,bandStart+.13))
      const line=surface ? .61+.035*bend : bandStart-.02
      color.lerp(glint,(.36+.42*core)*Math.exp(-(((t-line)/.055)**2)))
      color.lerp(tip,T.MathUtils.smoothstep(t,tipStart,tipStart+.095))
      color.multiplyScalar(.42+.58*T.MathUtils.smoothstep(t,.02,.46))
      const arc = length*t*t
      const hook=.055*length*veil*t*Math.sin(5*t+phase+i)
      positions.setX(j,positions.getX(j)-arc*((surface ? .09 : .23)+.13*bend)+hook)
      positions.setZ(j,positions.getZ(j)+side*((surface ? .12 : .07)*arc*tilt+hook))
      colors.push(color.r,color.g,color.b)
    }
    shape.computeVertexNormals()
    shape.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    const direction=new T.Vector3(spread*opening-.16+.08*bend,
      surface ? .07+.11*tilt : 1,side*(surface ? 1 : .38+spread*.35+.13*tilt)).normalize()
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,direction))
    shape.translate(spread*.13,0,0)
    // Bend each finger from its own base. Glaucus trails in the current,
    // while Coryphellina draws the tips up towards the dorsal midline.
    const curled = shape.clone()
    const point = new T.Vector3(), axis = new T.Vector3()
    const rotation = new T.Quaternion()
    const curledTip = surface
      ? new T.Vector3(.45*spread-.42+.09*bend,.47+.12*tilt,side).normalize()
      : new T.Vector3(.56*spread-.23+.12*bend,1,side*(.052+.09*tilt)).normalize()
    const base = new T.Vector3(spread*.13,0,0)
    const bent = curled.getAttribute('position')
    for (let j=0; j<positions.count; j++) {
      point.fromBufferAttribute(positions,j).sub(base)
      const t = profile[j%profile.length][1]
      axis.lerpVectors(direction,curledTip,t*t).normalize()
      rotation.setFromUnitVectors(direction,axis)
      point.applyQuaternion(rotation).add(base)
      bent.setXYZ(j,point.x,point.y,point.z)
    }
    curled.computeVertexNormals()
    shape.morphAttributes.position = [bent]
    shape.morphAttributes.normal = [curled.getAttribute('normal')]
    curled.dispose()
    pieces.push(shape)
  }
  const fan=mergeGeometries(pieces)!
  pieces.forEach(piece=>piece.dispose())
  simplifyLathe(fan,pieces[0],2)
  return fan
}
