import * as T from 'three'
import {createLeafRhinophore} from './leafSlug.ts'
import {skinGrain} from './mantleSkin.ts'
import {createRhinophore, createTentacle, createGillPlume, createCerataFan, createOralLobe, createAppendageDetail} from './slugDetails.ts'

import {createSlugBody} from './slugBody.ts'
import {createGroundContact, type Contact} from './groundContact.ts'
import {blueBiteReach, type Species} from './species.ts'

// Keep the model root separate from its local deformation for future GLB models.
export function createSeaSlug(variant = 0, species: Species = 'blue') {
  const slug = new T.Group()
  const model=createSlugBody(variant,species)
  const {body,geometry,position,rings,slices,rhythm,skirt,dancer,rimStart,rimPhases}=model
  const leaf=species==='leaf', surface=species==='dragon'
  const cerata=surface || species==='exoptata'
  const offset=new T.Vector3()
  // Horizontal bounds include the moving mantle, rhinophores and oral tentacles.
  slug.userData.crawlRadius=species==='exoptata' ? 1.85 : dancer || species==='leaf' ? 1.62 : 1.43
  slug.add(body)
  const appendages: T.Group[] = []
  const anchors:{rest:T.Vector3,offsets:T.Vector3[],triangle:Contact[]}[]=[]
  const horns=new Map<T.Group,{side:number,mesh:T.Mesh}>()
  const gills=new Map<T.Group,{angle:number,mesh:T.Mesh}>()
  const feelers=new Map<T.Group,number>()
  const supports = new Map<T.Group,{triangle:Contact[],mesh:T.Mesh,retractable:boolean}>()
  function supportAppendage(joint:T.Group, mesh:T.Mesh,retractable=false) {
    supports.set(joint,{triangle:anchors[appendages.indexOf(joint)].triangle,mesh,retractable})
  }
  const fans = new Map<T.Group, {side: number, row: number, mesh: T.Mesh}>()
  // Sample the same triangle in every morph so the roots follow the moving skin.
  function mountOnBody(u: number, v: number, inset: number) {
    const row = u*rings, column = T.MathUtils.euclideanModulo(v,1)*slices
    const r = Math.floor(row), c = Math.floor(column)
    const k=r*(slices+1)+c, du=row-r, dv=column-c
    const triangle=(du+dv<=1
      ? [[k,1-du-dv],[k+slices+1,du],[k+1,dv]]
      : [[k+slices+2,du+dv-1],[k+slices+1,1-dv],[k+1,1-du]])
      .map(([index,weight])=>({index,ring:Math.floor(index/(slices+1)),weight}))
    function sample(attribute:T.BufferAttribute|T.InterleavedBufferAttribute) {
      const point=new T.Vector3()
      for (const {index,weight} of triangle) point.addScaledVector(offset.fromBufferAttribute(attribute,index),weight)
      return point
    }
    const rest=sample(position)
    rest.y-=inset
    anchors.push({rest,offsets:geometry.morphAttributes.position!.map(sample),triangle})
    const joint=new T.Group()
    joint.position.copy(rest)
    slug.add(joint)
    appendages.push(joint)
    return joint
  }
  const horn = leaf ? createLeafRhinophore() : createRhinophore(species)
  const skin = new T.MeshStandardMaterial({vertexColors:true,roughness:.37,side:T.DoubleSide})
  const oral = cerata ? (surface ? createTentacle(.20,.038,0xa9c1cb,0x6886b3)
    : createTentacle(.53,.046,0xc889c7,0xffefd9)) : undefined
  for (const side of [-1,1]) {
    const mesh = new T.Mesh(horn,skin)
    mesh.rotation.x = side*(leaf ? .78 : .20)
    mesh.rotation.z = leaf ? -.7 : -.12
    const hornJoint = mountOnBody(.85,side*.105,leaf ? .065 : .035)
    hornJoint.add(mesh)
    horns.set(hornJoint,{side,mesh})
    if (leaf) supportAppendage(hornJoint,mesh)
    if (oral) {
      const feeler = new T.Mesh(oral,skin)
      feeler.rotation.set(side*.65,0,-.98)
      const joint = mountOnBody(.945,side*.17,.014)
      joint.add(feeler)
      feelers.set(joint,side)
      if (!surface) supportAppendage(joint,feeler)
    }
  }
  if(cerata){
    const bases=surface?[.59,-.08,-.68]:[.57,.26,-.08,-.42,-.73]
    for(const [i,x] of bases.entries()) for(const side of [-1,1]){
      const fan=createCerataFan(surface,side,surface ? .87-i*.14 : .67-i*.08,i)
      const joint=mountOnBody(x/2.6+.5,side*.155,.023)
      const mesh = new T.Mesh(fan,skin)
      joint.add(mesh)
      fans.set(joint,{side,row:i,mesh})
      if(!surface) supportAppendage(joint,mesh)
    }
  }else if(!leaf){
    const plume = species==='verconis' ? createGillPlume(0x0b236a,0x4cabff)
      : dancer ? createGillPlume(0xc32921,0xffe3ce)
      : species==='anna' ? createGillPlume(0xf4820b,0xffef9e) : createGillPlume(0xe84515,0xffcf71)
    const gillSkin=new T.MeshStandardMaterial({vertexColors:true,roughness:.40})
    const plumeCount=dancer ? 6 : species==='anna' ? 9 : 7
    for(let i=0;i<plumeCount;i++){
      const a=(i+.14*Math.sin(2.2*i))*2*Math.PI/plumeCount
      const radius = dancer ? .17 : .089
      const u = .5+((species==='verconis' ? -.20 : -.54)+radius*Math.cos(a))/2.6
      const joint = mountOnBody(u,(dancer ? .047 : .030)*Math.sin(a),.023)
      const gill=new T.Mesh(plume,gillSkin)
      gill.rotation.order='YXZ'
      gill.rotation.y=-a
      const length=.91+.11*Math.sin(a+1)+.065*Math.cos(3*a+rhythm)
      const spread=dancer ? 1.25 : species==='anna' ? .83 : 1
      gill.scale.set(length*spread,length*(dancer ? 1.15 : 1),length*spread)
      joint.add(gill)
      gills.set(joint,{angle:a,mesh:gill})
    }
    for (const side of [-1,1]) {
      const lobe=new T.Mesh(createOralLobe(species,side),skin)
      const joint=mountOnBody(.924,side*.316,.009)
      joint.add(lobe)
      feelers.set(joint,side)
      supportAppendage(joint,lobe,true)
    }
  }
  let movingSupports=false, probe=0, arch=0
  function poseBody(phase: number, strength = 1, crossflow = 0, grasp = 0, steering = 0, reflex=0,
    motion?:{probe?:number,stroke?:number,tailTurn?:number,fanPulse?:readonly number[],footPhase?:number,swimPhase?:number}) {
    // Keep the planted foot still during rest. Gills can continue to breathe.
    const stroke=motion?.stroke ?? 0
    const gait = surface ? strength*(1-.86*grasp) : Math.max(0,(strength-.08)/.92)*(1-stroke)
    const footPhase=motion?.footPhase ?? phase
    body.morphTargetInfluences![0] = gait*Math.cos(footPhase)
    body.morphTargetInfluences![1] = gait*Math.sin(footPhase)
    body.morphTargetInfluences![2]=motion?.tailTurn ?? (surface ? crossflow : steering)
    body.morphTargetInfluences![3]=steering
    probe=motion?.probe ?? 0
    if (surface) body.morphTargetInfluences![4]=grasp+.27*reflex*(1-grasp)
    if (dancer) {
      const beat=motion?.swimPhase ?? phase
      arch=stroke*Math.sin(beat)
      body.morphTargetInfluences![4]=stroke*Math.cos(2*beat)
      body.morphTargetInfluences![5]=stroke*Math.sin(2*beat)
      body.morphTargetInfluences![6]=stroke
    }
    const breath=3*phase+rhythm+.32*Math.sin(phase+rhythm)
    if (skirt) {
      // The three squared weights sum to one. Blend out the small ripples
      // as a swimming stroke takes over, or the animal draws in on touch.
      const lift=(1-.48*gait)*(1-stroke)*(1-.86*reflex)
      for (let k=0;k<rimPhases.length;k++) {
        const weight=1+Math.cos(breath-rimPhases[k])
        body.morphTargetInfluences![rimStart+k]=lift*weight*weight/4.5
      }
    }
    movingSupports=supports.size>0 && reflex>0
    appendages.forEach((joint, i) => {
      const {rest:anchor,offsets}=anchors[i]
      joint.position.copy(anchor)
      for (let j=0;j<offsets.length;j++) joint.position.addScaledVector(offsets[j],body.morphTargetInfluences![j])
      const swing=supports.has(joint) ? gait : strength
      joint.rotation.x=swing*.13*Math.sin(phase+2*anchor.x+anchor.z)
      const rhinophore=horns.get(joint)
      if (rhinophore) {
        const {side:horn,mesh}=rhinophore
        const search=phase*2+rhythm+horn*1.2+.45*Math.sin(3*phase+horn)
        const freedom=leaf ? Math.max(gait,reflex) : 1
        joint.rotation.x+=freedom*(horn*.135*Math.sin(search)+.12*steering)
        joint.rotation.z=T.MathUtils.lerp(freedom*(.11*Math.cos(search+horn)+.28*reflex)+.32*probe,1.20,stroke)
        if (!leaf) joint.scale.y=1-.46*reflex
        if (skirt) {
          // The club follows the base a little later. Reach farther on a
          // head sweep and curl both tips backwards when startled.
          const scan=horn*(.48+.32*probe)*Math.sin(search-.82)+.32*steering
          const flex=T.MathUtils.clamp(scan,-1,1)*(1-reflex)
          const weights=mesh.morphTargetInfluences!
          weights[0]=Math.max(0,-flex)
          weights[1]=Math.max(0,flex)
          weights[2]=reflex
        }
      }
      const feeler=feelers.get(joint)
      if (feeler) {
        joint.rotation.z=.32*probe
        joint.rotation.x+=feeler*swing*.19*Math.cos(breath+feeler)
        joint.rotation.y=swing*(.18*Math.sin(2*phase+feeler)+.22*steering)+feeler*.22*reflex
      }
      const gill=gills.get(joint)
      if (gill) {
        const {angle,mesh}=gill
        const timing=breath+.75*Math.cos(angle)+.28*Math.sin(3*angle+rhythm)
        const pulse=Math.sin(timing)
        mesh.rotation.z=.12*Math.sin(2*angle+.7)+.19*pulse+.46*reflex
        mesh.rotation.x=.11*Math.sin(timing-.7)*Math.cos(2*angle+rhythm)
        // Tips follow the base with a delay. The outside of a turn trails
        // further back, and the whole plume draws in on a wake response.
        const flex=.39+.29*Math.sin(timing-.85)+.12*steering*Math.sin(angle)
        mesh.morphTargetInfluences![0]=T.MathUtils.lerp(flex,1,reflex)
        joint.scale.setScalar((1-.06*pulse)*(1-.38*reflex))
      }
      const fan = fans.get(joint)
      if (fan && !surface) {
        const wave=breath+3*anchor.x+.45*fan.side
        joint.rotation.z=gait*.16*Math.sin(wave)+.24*reflex
        fan.mesh.morphTargetInfluences![0]=T.MathUtils.lerp(gait*(.4+.36*Math.sin(wave-.8)),1,reflex)
      } else if (fan) {
        const {side,row,mesh} = fan
        const pulse=motion?.fanPulse?.[row] ?? reflex
        // The anterior pair rows. The smaller posterior pairs mainly trail
        // in the current and recover a little later.
        const effort=strength*(row===0 ? 1 : row===1 ? .47 : .26)
        const wave=phase+.65*anchor.x+side*.09-.22*row
        // The tips lag behind each sweep. Draw in the upstream fingers
        // first, then open them again as the water runs off the fan.
        const flow=side*crossflow*(1-grasp)
        const curl=.33+.16*effort-Math.min(.43,effort)*Math.cos(wave+.36)
        const fold=T.MathUtils.lerp(curl,flow>0 ? 1 : 0,.58*Math.abs(flow))
        const sweep=.24*crossflow+side*(-.76*effort*Math.sin(wave-.18)-.53*pulse)
        const flex=joint.rotation.x+side*(effort*.26*Math.cos(wave)+.38*pulse)
        // Only the front pair cups the meal. Keep their grip independent
        // of the current while the other two pairs continue balancing.
        const grip=row===0 ? grasp : 0
        mesh.scale.setScalar(1-.13*grip-.16*pulse*(1-grip))
        mesh.morphTargetInfluences![0]=T.MathUtils.lerp(T.MathUtils.lerp(fold,1,pulse),.16,grip)
        joint.rotation.y=T.MathUtils.lerp(sweep,side*1.38,grip)
        joint.rotation.x=T.MathUtils.lerp(flex,-side*.25,grip)
      }
    })
  }
  const settle=createGroundContact(slug,model,appendages,anchors,supports)
  function settleOnGround(heightAt:(x:number,z:number)=>number,swim=0,swimHeight?:number) {
    settle(heightAt,swim,swimHeight,probe,arch,movingSupports)
  }
  const lips=species==='blue' ? new T.Mesh(new T.SphereGeometry(.13,14,8),
    new T.MeshStandardMaterial({color:0xedbb70,roughness:.66})) : undefined
  if (lips) {
    lips.visible=false
    slug.add(lips)
  }
  const biteDirection=new T.Vector3(), forward=new T.Vector3(1,0,0)
  const middleRing=rings/2*(slices+1)
  const footRadius=Math.abs(position.getZ(middleRing+3*slices/8)-position.getZ(middleRing+5*slices/8))/2
  function footPosition(target:T.Vector3,t=.5,across=0) {
    const index=Math.round(rings*t)*(slices+1)+Math.round(slices*(.5+across))
    return slug.localToWorld(body.getVertexPosition(index,target))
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
    if (length>blueBiteReach) return false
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
    if (body.material.bumpMap!==skinGrain) body.material.bumpMap?.dispose()
    for (const geometry of geometries) geometry.dispose()
    for (const material of materials) material.dispose()
  }
  return {slug, poseBody, poseBite, mouthPosition, footPosition, footRadius, settleOnGround, viewSamples, viewBounds,
    setDetail:createAppendageDetail(slug), dispose}
}
