import * as T from 'three'
import {footprintPlanes} from './ground.ts'
import {pickVisible} from './sightLines.ts'

// Fine pits with raised rims catch the light on both the sponges and coral.
function porousSurface(random:()=>number) {
  const size=128, data=new Uint8ClampedArray(size*size*4)
  for (let y=0;y<size;y+=8) for (let x=0;x<size;x+=8) {
    const x0=2+3*random(), y0=2+3*random(), r=.9+1.5*random()
    for (let j=0;j<8;j++) for (let i=0;i<8;i++) {
      const d=Math.hypot(i-x0,j-y0)/r
      const pit=1-T.MathUtils.smoothstep(d,.18,.83)
      const rim=Math.exp(-((d-1)**2)*14)
      const tone=194+54*random()+48*rim-125*pit
      const k=4*((y+j)*size+x+i)
      data[k]=data[k+1]=data[k+2]=tone
      data[k+3]=255
    }
  }
  const map=new T.DataTexture(new Uint8Array(data.buffer),size,size)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=T.LinearFilter
  map.minFilter=T.LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return new T.MeshStandardMaterial({map,bumpMap:map,bumpScale:.62,vertexColors:true,roughness:.78})
}

// Small colonies share one indexed mesh. Grow from the actual ledge triangles
// so the bases stay buried even when the bedding angle changes.
export function createShoreLife(shelves:T.Mesh, random:()=>number) {
  const positions:number[]=[], colors:number[]=[], indices:number[]=[], uvs:number[]=[]
  const tint=new T.Color(), ivory=new T.Color(0xfff3ce)
  const tau=Math.PI*2
  const starts:number[]=[]
  const probe=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0))
  function baseAt(x:number,z:number) {
    // Retain each colony's footprint even though they share one draw call.
    starts.push(positions.length/3)
    probe.ray.origin.set(x,3,z)
    const hit=pickVisible(probe,[shelves])
    if (!hit) throw new Error('Missing rock under colony')
    return hit.point
  }

  function vertex(x:number,y:number,z:number) {
    positions.push(x,y,z)
    colors.push(tint.r,tint.g,tint.b)
    uvs.push(4*(x+.75*y),4*(z-.62*y))
  }
  function rings(count:number,sides:number,draw:(row:number,angle:number)=>void) {
    const start=positions.length/3
    for (let i=0;i<count;i++) for (let j=0;j<sides;j++) {
      draw(i,tau*j/sides)
      if (i===count-1) continue
      const k=start+i*sides+j, next=start+i*sides+(j+1)%sides
      indices.push(k,k+sides,next,next,k+sides,next+sides)
    }
  }

  // Tapered, pale growing tips on the edge and upper surfaces of a table.
  function sprig(x:number,y:number,z:number,dx:number,dy:number,dz:number,r:number,body:T.Color) {
    const tilt=2*random()-1
    const sides=5
    rings(3,sides,(i,a)=>{
      const t=[0,.58,.87][i], width=[1,.85,.56][i]*r*(.8+.4*random())
      const bend=tilt*t*(1-t)*r*3
      tint.copy(body).lerp(ivory,t**4*.65).multiplyScalar(.70+.84*t+.36*random())
      vertex(x+dx*t+width*Math.cos(a)+bend,y+dy*t,z+dz*t+width*Math.sin(a))
    })
    // Share the tip so the pale end catches light as a single rounded cap.
    const tip=positions.length/3, last=tip-sides
    tint.copy(body).lerp(ivory,.85).multiplyScalar(1.65)
    vertex(x+dx,y+dy,z+dz)
    for (let j=0;j<sides;j++) indices.push(last+j,tip,last+(j+1)%sides)
  }

  function table(x:number,z:number,size:number,color:number) {
    const base=baseAt(x,z), body=new T.Color(color)
    const phase=tau*random()
    // A narrow stem flares into a scalloped platform, with ridges radiating
    // from the centre. Sample that same height for each upright branchlet.
    const radius=[.30,.19,.45,.79,.98,1,.94,.76,.55,.28,0]
    const rise=[-.19,.13,.24,.33,.41,.45,.47,.44,.39,.38,.35]
    function point(r:number,a:number,h:number) {
      const lobe=1+.09*Math.sin(3*a+phase)+.053*Math.sin(6*a-phase)+.029*Math.cos(14*a)
      const reach=size*r*lobe
      const wave=.056*Math.cos(3*a+phase)+.018*Math.cos(11*a)+.126*Math.sin(a+phase)
      return new T.Vector3(x+reach*Math.cos(a),base.y+size*h+reach*wave,z+.77*reach*Math.sin(a))
    }
    rings(radius.length,44,(i,a)=>{
      const p=point(radius[i],a,rise[i])
      const rim=i===5 ? .68 : i===4 || i===6 ? .23 : 0
      tint.copy(body).lerp(ivory,rim).multiplyScalar((i<4 ? .59 : .95)+.55*random())
      vertex(p.x,p.y,p.z)
    })
    // Adjacent tiers overlap. Vary the spacing and angle of their twigs.
    for (let row=0;row<4;row++) {
      const count=(size<.4 ? 6 : 7)*(row+1)
      for (let i=0;i<count;i++) {
        const a=phase+tau*(i+.65*random())/count+.36*row
        const r=.20+.235*row+.08*(random()-.5)
        const p=point(r,a,.31+.114*r)
        const lean=size*r*(.06+.13*random())
        sprig(p.x,p.y,p.z,lean*Math.cos(a),size*(.095+.134*random()),lean*Math.sin(a),
          size*(.045+.043*random()),body)
      }
    }
  }

  function branches(x:number,z:number,size:number,color:number) {
    const base=baseAt(x,z), body=new T.Color(color)
    for (let n=0;n<11;n++) {
      const a=2.4*n+.5*random(), reach=size*(.12+.58*random()), h=size*(.32+.68*random())
      const dx=reach*Math.cos(a), dz=reach*Math.sin(a)
      sprig(x,base.y-.1*size,z,dx,h,dz,.067*size,body)
      for (let i=0;i<4;i++) {
        const s=.33+.13*i, angle=a+i*2.4
        const spread=size*(.13+.14*random())
        sprig(x+s*dx,base.y-.1*size+s*h,z+s*dz,spread*Math.cos(angle),
          size*(.12+.24*random()),spread*Math.sin(angle),size*.037,body)
      }
    }
  }

  function sponges(x:number,z:number,size:number,color:number) {
    const base=baseAt(x,z), body=new T.Color(color)
    // The last three rings roll over the lip into a dark inner cavity.
    const radius=[1.18,1,.88,.96,.86,.69,.58,.55,0]
    const rise=[-.22,.22,.53,.83,.98,1,.96,.74,.48]
    for (let n=0;n<5;n++) {
      const a=2.4*n, r=size*(.11+.085*random())
      const dx=Math.cos(a)*size, dz=Math.sin(a)*size
      const h=size*(.39+.53*random())
      rings(radius.length,10,(i,theta)=>{
        const t=rise[i], spread=.14+.25*t
        const width=radius[i]*r*(.88+.24*random())
        const lip=i===5 ? .43 : i===4 ? .16 : 0
        const light=i>5 ? .18/(i-5) : .76+.9*t
        tint.copy(body).lerp(ivory,lip).multiplyScalar(light*(.82+.36*random()))
        vertex(x+dx*spread+width*Math.cos(theta),base.y+h*t+.18*r*Math.sin(theta+a),
          z+dz*spread+width*Math.sin(theta))
      })
    }
  }

  // Sea fans branch across the current in a single broad, gently bowed plane.
  function fan(x:number,z:number,size:number,yaw:number,color:number) {
    const base=baseAt(x,z), body=new T.Color(color), tips=new T.Color(0xffbc69)
    const cos=Math.cos(yaw), sin=Math.sin(yaw)
    function limb(u:number,v:number,angle:number,length:number,depth:number) {
      const bend=(random()-.5)*.78-.29*angle
      const radius=.026*.71**depth
      const along=(t:number)=>u+length*t*Math.sin(angle+.5*t*bend)
      const up=(t:number)=>v+length*t*Math.cos(angle+.5*t*bend)
      rings(5,4,(i,a)=>{
        const t=i/4, r=radius*(1-(depth===4 ? .91 : .32)*t)
        const side=along(t)+r*Math.cos(a)*Math.cos(angle+t*bend)
        const wave=.07*Math.sin(7*along(t)+up(t)*3)+r*Math.sin(a)
        tint.copy(body).lerp(tips,.35*random()+.47*t**4).multiplyScalar(.9+.26*depth)
        vertex(x+size*(cos*side-sin*wave),base.y+size*(up(t)-r*Math.cos(a)*Math.sin(angle+t*bend)),
          z+size*(sin*side+cos*wave))
      })
      if (depth===4) return
      for (let i=-1;i<=1;i++) {
        const t=i===0 ? 1 : .36+.5*random()
        const next=.76*(angle+t*bend)+i*(.44+.46*random())
        limb(along(t),up(t),next,length*(.57+.24*random()),depth+1)
      }
    }
    limb(0,-.06,.08,.37,0)
  }

  // Keep the open sand channels and the three feeding spots accessible.
  table(-1.63,-.23,.51,0xe19149)
  table(-1.29,.07,.38,0xe5ac75)
  table(1.77,-.24,.46,0x7abe8e)
  table(2.09,-.1,.31,0xd3ab66)
  table(-3.71,1.36,.39,0xbb8045)
  table(-3.28,1.74,.29,0x99a454)
  table(3.98,-2.01,.34,0xbb8965)
  table(3.03,2.33,.29,0xc58954)
  branches(-2.43,-2.26,.59,0xab715e)
  branches(-3.36,-1.74,.43,0x9d74aa)
  branches(.32,-2.45,.42,0xcd9274)
  branches(4.04,-.38,.43,0xc97e6f)
  branches(3.81,1.25,.45,0xae87af)
  branches(.71,2.14,.32,0xd89461)
  sponges(-1.83,.19,.32,0xef6327)
  sponges(-.98,.17,.19,0xf7af27)
  sponges(1.4,.2,.28,0xeb4937)
  sponges(-2.85,2.14,.23,0xfd9525)
  sponges(-.61,1.99,.21,0xe95b2e)
  sponges(3.33,2.15,.25,0xf48122)
  sponges(-1.46,-2.2,.33,0xe76232)
  sponges(2.89,-2.36,.32,0xf89525)
  sponges(4.11,.94,.21,0xf09e29)
  fan(-.44,-2.33,1.12,-.12,0xd23a23)
  fan(3.12,-2.37,.91,.09,0xe26125)
  fan(-4.11,1.06,.66,-.65,0xc92b36)

  // Cascade down the two outer ridges, opening towards the middle.
  table(-4.50,-2.57,.67,0xee9466)
  table(-4.42,-1.91,.5,0xde715c)
  table(-4.98,-1.84,.34,0xf4b975)
  branches(-3.22,-2.9,.77,0xee8c76)
  table(4.69,-2.38,.48,0x83c9ae)
  branches(4.96,-1.93,.71,0xbd87d1)
  sponges(4.87,-1.76,.45,0xff7d32)

  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const colonies=new T.Mesh(geometry,porousSurface(random))
  colonies.castShadow=true
  const reefs=starts.map((first,i)=>footprintPlanes(colonies,first,starts[i+1]))
  return {colonies,reefs}
}
