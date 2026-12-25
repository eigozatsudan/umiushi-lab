import * as T from 'three'
import {createSchoolMotion, type Resident} from './fishMotion.ts'
import {fishSkin, section, skinV} from './fishSkin.ts'
import {addSkinReflections} from './waterLight.ts'

const {smoothstep}=T.MathUtils
const tau=2*Math.PI

type SurfaceDetail={
  u?:number, v?:number, alpha?:number,
  stroke?:number, lift?:number, flex?:number
}

function flankDepth(x:number,y:number) {
  const {y:center,h,w}=section((x+.285)/.69)
  const height=(y-center)/h
  return w*Math.sqrt(Math.max(0,1-height*height))
}

// Local +X points towards the mouth. Build the skin and the translucent
// membranes separately, but bend both from the same centreline.
function fishGeometry(fins:boolean) {
  const points:number[]=[], colors:number[]=[], indices:number[]=[], uvs:number[]=[]
  const strokes:number[]=[], lifts:number[]=[], flex:number[]=[]
  const tint=new T.Color()
  function vertex(x:number,y:number,z:number,color:T.Color,detail:SurfaceDetail={}) {
    points.push(x,y,z)
    colors.push(color.r,color.g,color.b)
    if (fins) colors.push(Math.min(1,detail.alpha ?? 1))
    else uvs.push(detail.u ?? 0,detail.v ?? 0)
    strokes.push(detail.stroke ?? 0)
    lifts.push(detail.lift ?? 0)
    flex.push(detail.flex ?? 0)
  }
  function patch(rows:number,columns:number,sample:(u:number,v:number)=>void) {
    const start=points.length/3
    for (let i=0;i<=rows;i++) for (let j=0;j<=columns;j++) {
      sample(i/rows,j/columns)
      if (i===rows || j===columns) continue
      const k=start+i*(columns+1)+j
      indices.push(k,k+1,k+columns+1,k+1,k+columns+2,k+columns+1)
    }
  }
  if (!fins) {
    patch(56,32,(u,v)=>{
      const {x,y,h,w}=section(u)
      const a=tau*v, height=Math.cos(a)
      const jaw=smoothstep(u,.89,1)*smoothstep(-height,-.1,.8)
      const hinge=.02*(1-height*height)*(1-smoothstep(u,0,.082))
      vertex(x-hinge,y+h*height,w*Math.sin(a),tint.setScalar(1.54),{u,v:skinV(h,height),lift:-.004*jaw})
    })
    for (const side of [-1,1]) {
      // Raised gill cover. Only the free edge opens as the fish breathes.
      patch(24,10,(u,v)=>{
        const curve=Math.sin(Math.PI*u), height=1.4*u-.78
        const t=.665+.082*(2*u-1)**2+.094*v
        const {x,y,h,w}=section(t)
        const z=w*Math.sqrt(1-height*height)
        const edge=curve*smoothstep(v,0,.1)*(1-v)**2
        const shade=1.54+curve*(.75*Math.sin(v*Math.PI)*(1-v)-1.29*(1-v)**8)
        vertex(x,y+h*height,side*(z+.006*edge-.0006),tint.setScalar(shade),
          {u:t,v:skinV(h,height),stroke:side*.006*edge})
      })
    }
    for (const side of [-1,1]) {
      // A single convex cornea sits in a recessed ring. The radial iris
      // changes from copper above the pupil to pale gold below.
      const rings=[0,.13,.23,.28,.34,.40,.47,.57,.60,.64,.72,.78,.82,.88,.98,1.08,1.16]
      const copper=new T.Color(0xb24614), gold=new T.Color(0xffe385)
      const sky=new T.Color(0x669bca)
      patch(rings.length-1,40,(u,v)=>{
        const r=rings[Math.round(u*(rings.length-1))], a=-side*tau*v
        const dx=r*Math.cos(a), dy=r*Math.sin(a)
        const x=.292+.032*dx, y=.035+.032*dy
        const depth=.0006+.014*Math.max(0,1-r*r)
        if (r<.6) {
          tint.setHex(0x050918).lerp(sky,.21*Math.max(0,-dy)**2)
        } else if (r<.82) {
          tint.copy(copper).lerp(gold,.65-.32*dy+.16*Math.cos(17*a))
          if (r===.6) tint.multiplyScalar(.58)
        } else if (r<.98) {
          tint.setHex(0x56252a).lerp(sky,.75*Math.max(0,dy))
        } else {
          tint.setHex(0xbd4b23).lerp(gold,.54-.37*dy)
        }
        const glint=Math.exp(-110*((dx-.14)**2+(dy-.31)**2))
        tint.addScalar(2.1*glint)
        vertex(x,y,side*(flankDepth(x,y)+depth),tint)
      })
      // Nostrils and a fine curved mouth seam, tapering into the cheek.
      patch(2,12,(u,v)=>{
        const x=.348+.004*u*Math.cos(tau*v), y=.019+.0023*u*Math.sin(tau*v)
        vertex(x,y,side*(flankDepth(x,y)+.001),tint.setHex(u<1 ? 0x683025 : 0xffaa63))
      })
      patch(14,4,(u,v)=>{
        const t=.912+.088*u, {x,y,h,w}=section(t)
        const a=1.91-.17*u+.23*(v-.5)*Math.sqrt(u)
        const lip=.002*Math.sin(Math.PI*u)
        tint.setHex([0xe57946,0xffb178,0x682c25,0xb75332,0xffc08a][v*4])
        vertex(x,y+h*Math.cos(a),side*(w*Math.sin(a)+lip),tint,{lift:-.004*u*v})
      })
    }
  } else {
    const amber=new T.Color(0xffad3a), coral=new T.Color(0xf34b3d), pearl=new T.Color(0xffdbc0)
    function ray(u:number,v:number,count:number) {
      const ridge=Math.cos(count*Math.PI*u)**6
      const edge=v**12
      tint.copy(amber).lerp(coral,.24+.55*v).lerp(pearl,.12*ridge+.36*edge)
        .multiplyScalar(1.33+.38*ridge)
      return .24-.13*v+.32*ridge+.16*edge+.33*(1-v)**2
    }
    // The two lobes fan out from a common hinge. The membrane dips
    // between the rays and ripples at the trailing edge.
    patch(72,8,(u,v)=>{
      const s=2*u-1, lobe=Math.abs(s)**2.7
      const alpha=ray(u,v,18)
      const reach=.138+.094*lobe+.002*Math.cos(tau*18*u)
      const x=-.263-v*reach-.022*(1-lobe)*Math.sin(Math.PI*v)
      const y=.003+s*(.025+v*(.118+.009*s*s))
      tint.lerp(coral,.6*lobe)
      vertex(x,y,.006*Math.sin(s*7)*v*v,tint,{alpha:alpha+.37*lobe,flex:v*v*(.016+.014*s)})
    })
    for (const side of [-1,1]) {
      // Dorsal and anal rays emerge from inside the actual body contour.
      const dorsal=side>0, rays=dorsal ? 20 : 10
      patch(4*rays,6,(u,v)=>{
        const {x,y,h}=section(.158+u*(dorsal ? .58 : .29))
        const fan=Math.sin(Math.PI*u)**.66
        const crest=Math.exp(-(((u-.83)*10)**2))
        const spine=dorsal ? .046+.018*Math.cos(7*u)+.049*crest : .052+.01*u
        const reach=fan*(spine+.003*Math.cos(tau*rays*u))
        const sweep=(1-u)**.64*(.042+.058*u)
        const alpha=ray(u,v,rays)
        vertex(x-v*sweep,y+side*(h*(.87+.13*v)+v*reach),.009*Math.sin(6*u)*v,tint,
          {alpha:alpha+.14*crest,flex:.015*fan*v*v})
      })
      // Paired pectoral fins cup the water on a stroke and fold back
      // against the shoulders. The leading ray extends past the soft web.
      patch(40,6,(u,v)=>{
        const x=.162+.008*u, y=-.034+.035*u
        const fan=Math.sin(Math.PI*u)**.7
        const length=.077+.065*fan+.036*u
        const z=flankDepth(x,y)-.003+(.057+.027*fan)*v
        const alpha=ray(u,v,10)
        vertex(x-v*length,y+v*(.069*u-.068),side*z,tint,
          {alpha:alpha*.87,stroke:side*v*(.043+.02*fan),lift:-.021*v*v})
      })
      patch(24,5,(u,v)=>{
        const {x,y,h,w}=section(.56+.09*u)
        const length=v*(.018+.103*u**1.4)
        const alpha=ray(u,v,6)
        vertex(x-length,y-h*.86-.57*length-.012*v*Math.sin(Math.PI*u),side*(.39*w+.18*length),tint,{alpha})
      })
    }
  }
  const geometry=new T.BufferGeometry()
  if (!fins) geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,fins ? 4 : 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  addFishMotion(geometry,fins,strokes,lifts,flex)
  geometry.boundingSphere=new T.Sphere(new T.Vector3(),.6)
  return geometry
}

