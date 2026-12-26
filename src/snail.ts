import * as T from 'three'
import {footprintScale} from './tankDimensions.ts'

function createShell() {
  const shell = new T.SphereGeometry(1,48,40)
  const pos = shell.getAttribute('position')
  const colors = []
  const ochre = new T.Color(0xa45c37), cream = new T.Color(0xffdf9c), pigment = new T.Color()
  for (let i=0; i<pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = (pos.getY(i)+1)/2
    const angle = Math.atan2(z,x)
    const whorl = 2*Math.PI*3*h-angle
    const groove = (.5+.5*Math.cos(whorl))**5
    const radius = .22*(1-.65*h)*(1-.12*groove)
    pos.setXYZ(i,x*radius-.05*h,.065+.26*h,z*radius)
    const flecks = Math.sin(12*angle+5*h)*Math.sin(whorl)
    pigment.copy(ochre).lerp(cream,.47+.32*flecks-.37*groove)
    colors.push(pigment.r,pigment.g,pigment.b)
  }
  shell.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  shell.computeVertexNormals()
  return new T.Mesh(shell,new T.MeshStandardMaterial({vertexColors:true,roughness:.45}))
}

export function createSnail(heightAt:(x:number,z:number)=>number) {
  const group = new T.Group()
  const skin = new T.MeshStandardMaterial({color:0xae9164,roughness:.8})
  const sphere = new T.SphereGeometry(1,16,10)
  function flesh(x:number,y:number,z:number,w:number,h:number,d:number) {
    const mesh = new T.Mesh(sphere,skin)
    mesh.position.set(x,y,z)
    mesh.scale.set(w,h,d)
    group.add(mesh)
    return mesh
  }
  flesh(0,.05,0,.24,.05,.12)
  flesh(.16,.08,0,.10,.064,.085)
  for (const side of [-1,1]) {
    const feeler = flesh(.255,.13,side*.066,.073,.011,.011)
    feeler.rotation.set(0,-side*.49,.48)
  }
  group.add(createShell())
  for (const part of group.children) part.castShadow = part.receiveShadow = true

  // Stay in the sandy clearing between the two kelp beds, leaving room
  // for the feelers around each turn even at the widest sway of the blades.
  const path = new T.CatmullRomCurve3([
    [-3.75,-.12],[-3.82,-.44],[-3.98,-.62],[-4.15,-.57],
    [-4.23,-.28],[-4.11,.03],[-3.90,.08],
  ].map(([x,z])=>new T.Vector3(x*footprintScale,0,z*footprintScale)),true)
  const length = path.getLength()
  const point = new T.Vector3(), forward = new T.Vector3(), up = new T.Vector3()
  const side = new T.Vector3(), basis = new T.Matrix4()
  let distance = 0
  function advance(seconds:number) {
    distance = (distance+.045*seconds)%length
    path.getPointAt(distance/length,point)
    path.getTangentAt(distance/length,forward)
    side.set(-forward.z,0,forward.x)
    const support = (axis:T.Vector3,offset:number) =>
      heightAt(point.x+axis.x*offset,point.z+axis.z*offset)
    const nose = support(forward,.16), tail = support(forward,-.16)
    const left = support(side,.08), right = support(side,-.08)
    forward.y = (nose-tail)/.32
    side.y = (left-right)/.16
    up.crossVectors(side,forward).normalize()
    side.crossVectors(forward,up).normalize()
    group.quaternion.setFromRotationMatrix(basis.makeBasis(forward.normalize(),up,side))
    // The oval foot curves up by .013 at the four outer contact samples.
    const y = Math.max(heightAt(point.x,point.z),(nose+tail)/2-.013,(left+right)/2-.013)
    group.position.set(point.x,y,point.z)
  }
  advance(0)
  return {group,advance}
}
