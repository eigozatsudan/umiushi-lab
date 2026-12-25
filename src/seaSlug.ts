import * as T from 'three'
import {appendLeafVertex, createLeafRhinophore} from './leafSlug.ts'
import {createMantleSkin, mantleRoughness, skinGrain} from './mantleSkin.ts'
import {createRhinophore, createTentacle, createGillPlume, createCerataFan, createOralLobe} from './slugDetails.ts'

import {blueBiteReach, type Species} from './species.ts'

// Breadth of the mantle, height of the back and depth of the folds above the foot.
const profiles = {
  blue:     {breadth:.86, height:1.12, fold:.073, waves:24},
  anna:     {breadth:1.01,height:.97,  fold:.088, waves:19},
  verconis: {breadth:.68, height:1.20, fold:.038, waves:17},
  dancer:   {breadth:1.44,height:.89,  fold:.22,  waves:22},
}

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
  const skirt=!leaf && !cerata
  const rings = dancer ? 84 : leaf ? 60 : 40, slices = dancer ? 56 : 40
  const rhythm=(variant%197)*2.39996
  const chin=new Float32Array(rings+1)
  for (let i = 0; i <= rings; i++) {
    // Slow the longitudinal spacing to zero at the pole. The foremost
    // rings turn under the head instead of continuing down to the sole.
    const section=i/rings
    const front=T.MathUtils.clamp((section-.85)/.15,0,1)
    const u=section+.15*front*front*(1-front)
    const head=T.MathUtils.smoothstep(u,.57,.9)
    const width = i===rings ? 0 : Math.sin(Math.PI*u)**(dancer ? .42 : .56-.17*head)*(.48+.22*u)
    // Keep the blue slug's mouth low against the rock for grazing.
    const bend = (species==='blue' ? .15 : .18-.07*head)*Math.sin(5*u)
    chin[i]=(species==='blue' ? .012 : skirt ? .115 : .045)*front**5
    for (let j = 0; j <= slices; j++) {
      const a = j / slices * Math.PI * 2, s = Math.sin(a), c = Math.cos(a)
      if (leaf) {
        appendLeafVertex(pos,u,s,c)
      } else if (cerata) {
        const taper = .52+.48*T.MathUtils.smoothstep(u,0,.52)
        const cheek=1+.28*head
        pos.push((u-.5)*2.6,.09+width*(.19+.36*c)*cheek,width*.37*taper*cheek*s+bend)
      } else {
        const {breadth,height,fold,waves}=profiles[species]
        const mantle=T.MathUtils.smoothstep(u,.075,.23)
        const edge=mantle*(1-T.MathUtils.smoothstep(u,.84,1))
        const phase=waves*u+1.6*s+.8*Math.sin(6*u+rhythm)+.4*Math.sin(rhythm)
        const ripple=fold*(Math.sin(phase)+.29*Math.sin(2*phase-3*s))
        const rim=Math.abs(s)**(dancer ? 3 : 6)*edge
        // Roll the free lip back underneath itself, then flare out again
        // into a wide, flat foot. Only the exposed rim carries the folds.
        const under=T.MathUtils.smoothstep(-c,0,.33)
        const sole=T.MathUtils.smoothstep(-c,.44,.86)
        const tuck=edge*under*(.46-.54*sole)
        const radius=width*breadth*(.45+.55*mantle)*(1-tuck+rim*(.13+.65*ripple))
        const dome=.3+.62*c-.08*c**3+.11*edge*under*(1-sole)
        const y=.09+width*(height*dome*(.56+.44*mantle)+rim*(ripple+.063))
        const curl=dancer ? .12*rim*Math.sin(phase)*width : -.48*head*width**1.6*s*s
        pos.push((u-.5)*2.6+curl,y,bend+radius*s)
      }
      // Keep equal UV space for the curved sections near the mouth.
      uvs.push(section,j/slices)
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
  const rimLift=dancer ? .15 : .092
  function addPose(phase:number|'head'|'tail',mode:'crawl'|'swim'|'rim'='crawl') {
    const pose = position.clone()
    for (let i = 0; i < pose.count; i++) {
      const x = position.getX(i)
      const angle=2*Math.PI*(i % (slices+1))/slices
      const side = Math.sin(angle)
      const width = Math.sin(Math.PI*Math.floor(i/(slices+1))/rings)
      if (typeof phase==='string') {
        const bend=phase==='head' ? (surface ? .18 : -.22)*T.MathUtils.smoothstep(x,-.25,1.3)
          : surface ? .32*T.MathUtils.smoothstep(-x,.32,1.3)
          : -.18*T.MathUtils.smoothstep(-x,.08,1.3)
        pose.setZ(i,position.getZ(i)+bend)
        continue
      }
      if (mode==='rim') {
        // Confine the wave to the free edge between the dorsal attachments
        // and oral lobes. Positive lifts keep the fitted underside unchanged.
        const edge=T.MathUtils.smoothstep(Math.abs(side),.74,.99)*T.MathUtils.smoothstep(Math.cos(angle),-.23,.04)
        const crest=.5+.5*Math.cos(phase+4.6*x+1.14*side+.42*Math.sin(8*x+side))
        pose.setY(i,position.getY(i)+rimLift*width*edge*crest**2)
        continue
      }
      if (mode==='swim') {
        // The two wings paddle together. The crest travels from head to tail,
        // with the thinnest lip curling a little behind the rest of the wing.
        const edge=width*side**4
        const beat=phase+3.35*x+.28*side-.65*side**2
        pose.setY(i,position.getY(i)+.42*edge*Math.sin(beat))
        pose.setZ(i,position.getZ(i)+.095*side*edge*Math.cos(beat))
        continue
      }
      if (surface) {
        // An inverted drifter bends along its spine, with the long free
        // tail sweeping farther and later than the head.
        const tail=T.MathUtils.smoothstep(-x,-.25,1.3)
        const wave=phase+3.12*x
        const sway=(.175+.16*tail)*Math.sin(wave)
        const lift=(.115+.07*tail)*Math.cos(wave)
        // Tilt the section with the spine. Its two flanks then travel
        // different distances instead of sliding sideways in parallel.
        const ring=i-i%(slices+1)
        const y=position.getY(i)-.5*(position.getY(ring)+position.getY(ring+slices/2))
        const z=position.getZ(i)-position.getZ(ring)
        const tilt=3.12*(y*(.115+.07*tail)*Math.sin(wave)-z*(.175+.16*tail)*Math.cos(wave))
        pose.setXYZ(i,x+tilt,position.getY(i)+lift,position.getZ(i)+sway)
        continue
      }
      // A shortening section broadens as the muscular wave travels towards the tail.
      const wave=phase+2.7*x
      // The sole shortens in sections. Its sides bulge where the foot
      // contracts, while the mantle above travels a much shorter distance.
      const sole=width*T.MathUtils.smoothstep(-Math.cos(angle),.26,.85)
      const swell=-(.045*width+.056*sole)*side*Math.cos(wave)
      const flutter = (dancer ? .11 : .08)*width*side**4*Math.sin(phase + 4*x + side)
      // Roll the leaf folds towards the dorsal groove in a staggered wave.
      const roll=leaf ? width*side**6*(1-T.MathUtils.smoothstep(x,.25,.76))*Math.sin(phase+3*x+.7*side) : 0
      const sweep=(.095+.045*x*x)*Math.sin(phase+1.8*x)
      pose.setXYZ(i,x+(.045+.085*sole)*Math.sin(wave),position.getY(i)+.016*Math.cos(wave)+flutter+.09*roll,
        position.getZ(i)+sweep+swell-.145*side*roll)
    }
    const bent = new T.BufferGeometry()
    bent.setIndex(geometry.index)
    bent.setAttribute('position', pose)
    const bentNormal = mantleNormals(bent)
    for (let i = 0; i < pose.count; i++) {
      pose.setXYZ(i, pose.getX(i)-position.getX(i), pose.getY(i)-position.getY(i), pose.getZ(i)-position.getZ(i))
      bentNormal.setXYZ(i, bentNormal.getX(i)-normal.getX(i), bentNormal.getY(i)-normal.getY(i), bentNormal.getZ(i)-normal.getZ(i))
    }
    geometry.morphAttributes.position!.push(pose)
    geometry.morphAttributes.normal!.push(bentNormal)
  }
  addPose(0)
  addPose(Math.PI/2)
  addPose('tail')
  addPose('head')
  if (dancer) {
    addPose(0,'swim')
    addPose(Math.PI/2,'swim')
  }
  const rimStart=geometry.morphAttributes.position.length
  const rimPhases=[0,2*Math.PI/3,4*Math.PI/3]
  if (skirt) for (const phase of rimPhases) addPose(phase,'rim')
  const body = new T.Mesh(geometry, new T.MeshStandardMaterial({
    ...createMantleSkin(variant,species), bumpScale:skirt ? .010 : .0045,
    roughness:surface ? .76 : leaf ? .98 : dancer ? .87 : .86, roughnessMap:mantleRoughness, side:T.DoubleSide,
  }))
  slug.add(body)
  const appendages: T.Group[] = []
  type Contact={index:number,ring:number,weight:number}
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
  let movingSupports=false, probe=0
  function poseBody(phase: number, strength = 1, crossflow = 0, grasp = 0, steering = 0, reflex=0,
    motion?:{probe?:number,stroke?:number,tailTurn?:number,fanPulse?:readonly number[]}) {
    // Keep the planted foot still during rest. Gills can continue to breathe.
    const gait = surface ? strength*(1-.68*grasp) : Math.max(0,(strength-.08)/.92)
    body.morphTargetInfluences![0] = gait*Math.cos(phase)
    body.morphTargetInfluences![1] = gait*Math.sin(phase)
    body.morphTargetInfluences![2]=motion?.tailTurn ?? (surface ? crossflow : steering)
    body.morphTargetInfluences![3]=steering
    probe=motion?.probe ?? 0
    const stroke=motion?.stroke ?? 0
    if (dancer) {
      body.morphTargetInfluences![4]=stroke*Math.cos(phase)
      body.morphTargetInfluences![5]=stroke*Math.sin(phase)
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
        joint.rotation.z=freedom*(.11*Math.cos(search+horn)+.28*reflex)+.32*probe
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
        const wave=phase+.65*anchor.x+side*.09
        // The tips lag behind each sweep. Draw in the upstream fingers
        // first, then open them again as the water runs off the fan.
        const flow=side*crossflow*(1-grasp)
        const curl=.5-Math.min(.5,strength)*Math.cos(wave+.36)
        const fold=T.MathUtils.lerp(curl,flow>0 ? 1 : 0,.58*Math.abs(flow))
        const sweep=.24*crossflow+side*(-.76*strength*Math.sin(wave+.48)-.53*pulse)
        const flex=joint.rotation.x+side*(strength*.4*Math.cos(wave)+.38*pulse)
        // Only the front pair cups the meal. Keep their grip independent
        // of the current while the other two pairs continue balancing.
        const grip=row===0 ? grasp : 0
        mesh.scale.setScalar(1-.13*grip-.16*pulse*(1-grip))
        mesh.morphTargetInfluences![0]=T.MathUtils.lerp(T.MathUtils.lerp(fold,1,pulse),.16,grip)
        joint.rotation.y=T.MathUtils.lerp(sweep,side*1.38,grip)
        joint.rotation.x=T.MathUtils.lerp(flex,-side*.12,grip)
      }
    })
  }
  // Fit a lateral slope to each section while preserving its vertical thickness.
  const rest = position.clone()
  // Enclose both signs of the two blended morphs, including poses between targets.
  const [poseA,poseB,tailPose,turnPose,strokeA,strokeB] = geometry.morphAttributes.position!
  let poseRadius = 0
  for (let i=0; i<rest.count; i++) {
    const x=Math.abs(rest.getX(i))+Math.hypot(poseA.getX(i),poseB.getX(i))
    const y=Math.abs(rest.getY(i))+Math.hypot(poseA.getY(i),poseB.getY(i))+(dancer ? Math.hypot(strokeA.getY(i),strokeB.getY(i)) : 0)
    const z=Math.abs(rest.getZ(i))+Math.hypot(poseA.getZ(i),poseB.getZ(i))
      +Math.abs(turnPose?.getZ(i) ?? 0)+Math.abs(tailPose?.getZ(i) ?? 0)
      +(dancer ? Math.hypot(strokeA.getZ(i),strokeB.getZ(i)) : 0)
    poseRadius=Math.max(poseRadius,Math.hypot(x,y,z))
  }
  if (skirt) poseRadius+=rimLift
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
  const supportRotation=new T.Quaternion()
  let launchHeight: number | undefined
  let restingContact: {
    heightAt:(x:number,z:number)=>number, x:number, z:number, heading:number, scale:number,
    y:number, jointHeights:number[],
  } | undefined
  function settleOnGround(heightAt: (x:number,z:number)=>number, swim = 0, swimHeight?: number) {
    const scale = slug.scale.x
    const {x,z}=slug.position, heading=slug.rotation.y
    const [weightA,weightB,tailTurn,steering=0,beatA=0,beatB=0] = body.morphTargetInfluences!
    const beating=dancer && (beatA!==0 || beatB!==0)
    const resting=!movingSupports && !beating && !probe && swim===0 && weightA===0 && weightB===0 && steering===0 && tailTurn===0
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
        +(tailTurn ? tailTurn*tailPose.getZ(i) : 0)
        +(beating ? beatA*strokeA.getZ(i)+beatB*strokeB.getZ(i) : 0)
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
          +(beating ? beatA*strokeA.getY(i)+beatB*strokeB.getY(i) : 0)
        lift=Math.max(lift,groundAtVertex(i)-y-slopes[ring]*lateralOffset[i])
      }
      lifts[ring]=lift+chin[ring]
    }
    // Projecting rhinophores, oral tentacles and cerata can reach a ledge before the foot.
    for (const [joint,{triangle,mesh,retractable}] of supports) {
      if (retractable) continue
      let support = -Infinity
      // Test the flexed cerata, including a wake response before the first step.
      supportRotation.multiplyQuaternions(joint.quaternion,mesh.quaternion)
      for (let i=0;i<mesh.geometry.attributes.position.count;i++) {
        mesh.getVertexPosition(i,offset).applyQuaternion(supportRotation).add(joint.position)
        const wx=slug.position.x+scale*(cos*offset.x+sin*offset.z)
        const wz=slug.position.z+scale*(cos*offset.z-sin*offset.x)
        support=Math.max(support,heightAt(wx,wz)/scale-offset.y)
      }
      for (const {ring,index,weight} of triangle) support-=weight*slopes[ring]*lateralOffset[index]
      for (const {ring,weight} of triangle) if (weight>0) lifts[ring]=Math.max(lifts[ring],support)
    }
    // Bridge abrupt changes between adjacent sections without lowering any foot.
    const maxStep=2.6/rings
    for(let r=1;r<=rings;r++) lifts[r]=Math.max(lifts[r],lifts[r-1]-maxStep)
    for(let r=rings-1;r>=0;r--) lifts[r]=Math.max(lifts[r],lifts[r+1]-maxStep)
    // Lift only the leading third above the solved surface. The middle of
    // the foot remains planted even when the nose is already on a ledge.
    if (probe) {
      for (let r=Math.ceil(rings*.64);r<=rings;r++) {
        lifts[r]+=.34*probe*T.MathUtils.smoothstep(r/rings,.64,1)
      }
    }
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
      // A curled rim moves vertices along X, so X alone cannot identify the ring.
      for (const {index,weight} of anchors[i].triangle) {
        joint.position.y+=weight*(grounded.getY(index)-rest.getY(index))
      }
      // Tuck the soft oral lobe at a steep face or when a turn would extend
      // it beyond the clearance reserved by the feeding route.
      // Lifting the whole head here would pull the mouth away from its bite.
      const support=supports.get(joint)
      if (!support?.retractable) return
      const {mesh}=support
      supportRotation.multiplyQuaternions(joint.quaternion,mesh.quaternion)
      function clears(extension:number) {
        for (let j=0;j<mesh.geometry.attributes.position.count;j++) {
          mesh.getVertexPosition(j,offset).applyQuaternion(supportRotation).multiplyScalar(extension).add(joint.position)
          if (offset.x**2+offset.z**2>slug.userData.crawlRadius**2) return false
          const wx=x+scale*(cos*offset.x+sin*offset.z)
          const wz=z+scale*(cos*offset.z-sin*offset.x)
          if (slug.position.y+scale*offset.y<heightAt(wx,wz)) return false
        }
        return true
      }
      let extension=1
      if (!clears(1)) {
        let upper=1
        extension=0
        for (let step=0;step<6;step++) {
          const mid=(extension+upper)/2
          if (clears(mid)) extension=mid
          else upper=mid
        }
      }
      joint.scale.setScalar(extension)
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
  function footPosition(target:T.Vector3,t=.5) {
    return slug.localToWorld(body.getVertexPosition(Math.round(rings*t)*(slices+1)+slices/2,target))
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
  return {slug, poseBody, poseBite, mouthPosition, footPosition, footRadius, settleOnGround, viewSamples, viewBounds, dispose}
}