function addFishMotion(geometry:T.BufferGeometry,fins:boolean,strokes:number[],lifts:number[],flex:number[]) {
  geometry.morphTargetsRelative=true
  geometry.morphAttributes.position=[]
  geometry.morphAttributes.normal=[]
  const rest=geometry.getAttribute('position'), normals=geometry.getAttribute('normal')
  for (const mode of ['sine','cosine','turn',fins ? 'paddle' : 'breath']) {
    const pose=rest.clone()
    pose.name=mode
    const local=mode==='paddle' || mode==='breath'
    for (let i=0;i<rest.count;i++) {
      const x=rest.getX(i), z=rest.getZ(i)
      if (local) {
        pose.setXYZ(i,x,rest.getY(i)+lifts[i],z+strokes[i])
        continue
      }
      const t=Math.max(0,.32-x)/.81
      // The leading edge stays nearly still as a bend travels into the tail.
      // Rotate each section to keep its width perpendicular to the spine.
      const a=5*x+(mode==='cosine' ? Math.PI/2 : 0)
      // Flexible fin tips lag behind the spine, even when coasting.
      let offset=.145*t*t*Math.sin(a)-flex[i]*Math.cos(a)
      let slope=.145*t*(5*t*Math.cos(a)-2/.81*Math.sin(a))
      if (mode==='turn') {
        // Spread the inside pectoral and fold its partner towards the flank.
        offset=.13*t*t+(fins ? .34*Math.abs(strokes[i]) : 0)
        slope=-.26*t/.81
      }
      pose.setXYZ(i,x-z*slope,rest.getY(i),z+offset)
    }
    const target=new T.BufferGeometry()
    target.setAttribute('position',pose)
    target.setIndex(geometry.index)
    target.computeVertexNormals()
    const bent=target.getAttribute('normal')
    for (let i=0;i<rest.count;i++) {
      pose.setXYZ(i,pose.getX(i)-rest.getX(i),pose.getY(i)-rest.getY(i),pose.getZ(i)-rest.getZ(i))
      bent.setXYZ(i,bent.getX(i)-normals.getX(i),bent.getY(i)-normals.getY(i),bent.getZ(i)-normals.getZ(i))
    }
    geometry.morphAttributes.position.push(pose)
    geometry.morphAttributes.normal.push(bent)
  }
}

