import * as T from 'three'
import {appendLeafVertex, createLeafRhinophore} from './leafSlug.ts'
import {mantleRoughness, skinGrain} from './mantleSkin.ts'
import {createMantleTexture, createRhinophore, createTentacle, createGillPlume, createCerataFan} from './slugDetails.ts'

import type {Species} from './species.ts'

// Keep the model root separate from its local deformation for future GLB models.
export function createSeaSlug(variant = 0, species: Species = 'blue') {
  const dancer = species === 'dancer'
  const slug = new T.Group()
  // Horizontal bounds include the moving mantle, rhinophores and oral tentacles.
  slug.userData.crawlRadius=species==='exoptata' ? 1.85 : dancer || species==='leaf' ? 1.62 : 1.43
  const pos: number[] = [], uvs: number[] = [], indices: number[] = []
  const surface=species==='dragon'
  const cerata=surface || species==='exoptata'
  const leaf=species==='leaf'
  const rings = dancer ? 84 : 40, slices = dancer ? 56 : 40
  for (let i = 0; i <= rings; i++) {
    const u = i / rings
    const width = Math.pow(Math.sin(Math.PI * u), dancer ? .42 : .57) * (.48 + .22 * u)
    const bend = .18 * Math.sin(5*u)
    for (let j = 0; j <= slices; j++) {
      const a = j / slices * Math.PI * 2, s = Math.sin(a), c = Math.cos(a)
      if (leaf) {
        appendLeafVertex(pos,u,s,c)
      } else if (cerata) {
        const taper = .52+.48*T.MathUtils.smoothstep(u,0,.52)
        pos.push((u-.5)*2.6,.09+width*(.19+.36*c),width*.37*taper*s+bend)
      } else {
        const fold = dancer
          ? .22*Math.sin(22*u+1.6*s+.8*Math.sin(6*u))+.055*Math.sin(46*u-2.3*s)
          : .13*Math.cos(29*u+2*s)
        const ripple = fold*width*s*s
        const mantle = T.MathUtils.smoothstep(u,.08,.21)
        const rim = Math.pow(Math.abs(s),dancer ? 3 : 6)*mantle
        const breadth = dancer ? 1.44 : species==='verconis' ? .72 : .98
        const foot = T.MathUtils.smoothstep(-c,.08,.64)
        const radius = width*breadth*(.39+.61*mantle)*(1-.38*foot)
        const y = .09 + width*(.25+.52*c)*(.55+.45*mantle) + rim*(ripple+.038)
        const curl = dancer ? .12*rim*Math.sin(22*u+1.6*s)*width : 0
        pos.push((u-.5)*2.6+curl,y,bend+radius*s*(1+rim*(.14+ripple)))
      }
      uvs.push(u,j/slices)
      if (i<rings && j<slices) {
        const k=i*(slices+1)+j
        indices.push(k,k+1,k+slices+1,k+1,k+slices+2,k+slices+1)
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geometry.setIndex(indices)
  function mantleNormals(mesh: T.BufferGeometry) {
    mesh.computeVertexNormals()
    const normals = mesh.getAttribute('normal')
    const seam = new T.Vector3(), other = new T.Vector3()
    for (let ring=1; ring<rings; ring++) {
      const first = ring*(slices+1), last = first+slices
      seam.fromBufferAttribute(normals,first).add(other.fromBufferAttribute(normals,last)).normalize()
      normals.setXYZ(first,seam.x,seam.y,seam.z)
      normals.setXYZ(last,seam.x,seam.y,seam.z)
    }
    // Every UV around each pole shares one point on the nose or tail.
    for (let i=0; i<=slices; i++) {
      normals.setXYZ(i,-1,0,0)
      normals.setXYZ(rings*(slices+1)+i,1,0,0)
    }
    return normals
  }
  const normal = mantleNormals(geometry)
  // Blend two quarter-cycle poses on the GPU, including their surface normals.
  const position = geometry.getAttribute('position')
  geometry.morphTargetsRelative = true
  geometry.morphAttributes.position = []
  geometry.morphAttributes.normal = []
  const offset = new T.Vector3()
  function bodyOffset(x: number, phase: number, result: T.Vector3) {
    const wave = phase + 2.7*x
    return result.set(.045*Math.sin(wave), .016*Math.cos(wave), .13*Math.sin(phase + 1.8*x))
  }
  function headBend(x:number) {
    return -.22*T.MathUtils.smoothstep(x,-.25,1.3)
  }
  const poses=species==='blue' ? [0, Math.PI/2, null] : [0, Math.PI/2]
  for (const phase of poses) {
    const pose = position.clone()
    for (let i = 0; i < pose.count; i++) {
      const x = position.getX(i)
      const side = Math.sin(2*Math.PI*(i % (slices+1))/slices)
      const width = Math.sin(Math.PI*Math.floor(i/(slices+1))/rings)
      if (phase===null) {
        pose.setZ(i,position.getZ(i)+headBend(x))
        continue
      }
      bodyOffset(x, phase, offset)
      const flutter = (dancer ? .38 : .08)*width*side**4*Math.sin(phase + 4*x + side)
      pose.setXYZ(i, x + offset.x, position.getY(i) + offset.y + flutter, position.getZ(i) + offset.z)
    }
    const surface = new T.BufferGeometry()
    surface.setIndex(geometry.index)
    surface.setAttribute('position', pose)
    const bentNormal = mantleNormals(surface)
    for (let i = 0; i < pose.count; i++) {
      pose.setXYZ(i, pose.getX(i)-position.getX(i), pose.getY(i)-position.getY(i), pose.getZ(i)-position.getZ(i))
      bentNormal.setXYZ(i, bentNormal.getX(i)-normal.getX(i), bentNormal.getY(i)-normal.getY(i), bentNormal.getZ(i)-normal.getZ(i))
    }
    geometry.morphAttributes.position.push(pose)
    geometry.morphAttributes.normal.push(bentNormal)
  }
  const body = new T.Mesh(geometry, new T.MeshStandardMaterial({
    map:createMantleTexture(variant,species), bumpMap:skinGrain, bumpScale:.0045,
    roughnessMap:mantleRoughness, side:T.DoubleSide,
  }))
  slug.add(body)
  const appendages: T.Group[] = []
  const supports = new Map<T.Group,{ring:number, anchorZ:number, points:T.Vector3[]}>()
  function supportAppendage(joint:T.Group, mesh:T.Mesh) {
    const vertices = mesh.geometry.getAttribute('position')
    const points = Array.from({length:vertices.count}, (_,i) =>
      new T.Vector3().fromBufferAttribute(vertices,i).applyQuaternion(mesh.quaternion))
    supports.set(joint,{ring:(joint.position.x/2.6+.5)*rings,anchorZ:joint.position.z,points})
  }
  const fans = new Map<T.Group, {side: number, mesh: T.Mesh}>()
  function mount(x:number, y:number, z:number) {
    const joint = new T.Group()
    joint.position.set(x,y,z)
    slug.add(joint)
    appendages.push(joint)
    return joint
  }
  // Attach to the actual mantle profile, including its sideways bend and taper.
  function mountOnBody(u: number, v: number, inset: number) {
    const row = u*rings, column = T.MathUtils.euclideanModulo(v,1)*slices
    const r = Math.floor(row), c = Math.floor(column)
    function section(ring: number) {
      const k = ring*(slices+1)+c
      return new T.Vector3().fromBufferAttribute(position,k)
        .lerp(new T.Vector3().fromBufferAttribute(position,k+1),column-c)
    }
    const p = section(r).lerp(section(r+1),row-r)
    return mount(p.x,p.y-inset,p.z)
  }
  const horn = leaf ? createLeafRhinophore() : createRhinophore(species)
  const skin = new T.MeshStandardMaterial({vertexColors:true,roughness:.48,side:T.DoubleSide})
  const oral = cerata ? (surface ? createTentacle(.20,.038,0xa9c1cb,0x6886b3)
    : createTentacle(.53,.046,0xc889c7,0xffefd9)) : undefined
  for (const side of [-1,1]) {
    const mesh = new T.Mesh(horn,skin)
    mesh.rotation.x = side*(leaf ? .78 : .20)
    mesh.rotation.z = leaf ? -.7 : -.12
    const hornJoint = mountOnBody(.85,side*.105,leaf ? .065 : .035)
    hornJoint.add(mesh)
    if (leaf) supportAppendage(hornJoint,mesh)
    if (oral) {
      const feeler = new T.Mesh(oral,skin)
      feeler.rotation.set(side*.65,0,-.98)
      const joint = mountOnBody(.945,side*.17,.014)
      joint.add(feeler)
      if (!surface) supportAppendage(joint,feeler)
    }
  }
  if(cerata){
    const bases=surface?[.59,-.08,-.68]:[.57,.26,-.08,-.42,-.73]
    for(const [i,x] of bases.entries()) for(const side of [-1,1]){
      const fan=createCerataFan(surface,side,(surface?.87:.67)-i*.08,i)
      const joint=mountOnBody(x/2.6+.5,side*.155,.023)
      const mesh = new T.Mesh(fan,skin)
      joint.add(mesh)
      if(surface) fans.set(joint,{side,mesh})
      else supportAppendage(joint,mesh)
    }
  }else if(!leaf){
    const plume = species==='verconis' ? createGillPlume(0x153666,0x508fcc)
      : dancer ? createGillPlume(0xba4844,0xffd4c4)
      : createGillPlume(species==='anna' ? 0xeaa129 : 0xe27b2f,0xffe8ba)
    const gillSkin=new T.MeshStandardMaterial({vertexColors:true,roughness:.55})
    const plumeCount=dancer?6:7
    for(let i=0;i<plumeCount;i++){
      const a=(i+.14*Math.sin(2.2*i))*2*Math.PI/plumeCount
      const radius = dancer ? .17 : .089
      const u = .5+((species==='verconis' ? -.20 : -.54)+radius*Math.cos(a))/2.6
      const joint = mountOnBody(u,(dancer ? .047 : .030)*Math.sin(a),.023)
      const gill=new T.Mesh(plume,gillSkin)
      gill.rotation.y=-a
      gill.rotation.z=.19*Math.sin(2*a+.7)
      gill.scale.setScalar(.86+.14*Math.sin(a+1)+.05*Math.cos(3*a))
      joint.add(gill)
    }
  }
  const anchors = appendages.map(joint => joint.position.clone())
  function poseBody(phase: number, strength = 1, crossflow = 0, grasp = 0, steering = 0) {
    // Keep the planted foot still during rest. Gills can continue to breathe.
    const gait = surface ? strength : Math.max(0,(strength-.08)/.92)
    body.morphTargetInfluences![0] = gait*Math.cos(phase)
    body.morphTargetInfluences![1] = gait*Math.sin(phase)
    if (species==='blue') body.morphTargetInfluences![2]=steering
    appendages.forEach((joint, i) => {
      const anchor = anchors[i]
      joint.position.copy(anchor).addScaledVector(bodyOffset(anchor.x, phase, offset), gait)
      if (steering) joint.position.z+=steering*headBend(anchor.x)
      joint.rotation.x = (supports.has(joint) ? gait : strength)*.13*Math.sin(phase + 2*anchor.x + anchor.z)
      const fan = fans.get(joint)
      if (fan) {
        const {side,mesh} = fan
        const wave = 3*phase + 1.8*anchor.x + side*.28
        mesh.morphTargetInfluences![0] = .5 + Math.min(.5,strength)*Math.sin(wave)
        joint.rotation.y = .19*crossflow + side*strength*.52*Math.cos(wave)
        joint.rotation.x += side*strength*.22*Math.sin(wave)
        if (anchor.x>0) {
          joint.rotation.y+=side*grasp*1.12
          joint.rotation.x-=side*grasp*.48
        }
      }
    })
  }
  // Fit a lateral slope to each section while preserving its vertical thickness.
  const rest = position.clone()
  // Enclose both signs of the two blended morphs, including poses between targets.
  const [poseA,poseB,turnPose] = geometry.morphAttributes.position!
  let poseRadius = 0
  for (let i=0; i<rest.count; i++) {
    const x=Math.abs(rest.getX(i))+Math.hypot(poseA.getX(i),poseB.getX(i))
    const y=Math.abs(rest.getY(i))+Math.hypot(poseA.getY(i),poseB.getY(i))
    const z=Math.abs(rest.getZ(i))+Math.hypot(poseA.getZ(i),poseB.getZ(i))+Math.abs(turnPose?.getZ(i) ?? 0)
    poseRadius=Math.max(poseRadius,Math.hypot(x,y,z))
  }
  geometry.boundingSphere = new T.Sphere(new T.Vector3(),poseRadius)
  const lifts = new Float32Array(rings+1)
  const slopes = new Float32Array(rings+1)
  // Spread a change in cross-slope over the same body length at either mesh resolution.
  const slopeBlend = 1-Math.exp(-(2.6/rings)/.13)
  const lateralOffset = new Float32Array(rest.count)
  for (let i=0; i<rest.count; i++) {
    const first = i-i%(slices+1)
    lateralOffset[i]=rest.getZ(i)-rest.getZ(first)
  }
  function sectionShift(ring:number,z:number) {
    return lifts[ring]+slopes[ring]*(z-rest.getZ(ring*(slices+1)))
  }
  geometry.attributes.position = new T.Float32BufferAttribute(position.array,3).setUsage(T.DynamicDrawUsage)
  const grounded = geometry.attributes.position
  const groundedNormals = new T.Float32BufferAttribute(normal.array,3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('normal', groundedNormals)
  let launchHeight: number | undefined
  let restingContact: {
    heightAt:(x:number,z:number)=>number, x:number, z:number, heading:number, scale:number,
    y:number, jointHeights:number[],
  } | undefined
  function settleOnGround(heightAt: (x:number,z:number)=>number, swim = 0, swimHeight?: number) {
    const scale = slug.scale.x
    const {x,z}=slug.position, heading=slug.rotation.y
    const [weightA,weightB,steering=0] = body.morphTargetInfluences!
    const resting=swim===0 && weightA===0 && weightB===0 && steering===0
    if (resting && restingContact && restingContact.heightAt===heightAt && restingContact.x===x &&
        restingContact.z===z && restingContact.heading===heading && restingContact.scale===scale) {
      // Crawl and poseBody reset these heights each frame. Keep the new breathing rotations.
      slug.position.y=restingContact.y
      const heights=restingContact.jointHeights
      appendages.forEach((joint,i)=>{joint.position.y=heights[i]})
      return
    }
    restingContact=undefined
    const cos = Math.cos(heading), sin = Math.sin(heading)
    // Sample the footprint on either side of the midline. The subsequent clearance
    // pass also checks the mantle overhangs against the same tilted section.
    function groundAtVertex(i:number) {
      const x=rest.getX(i)+weightA*poseA.getX(i)+weightB*poseB.getX(i)
      const z=rest.getZ(i)+weightA*poseA.getZ(i)+weightB*poseB.getZ(i)+(steering ? steering*turnPose.getZ(i) : 0)
      return heightAt(slug.position.x+scale*(cos*x+sin*z),slug.position.z+scale*(cos*z-sin*x))/scale
    }
    for (let ring=0; ring<=rings; ring++) {
      const first=ring*(slices+1)
      const left=first+slices/4, right=first+3*slices/4
      const span=lateralOffset[left]-lateralOffset[right]
      const slope=span>.02 ? T.MathUtils.clamp((groundAtVertex(left)-groundAtVertex(right))/span,-1.25,1.25) : 0
      slopes[ring]=slope*(1-swim)
    }
    // Ease into and out of a ledge before solving the minimum safe height.
    for (let r=1; r<=rings; r++) slopes[r]=T.MathUtils.lerp(slopes[r-1],slopes[r],slopeBlend)
    for (let r=rings-1; r>=0; r--) slopes[r]=T.MathUtils.lerp(slopes[r+1],slopes[r],slopeBlend)
    for (let ring=0; ring<=rings; ring++) {
      let lift = -Infinity
      for(let side=0;side<slices;side++) {
        const i=ring*(slices+1)+side
        const y=rest.getY(i)+weightA*poseA.getY(i)+weightB*poseB.getY(i)
        lift=Math.max(lift,groundAtVertex(i)-y-slopes[ring]*lateralOffset[i])
      }
      lifts[ring]=lift
    }
    // Projecting rhinophores, oral tentacles and cerata can reach a ledge before the foot.
    for (const [joint,{ring,anchorZ,points}] of supports) {
      let support = -Infinity
      for (const point of points) {
        offset.copy(point).applyQuaternion(joint.quaternion).add(joint.position)
        const wx=slug.position.x+scale*(cos*offset.x+sin*offset.z)
        const wz=slug.position.z+scale*(cos*offset.z-sin*offset.x)
        support=Math.max(support,heightAt(wx,wz)/scale-offset.y)
      }
      const base = Math.floor(ring)
      for (const r of [base,base+1]) {
        lifts[r]=Math.max(lifts[r],support-slopes[r]*(anchorZ-rest.getZ(r*(slices+1))))
      }
    }
    // Bridge abrupt changes between adjacent sections without lowering any foot.
    const maxStep=2.6/rings
    for(let r=1;r<=rings;r++) lifts[r]=Math.max(lifts[r],lifts[r-1]-maxStep)
    for(let r=rings-1;r>=0;r--) lifts[r]=Math.max(lifts[r],lifts[r+1]-maxStep)
    if (swim === 0 || launchHeight === undefined) launchHeight = lifts[rings/2]*scale
    if (swim > 0) {
      const cruise = (swimHeight ?? launchHeight+scale*(1.18+.10*weightB))/scale
      for (let r=0; r<=rings; r++) {
        // The head releases first. The trailing foot stays close to the substrate.
        const release = swim+.70*(2*r/rings-1)*swim*(1-swim)
        lifts[r] = T.MathUtils.lerp(lifts[r],Math.max(lifts[r]+.16,cruise),release)
      }
    }
    const center=lifts[rings/2]
    slug.position.y=center*scale+.003
    let maxShift=0
    for(let ring=0;ring<=rings;ring++) {
      const lo=Math.max(0,ring-1), hi=Math.min(rings,ring+1)
      const span=(hi-lo)*2.6/rings
      const centerZ=rest.getZ(ring*(slices+1))
      const slope=(sectionShift(hi,centerZ)-sectionShift(lo,centerZ))/span
      const twist=(slopes[hi]-slopes[lo])/span
      for(let side=0;side<=slices;side++){
        const i=ring*(slices+1)+side
        const shift=lifts[ring]-center+slopes[ring]*lateralOffset[i]
        maxShift=Math.max(maxShift,Math.abs(shift))
        grounded.setY(i,rest.getY(i)+shift)
        groundedNormals.setX(i,normal.getX(i)-(slope+twist*lateralOffset[i])*normal.getY(i))
        groundedNormals.setZ(i,normal.getZ(i)-slopes[ring]*normal.getY(i))
      }
    }
    grounded.needsUpdate=true
    geometry.boundingSphere!.radius=poseRadius+maxShift
    groundedNormals.needsUpdate=true
    appendages.forEach((joint,i)=>{
      const ring=(anchors[i].x/2.6+.5)*rings
      const base=Math.floor(ring)
      joint.position.y+=T.MathUtils.lerp(sectionShift(base,anchors[i].z),sectionShift(base+1,anchors[i].z),ring-base)-center
    })
    if (resting) restingContact={heightAt,x,z,heading,scale,y:slug.position.y,jointHeights:appendages.map(joint=>joint.position.y)}
  }
  body.frustumCulled=false
  const lips=species==='blue' ? new T.Mesh(new T.SphereGeometry(.13,14,8),
    new T.MeshStandardMaterial({color:0xedbb70,roughness:.66})) : undefined
  if (lips) {
    lips.visible=false
    slug.add(lips)
  }
  const biteDirection=new T.Vector3(), forward=new T.Vector3(1,0,0)
  const middleRing=rings/2*(slices+1)
  const footRadius=Math.abs(rest.getZ(middleRing+3*slices/8)-rest.getZ(middleRing+5*slices/8))/2
  function footPosition(target:T.Vector3) {
    return slug.localToWorld(body.getVertexPosition(middleRing+slices/2,target))
  }
  function mouthPosition(target:T.Vector3) {
    return slug.localToWorld(body.getVertexPosition(rings*(slices+1),target))
  }
  function poseBite(target?:T.Vector3,amount=0) {
    if (!lips) return false
    lips.visible=false
    if (!target) return false
    body.getVertexPosition(rings*(slices+1),lips.position)
    slug.worldToLocal(biteDirection.copy(target)).sub(lips.position)
    const length=biteDirection.length()
    if (length>.32) return false
    lips.visible=true
    lips.position.addScaledVector(biteDirection,.5)
    if (length>.0001) lips.quaternion.setFromUnitVectors(forward,biteDirection.divideScalar(length))
    lips.scale.set((length*.5+.012)/.13,.30+.13*amount,.55+.18*amount)
    return true
  }
  poseBody(0)
  // Keep a point on the outermost part of each horn, plume or fan for occlusion checks.
  const tips=appendages.map(joint=>{
    const mesh=joint.children[0] as T.Mesh
    const vertices=mesh.geometry.getAttribute('position')
    let index=0, farthest=0
    for (let i=0; i<vertices.count; i++) {
      const length=offset.fromBufferAttribute(vertices,i).lengthSq()
      if (length>farthest) { index=i; farthest=length }
    }
    return {mesh,index}
  })
  function viewSamples() {
    slug.updateWorldMatrix(true,true)
    // Include the tips and both flanks: a rock may hide half the mantle
    // while leaving its centerline visible.
    function mantlePoint(u:number,v:number) {
      const around=T.MathUtils.euclideanModulo(v+(surface ? .5 : 0),1)
      const index=Math.round(u*rings)*(slices+1)+Math.round(around*slices)
      return body.getVertexPosition(index,new T.Vector3()).applyMatrix4(body.matrixWorld)
    }
    const samples=[mantlePoint(0,0),mantlePoint(1,0)]
    for (const u of [.08,.2,.34,.5,.66,.8,.92]) {
      for (const v of [0,.12,-.12,.22,-.22]) samples.push(mantlePoint(u,v))
    }
    for (const {mesh,index} of tips) samples.push(mesh.getVertexPosition(index,new T.Vector3()).applyMatrix4(mesh.matrixWorld))
    return samples
  }
  function viewBounds() {
    slug.updateWorldMatrix(true,true)
    // A single box around an animal on a slope includes large empty corners.
    // Fit the mantle in sections, then enclose each posed appendage separately.
    const boxes=Array.from({length:6},()=>new T.Box3())
    const point=new T.Vector3()
    for (let i=0; i<position.count; i++) {
      const section=Math.min(5,Math.floor(Math.floor(i/(slices+1))*6/rings))
      boxes[section].expandByPoint(body.getVertexPosition(i,point).applyMatrix4(body.matrixWorld))
    }
    for (const {mesh} of tips) boxes.push(new T.Box3().setFromObject(mesh,true))
    const bounds=new T.Box3()
    for (const box of boxes) bounds.union(box)
    const center=bounds.getCenter(new T.Vector3()), corners:T.Vector3[]=[]
    for (const {min,max} of boxes) {
      for (const x of [min.x,max.x]) for (const y of [min.y,max.y]) for (const z of [min.z,max.z]) {
        corners.push(new T.Vector3(x,y,z).sub(center))
      }
    }
    return {center,corners}
  }
  function dispose() {
    slug.removeFromParent()
    const geometries=new Set<T.BufferGeometry>(), materials=new Set<T.Material>()
    slug.traverse(part=>{
      if (!(part instanceof T.Mesh)) return
      geometries.add(part.geometry)
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) materials.add(material)
    })
    body.material.map?.dispose()
    for (const geometry of geometries) geometry.dispose()
    for (const material of materials) material.dispose()
  }
  return {slug, poseBody, poseBite, mouthPosition, footPosition, footRadius, settleOnGround, viewSamples, viewBounds, dispose}
}
