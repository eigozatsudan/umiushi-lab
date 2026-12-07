import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import type {Species} from './species.ts'
export {createMantleTexture} from './mantleSkin.ts'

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
    blue:[0x3b79ad,0xd17632,0xffcb74], anna:[0x80b6cc,0xe99b29,0xffdc7b],
    dancer:[0xb34446,0xde7762,0xffd8c2], verconis:[0x2868a6,0x163e85,0x5589c3],
  }[species].map(hex => new T.Color(hex))
  const [sheath,stalk,edge] = pigments
  const profile = [[.092,-.018],[.075,.018],[.056,.042],[.042,.076],[.036,.112],[.038,.14]]
  const layerHeight = (t:number) => .145+.27*(1-(1-t)**1.24)
  const layers = species==='dancer' ? 14 : 11
  for (let i=0; i<layers; i++) {
    const t = i/layers
    const y = layerHeight(t)
    const spacing = layerHeight((i+1)/layers)-y
    const stalkRadius = .037+.019*Math.sin(Math.PI*t)-.014*t
    const lip = .004+.014*Math.sin(Math.PI*(t+.05))
    profile.push([stalkRadius,y],[stalkRadius+lip,y+spacing*.35],[stalkRadius+.25*lip,y+spacing*.74])
  }
  profile.push([.022,.419],[.002,.443])
  const shape = new T.LatheGeometry(profile.map(([r,y]) => new T.Vector2(r,y)),24)
  const pos = shape.getAttribute('position'), colors: number[] = []
  const color = new T.Color()
  for (let i=0; i<pos.count; i++) {
    const layer = i%profile.length, y = pos.getY(i), x = pos.getX(i)
    const crest = layer>=6 && (layer-6)%3===1
    const slope = T.MathUtils.smoothstep(y,.13,.18)
    pos.setXYZ(i,x+.075*(y/.443)**2,y+.43*x*slope,pos.getZ(i))
    color.copy(sheath).lerp(stalk,T.MathUtils.smoothstep(y,.024,.15))
    color.lerp(edge,y>.416 ? .64 : crest ? .28 : .03)
    colors.push(color.r,color.g,color.b)
  }
  shape.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  shape.computeVertexNormals()
  return shape
}

export function createGillPlume(stemColor = 0xe98337, tipColor = 0xffe7bd) {
  // Merge the stem and tapered leaflets into one draw per plume.
  const pieces:T.BufferGeometry[]=[]
  const up=new T.Vector3(0,1,0)
  const stemPigment = new T.Color(stemColor), tipPigment = new T.Color(tipColor)
  const color = new T.Color()
  function branch(start:T.Vector3,end:T.Vector3,radius:number) {
    const axis=end.clone().sub(start)
    const length = axis.length()
    const part = new T.LatheGeometry([
      new T.Vector2(radius,0),new T.Vector2(radius*.93,length*.36),
      new T.Vector2(radius*.62,length*.72),new T.Vector2(radius*.05,length),
    ],6)
    if (radius < .016) part.scale(.70,1,1.45)
    const positions = part.getAttribute('position'), colors: number[] = []
    for (let i=0; i<positions.count; i++) {
      const along = positions.getY(i)/length
      color.copy(stemPigment).lerp(tipPigment, radius < .016 ? .24+.70*along : .12)
      colors.push(color.r,color.g,color.b)
    }
    part.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    part.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,axis.normalize()))
    part.translate(start.x,start.y,start.z)
    pieces.push(part)
  }
  const stem=(t:number)=>new T.Vector3(.25*t*t,.39*t-.04*t*t,.025*Math.sin(Math.PI*t))
  branch(stem(0),stem(.5),.024)
  branch(stem(.5),stem(1),.017)
  for(let i=1;i<=8;i++){
    const t=i/10, root=stem(t)
    const spread=.105*Math.sin(Math.PI*t)**.65
    for(const side of [-1,1]){
      const end = root.clone().add(new T.Vector3(.047,.066,side*spread))
      branch(root,end,.014)
      const mid = root.clone().lerp(end,.52)
      branch(mid,mid.clone().add(new T.Vector3(.014,.034,side*spread*.32)),.007)
    }
  }
  const geometry=mergeGeometries(pieces)!
  pieces.forEach(piece=>piece.dispose())
  return geometry
}

