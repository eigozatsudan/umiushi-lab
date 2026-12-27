import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Spherical, Vector2, Vector3, type PerspectiveCamera } from 'three'
import {dragThreshold, tankPoint} from './tankTap.ts'

export const waterlinePolarLimit=Math.PI*.62

// OrbitControls reads page coordinates for touch and client coordinates for
// mouse input. Rotate just its drag deltas, keeping native events for picking.
function orbitInput(canvas:HTMLCanvasElement) {
  const listeners=new Map<EventListener,EventListener>()
  let rotatedBounds:DOMRect|undefined
  return {
    style:canvas.style,
    get clientHeight() { return canvas.clientHeight },
    get clientWidth() { return canvas.clientWidth },
    getRootNode:()=>canvas.getRootNode(),
    getBoundingClientRect:()=>canvas.getBoundingClientRect(),
    setPointerCapture:(id:number)=>canvas.setPointerCapture(id),
    releasePointerCapture:(id:number)=>canvas.releasePointerCapture(id),
    addEventListener(type:string,listener:EventListener,options?:AddEventListenerOptions) {
      if (type==='pointerdown' || type==='pointermove') {
        const handle=listener
        listener=event=>{
          const pointer=event as PointerEvent
          // Keep one coordinate system for the drag, even across a resize.
          if (type==='pointerdown' && pointer.isPrimary) {
            rotatedBounds=canvas.closest('.rotated') ? canvas.getBoundingClientRect() : undefined
          }
          if (!rotatedBounds) return handle(event)
          const {x,y}=tankPoint(pointer.clientX,pointer.clientY,rotatedBounds,true)
          handle(new PointerEvent(type,{
            clientX:x,clientY:y,
            pointerType:pointer.pointerType,pointerId:pointer.pointerId,button:pointer.button,
            ctrlKey:pointer.ctrlKey,metaKey:pointer.metaKey,shiftKey:pointer.shiftKey,
          }))
        }
        listeners.set(handle,listener)
      }
      canvas.addEventListener(type,listener,options)
    },
    removeEventListener(type:string,listener:EventListener) {
      canvas.removeEventListener(type,listeners.get(listener) ?? listener)
      listeners.delete(listener)
    },
  } as HTMLElement
}

function onViewDrag(canvas:HTMLCanvasElement, onDrag:()=>void, signal:AbortSignal) {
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
    if (pointers.size>0 && pointers.size<=2 && midpoint().distanceTo(start)>dragThreshold) onDrag()
  }
  canvas.addEventListener('pointerdown',event=>{
    if (event.button!==0 && event.button!==2) return
    finishSegment()
    pointers.set(event.pointerId,new Vector2(event.clientX,event.clientY))
    start.copy(midpoint())
  },{signal})
  canvas.addEventListener('pointermove',event=>{
    pointers.get(event.pointerId)?.set(event.clientX,event.clientY)
  },{signal})
  function release(event:PointerEvent) {
    const point=pointers.get(event.pointerId)
    if (!point) return
    if (event.type==='pointerup') point.set(event.clientX,event.clientY)
    finishSegment()
    pointers.delete(event.pointerId)
    start.copy(midpoint())
  }
  canvas.addEventListener('pointerup',release,{capture:true,signal})
  canvas.addEventListener('pointercancel',release,{capture:true,signal})
}

class TankControls extends OrbitControls {
  readonly inputs=new AbortController()

  override dispose() {
    this.inputs.abort()
    super.dispose()
  }
}

export function createControls(camera:PerspectiveCamera,canvas:HTMLCanvasElement,onManualMove:()=>void,orbitMenu?:HTMLElement) {
  const controls=new TankControls(camera,orbitInput(canvas))
  const {signal}=controls.inputs
  controls.target.set(0,1,0)
  controls.enableDamping=true
  controls.minDistance=2.2
  controls.maxDistance=24
  controls.maxPolarAngle=Math.PI*.48
  const step=Math.PI/24
  const orbit=new Spherical()
  const offset=new Vector3()
  onViewDrag(canvas,onManualMove,signal)

  // Buttons advance two keyboard steps. Both share the tracking and zoom
  // bookkeeping that OrbitControls brackets with start/end during a drag.
  function move(direction:string,steps:number,pan=false) {
    let horizontal=0, vertical=0
    switch (direction) {
      case 'left': horizontal=-steps; break
      case 'right': horizontal=steps; break
      case 'up': vertical=steps; break
      case 'down': vertical=-steps; break
      default: return false
    }
    controls.dispatchEvent({type:'start'})
    onManualMove()
    if (pan) {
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
    return true
  }
  orbitMenu?.querySelectorAll('button').forEach(button=>{
    button.addEventListener('click',()=>move(button.value,2),{signal})
  })
  canvas.addEventListener('keydown',event=>{
    if (event.altKey || event.ctrlKey || event.metaKey || !event.key.startsWith('Arrow')) return
    if (move(event.key.slice(5).toLowerCase(),1,event.shiftKey)) event.preventDefault()
  },{signal})
  controls.update()
  return controls
}