export function createFishSchool(moonReflection=new T.Uniform(0),random=Math.random) {
  const group=new T.Group()
  const body=fishGeometry(false), fins=fishGeometry(true)
  const membrane=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,
    depthWrite:false,roughness:.46,forceSinglePass:true})
  const {map,bumpMap}=fishSkin()
  addSkinReflections(membrane,moonReflection)
  const school=[0xffffed,0xffbedd,0xfff6ab].map((color,i)=>{
    const fish=new T.Group()
    const skin=new T.MeshStandardMaterial({map,bumpMap,bumpScale:.38,vertexColors:true,
      side:T.DoubleSide,color,roughness:.34,metalness:.08})
    addSkinReflections(skin,moonReflection)
    const trunk=new T.Mesh(body,skin), fan=new T.Mesh(fins,membrane)
    trunk.castShadow=trunk.receiveShadow=true
    fish.add(trunk,fan)
    fish.scale.setScalar([1,.82,.91][i])
    fish.rotation.order='YZX'
    group.add(fish)
    return {fish,trunk,fan,phase:2.4*i,breath:1.7*i}
  })
  const motion=createSchoolMotion(school.map(s=>s.fish),random)
  function advance(seconds:number,residents:readonly Resident[]=[],reduced=false) {
    if (reduced) return motion.holdPosition(residents)
    motion.advance(seconds,residents)
    for (const [i,state] of school.entries()) {
      const {trunk,fan}=state
      const {effort,bank,burst}=motion.swimmers[i]
      state.phase=(state.phase+seconds*(5+12*effort+4*burst))%(4*Math.PI)
      const amplitude=.19+.73*effort+.08*burst
      for (const mesh of [trunk,fan]) {
        const weights=mesh.morphTargetInfluences!
        weights[0]=amplitude*Math.cos(state.phase)
        weights[1]=amplitude*Math.sin(state.phase)
        weights[2]=-bank
      }
      fan.morphTargetInfluences![3]=.89*Math.sin(state.phase*.5+i)*(1-.64*effort)
      state.breath=(state.breath+seconds*(5.7+.34*i+2.2*effort))%tau
      trunk.morphTargetInfluences![3]=.5+.5*Math.sin(state.breath)
    }
  }
  advance(0)
  return {group,advance,startle:motion.startle}
}
