import * as T from 'three'
import type {createSlugBody} from './slugBody.ts'

export type Contact={index:number,ring:number,weight:number}
type Support={triangle:Contact[],mesh:T.Mesh,retractable:boolean}

export function createGroundContact(slug:T.Group,model:ReturnType<typeof createSlugBody>,
  appendages:T.Group[],anchors:{triangle:Contact[]}[],supports:Map<T.Group,Support>) {
  const {body,geometry,position:rest,normal,rings,slices,chin,surface,dancer,skirt,rimLift}=model
  const offset=new T.Vector3()
  // Enclose both signs of the two blended morphs, including poses between targets.
  const [poseA,poseB,tailPose,turnPose,strokeA,strokeB,spreadPose] = geometry.morphAttributes.position!
  let poseRadius = 0
  for (let i=0; i<rest.count; i++) {
    const x=Math.abs(rest.getX(i))+Math.hypot(poseA.getX(i),poseB.getX(i))+(surface ? Math.abs(strokeA.getX(i)) : 0)
    const y=Math.abs(rest.getY(i))+Math.hypot(poseA.getY(i),poseB.getY(i))
      +(dancer ? Math.hypot(strokeA.getY(i),strokeB.getY(i)) : surface ? Math.abs(strokeA.getY(i)) : 0)
    const z=Math.abs(rest.getZ(i))+Math.hypot(poseA.getZ(i),poseB.getZ(i))
      +Math.abs(turnPose?.getZ(i) ?? 0)+Math.abs(tailPose?.getZ(i) ?? 0)
      +(dancer ? Math.hypot(strokeA.getZ(i),strokeB.getZ(i))+Math.abs(spreadPose.getZ(i)) : 0)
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
  // Keep the original attributes as the rest pose and only copy the two
  // buffers that are changed when the foot conforms to the terrain.
  const grounded = new T.Float32BufferAttribute(rest.array,3).setUsage(T.DynamicDrawUsage)
  const groundedNormals = new T.Float32BufferAttribute(normal.array,3).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', grounded)
  geometry.setAttribute('normal', groundedNormals)
  const supportRotation=new T.Quaternion()
  let launchHeight: number | undefined
  let restingContact: {
    heightAt:(x:number,z:number)=>number, x:number, z:number, heading:number, scale:number,
    y:number, jointHeights:number[],
  } | undefined
  function settle(heightAt:(x:number,z:number)=>number, swim:number, swimHeight:number|undefined,
    probe:number, arch:number, movingSupports:boolean) {
    const scale = slug.scale.x
    const {x,z}=slug.position, heading=slug.rotation.y
    const [weightA,weightB,tailTurn,steering=0,beatA=0,beatB=0,spread=0] = body.morphTargetInfluences!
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
        +(beating ? beatA*strokeA.getZ(i)+beatB*strokeB.getZ(i)+spread*spreadPose.getZ(i) : 0)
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
        const along=2*r/rings-1
        const release = swim+.70*along*swim*(1-swim)
        // One dorsoventral flexion per two mantle waves. Keep each section
        // above its solved floor even at the bottom of a downstroke.
        const bend=arch*(.21*along*along-.06)
        lifts[r] = T.MathUtils.lerp(lifts[r],Math.max(lifts[r]+.16,cruise+bend),release)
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
  return settle
}
