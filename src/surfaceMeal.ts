import * as T from 'three'
import {disposeMeshGroup} from './disposeMeshGroup.ts'
import {clearsJelly,surfacePoint} from './surfaceDrift.ts'
import {footprintScale,waterLevel} from './tankDimensions.ts'

type MealStage='approaching'|'eating'|'finished'

export function createSurfaceMeal(slug:T.Group, progress:number, swimmers:T.Group[]) {
  const food=new T.Group()
  const bell=new T.Mesh(new T.SphereGeometry(.145,20,12),new T.MeshStandardMaterial({
    color:0x91bedd,roughness:.27,transparent:true,opacity:.83,
  }))
  bell.scale.set(1,.36,.93)
  food.add(bell)
  const fringe=new T.MeshStandardMaterial({color:0x687abe,roughness:.46})
  for (let i=0;i<10;i++) {
    const a=2*Math.PI*i/10, x=Math.cos(a), z=Math.sin(a)
    const curve=new T.CatmullRomCurve3([new T.Vector3(.115*x,0,.115*z),
      new T.Vector3(.15*x,-.055,.15*z),new T.Vector3(.12*x+.025,-.10-.05*(i%3),.13*z)])
    food.add(new T.Mesh(new T.TubeGeometry(curve,6,.009,5,false),fringe))
  }
  const track=new T.Vector2(), grasp=new T.Vector3()
  let inset=.98, age=0, mealTime=0, reach=0, stage:MealStage='approaching'
  // Float just inside the eater's own orbit slot. Closing the lateral distance
  // keeps the whole approach clear even when all twelve slots are occupied.
  function driftWithEater(progress:number) {
    surfacePoint(progress+.020/footprintScale,track,inset)
    food.position.set(track.x,waterLevel-.05+.012*Math.sin(age*1.6),track.y)
  }
  driftWithEater(progress)
  if (swimmers.some(other=>!clearsJelly(other.position.x,other.position.z,food.position,other.scale.x))) {
    disposeMeshGroup(food)
    return
  }
  function advance(seconds:number, progress:number, reduced:boolean) {
    if (!reduced) age+=seconds
    if (stage==='approaching') {
      inset=Math.max(0,inset-seconds*.12)
      driftWithEater(progress)
      grasp.set(.98,.12,-.08)
      slug.localToWorld(grasp)
      const distance=grasp.distanceTo(food.position)
      // Reach forward before contact, then continue from that opening.
      reach=.34*(1-T.MathUtils.smoothstep(distance,.23,.57))
      if (distance<.23) stage='eating'
    }
    if (stage==='eating') {
      mealTime+=seconds
      const pull=T.MathUtils.smoothstep(mealTime,0,1.4)
      const eaten=T.MathUtils.smoothstep(mealTime,1.4,5)
      driftWithEater(progress)
      const error=slug.rotation.y-food.rotation.y
      const angle=Math.atan2(Math.sin(error),Math.cos(error))
      food.rotation.y+=T.MathUtils.clamp(angle,-seconds*2.4*pull,seconds*2.4*pull)
      food.scale.setScalar(1-eaten)
      if (mealTime>=5) stage='finished'
      const nibble=reduced ? 0 : .10*pull*Math.sin(3.2*mealTime)**2
      return T.MathUtils.lerp(reach,1-nibble,pull)*(1-T.MathUtils.smoothstep(mealTime,4.2,5))
    }
    return stage==='approaching' ? reach : 0
  }
  // Resolve the final contact only after the forebody has curled down for
  // this bite. Keep the top of the shrinking bell against the actual lips.
  function holdAtMouth(mouthPosition:(out:T.Vector3)=>T.Vector3) {
    if (!mealTime) return
    mouthPosition(grasp)
    grasp.y-=.145*bell.scale.y*food.scale.x
    food.position.lerp(grasp,T.MathUtils.smoothstep(mealTime,0,1.4))
  }
  return {food,advance,holdAtMouth,get stage(){return stage},dispose:()=>disposeMeshGroup(food)}
}
