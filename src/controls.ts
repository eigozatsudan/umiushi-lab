import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Spherical, Vector2, Vector3, type PerspectiveCamera } from 'three'

export const waterlinePolarLimit=Math.PI*.62

function onViewDrag(canvas:HTMLCanvasElement, onDrag:()=>void) {
  const pointers=new Map<number,Vector2>()
  const start=new Vector2(), center=new Vector2()
  function midpoint() {
    center.set(0,0)
    for (const point of pointers.values()) center.add(point)
    return center.divideScalar(pointers.size || 1)
  }
  // Compare endpoints while the same fingers are down. During a pinch the
  // browser delivers each finger's move separately, even for a fixed midpoint.
  function finishSegment() {
    if (pointers.size>0 && pointers.size<=2 && midpoint().distanceTo(start)>6) onDrag()
  }
  canvas.addEventListener('pointerdown',event=>{
    if (event.button!==0 && event.button!==2) return
    finishSegment()
    pointers.set(event.pointerId,new Vector2(event.clientX,event.clientY))
    start.copy(midpoint())
  })
  canvas.addEventListener('pointermove',event=>{
    pointers.get(event.pointerId)?.set(event.clientX,event.clientY)
  })
  function release(event:PointerEvent) {
    const point=pointers.get(event.pointerId)
    if (!point) return
    if (event.type==='pointerup') point.set(event.clientX,event.clientY)
    finishSegment()
    pointers.delete(event.pointerId)
    start.copy(midpoint())
  }
  canvas.addEventListener('pointerup',release,true)
  canvas.addEventListener('pointercancel',release,true)
}

export function createControls(camera:PerspectiveCamera,canvas:HTMLCanvasElement,onManualMove:()=>void){
  const controls=new OrbitControls(camera,canvas)
  controls.target.set(0,1,0)
  controls.enableDamping=true
  controls.minDistance=2.2
  controls.maxDistance=24
  controls.maxPolarAngle=Math.PI*.48
  const step = Math.PI/24
  const orbit = new Spherical()
  const offset = new Vector3()
  onViewDrag(canvas,onManualMove)
  canvas.addEventListener('keydown',event=>{
    if (event.altKey || event.ctrlKey || event.metaKey) return
    let horizontal=0, vertical=0
    switch (event.key) {
      case 'ArrowLeft': horizontal=-1; break
      case 'ArrowRight': horizontal=1; break
      case 'ArrowUp': vertical=1; break
      case 'ArrowDown': vertical=-1; break
      default: return
    }
    event.preventDefault()
    controls.dispatchEvent({type:'start'})
    onManualMove()
    if (event.shiftKey) {
      const viewHeight=2*controls.getDistance()*Math.tan(camera.fov*Math.PI/360)
      offset.set(horizontal,vertical,0).applyQuaternion(camera.quaternion).multiplyScalar(viewHeight*.05)
      controls.target.add(offset)
      camera.position.add(offset)
    } else {
      orbit.setFromVector3(offset.subVectors(camera.position,controls.target))
      orbit.theta+=horizontal*step
      orbit.phi=Math.max(controls.minPolarAngle,Math.min(controls.maxPolarAngle,orbit.phi-vertical*step))
      camera.position.copy(controls.target).add(offset.setFromSpherical(orbit.makeSafe()))
    }
    controls.update()
    controls.dispatchEvent({type:'end'})
  })
  controls.update()
  return controls
}