export function createCerataFan(surface: boolean, side: number, size: number, row: number) {
  const count=surface?9:5
  const pieces:T.BufferGeometry[]=[]
  const color=new T.Color()
  const basePigment = new T.Color(surface ? 0xa4bfcd : 0xcf9ac4)
  const middle = new T.Color(surface ? 0x608bb7 : 0xd78b83)
  const band = new T.Color(surface ? 0x224995 : 0x73489e)
  const tip = new T.Color(surface ? 0x182f70 : 0xfff0d9)
  const up=new T.Vector3(0,1,0)
  const phase=row*2.4+side*.8
  const opening=(surface ? 1.6 : .85)*(1+.21*Math.sin(phase))
  for(let i=0;i<count;i++){
    const spread=i/(count-1)-.5
    const tilt=Math.sin(phase+2.6*i)
    const bend=Math.cos(phase+1.8*i)
    const length=size*(1-.55*Math.abs(spread))*(1+.15*tilt)
    const bandStart=.51+.07*bend, tipStart=.78+.055*tilt
    const profile=[[.019,0],[.033,.12],[.045,.32],[.046,.48],[.038,.65],[.032,.75],[.026,.84],[.015,.92],[.002,1]]
    const shape=new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y*length)),12)
    const positions=shape.getAttribute('position'), colors:number[]=[]
    for(let j=0;j<positions.count;j++){
      const t=positions.getY(j)/length
      const azimuth = 2*Math.PI*Math.floor(j/profile.length)/12
      const core = .55+.35*Math.cos(2*azimuth+.6*i)
      color.copy(basePigment).lerp(middle,core*Math.sin(Math.PI*t))
      color.lerp(band,T.MathUtils.smoothstep(t,bandStart,bandStart+.18))
      color.lerp(tip,T.MathUtils.smoothstep(t,tipStart,tipStart+.11))
      const arc = length*t*t
      positions.setX(j,positions.getX(j)-arc*((surface ? .09 : .23)+.13*bend))
      positions.setZ(j,positions.getZ(j)+side*(surface ? .12 : .045)*arc*tilt)
      colors.push(color.r,color.g,color.b)
    }
    shape.computeVertexNormals()
    shape.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    const direction=new T.Vector3(spread*opening-.16+.08*bend,
      surface ? .07+.11*tilt : 1,side*(surface ? 1 : .36+spread*.28+.05*tilt)).normalize()
    shape.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,direction))
    shape.translate(spread*.13,0,0)
    if (surface) {
      // Bend each finger from its own base into a narrower, trailing fan.
      const curled = shape.clone()
      const point = new T.Vector3(), axis = new T.Vector3()
      const rotation = new T.Quaternion()
      const curledTip = new T.Vector3(.45*spread-.42+.09*bend,.47+.12*tilt,side).normalize()
      const base = new T.Vector3(spread*.13,0,0)
      const bent = curled.getAttribute('position')
      for (let j=0; j<positions.count; j++) {
        point.fromBufferAttribute(positions,j).sub(base)
        const t = T.MathUtils.clamp(point.dot(direction)/length,0,1)
        axis.lerpVectors(direction,curledTip,t*t).normalize()
        rotation.setFromUnitVectors(direction,axis)
        point.applyQuaternion(rotation).add(base)
        bent.setXYZ(j,point.x,point.y,point.z)
      }
      curled.computeVertexNormals()
      shape.morphAttributes.position = [bent]
      shape.morphAttributes.normal = [curled.getAttribute('normal')]
      curled.dispose()
    }
    pieces.push(shape)
  }
  const fan=mergeGeometries(pieces)!
  pieces.forEach(piece=>piece.dispose())
  return fan
}
