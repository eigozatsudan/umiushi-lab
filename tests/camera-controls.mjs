import assert from 'node:assert/strict'
import {PerspectiveCamera} from 'three'
import {createControls} from '../src/controls.ts'
import {createViewResolution,createViewZoom} from '../src/observationView.ts'

const zoom=createViewZoom()
zoom.remember(24,15)
assert.equal(zoom.distance(39,2.2,39),39)
assert.equal(zoom.distance(15,2.2,24),24,'A clamped fullscreen view must retain the previous zoom')
zoom.remember(31.2,39)
assert(Math.abs(zoom.distance(15,2.2,24)-12)<1e-10,'A fullscreen zoom adjustment must carry back to the panel')

const canvas=Object.assign(new EventTarget(),{
  style:{}, clientHeight:400, getRootNode(){return this}, closest(){return null},
  setPointerCapture(){}, releasePointerCapture(){},
})
const camera=new PerspectiveCamera(35,1.5,.1,80)
camera.position.set(0,2,4)
let manualMoves=0
const controls=createControls(camera,canvas,()=>manualMoves++)
function finger(type,id,x,y=150) {
  canvas.dispatchEvent(Object.assign(new Event(type),{
    pointerId:id, pointerType:'touch', isPrimary:id===1, button:0, pageX:x, clientX:x, pageY:y, clientY:y,
  }))
}
const originalDistance=controls.getDistance()
finger('pointerdown',1,100)
finger('pointerdown',2,200)
// The first finger alone temporarily moves the calculated midpoint by 15px.
finger('pointermove',1,70)
finger('pointermove',2,230)
finger('pointerup',1,70)
finger('pointerup',2,230)
assert(controls.getDistance()<originalDistance)
assert.equal(manualMoves,0,'A centered pinch must preserve automatic framing')

finger('pointerdown',1,100)
finger('pointerdown',2,200)
finger('pointermove',1,120,170)
finger('pointermove',2,240,170)
finger('pointerup',2,240,170)
finger('pointerup',1,120,170)
assert.equal(manualMoves,1,'A pinch with a displaced midpoint must allow manual framing')

finger('pointerdown',1,100)
finger('pointermove',1,125)
finger('pointerup',1,125)
assert.equal(manualMoves,2,'A one-finger orbit must allow manual framing')

function pressArrow(key,shiftKey=false) {
  const event=Object.assign(new Event('keydown',{cancelable:true}),{key,shiftKey})
  canvas.dispatchEvent(event)
  return event.defaultPrevented
}
controls.dispose()
const lastPosition=camera.position.clone()
assert(!pressArrow('ArrowRight'),'Disposed controls still intercept the keyboard')
assert(camera.position.equals(lastPosition))
finger('pointerdown',1,100)
finger('pointermove',1,125)
finger('pointerup',1,125)
assert.equal(manualMoves,2,'Disposed controls still observe drags')

// Rebinding to the same canvas must produce one move per input.
const left=Object.assign(new EventTarget(),{value:'left'})
const menu={querySelectorAll:()=>[left]}
const rebound=createControls(camera,canvas,()=>manualMoves++,menu)
const start=camera.position.clone()
left.dispatchEvent(new Event('click'))
assert(pressArrow('ArrowRight'))
assert(pressArrow('ArrowRight'))
assert(camera.position.distanceTo(start)<1e-8,'One button turn should equal two keyboard turns')
const target=rebound.target.clone()
assert(pressArrow('ArrowUp',true))
assert(rebound.target.y>target.y,'Shift + ArrowUp should pan upwards')
assert.equal(manualMoves,6)
rebound.dispose()
left.dispatchEvent(new Event('click'))
assert.equal(manualMoves,6,'Disposed controls still respond to the rotation buttons')

const resolution=createViewResolution()
camera.rotation.set(-Math.asin(.67),0,0)
assert.equal(resolution(camera,true,3),1.5)
camera.rotation.x=-Math.asin(.77)
assert.equal(resolution(camera,true,3),1)
camera.rotation.x=-Math.asin(.67)
assert.equal(resolution(camera,true,3,true),1.5,'Snapshots retain the original resolution')
assert.equal(resolution(camera,true,3),1,'Small tilts should not switch the buffer back')
camera.rotation.x=-Math.asin(.6)
assert.equal(resolution(camera,true,3),1.5)
camera.rotation.x=-Math.PI/2
assert.equal(resolution(camera,false,3),2)
assert.equal(resolution(camera,true,.9),.9)

camera.rotation.x=-.25
const sample=ms=>resolution(camera,true,3,false,ms)
for (let n=0;n<23;n++) assert.equal(sample(58),1.5)
assert.equal(sample(58),1,'Sustained slow frames should reduce the live resolution')
assert.equal(resolution(camera,true,3,true),1.5)
for (let n=0;n<89;n++) assert.equal(sample(33),1)
assert.equal(sample(33),1.5,'A stable frame rate should restore the full resolution')
for (let n=0;n<24;n++) assert.equal(sample(n%5 ? 34 : 55),1.5)

// A phone that can hold 30 fps only at the lower ratio should not resize its
// canvas every four seconds. Returning to a fast scene must still recover.
const adaptive=createViewResolution()
let ratio=1.5, switches=0
for (let elapsed=0;elapsed<60000;) {
  const interval=ratio>1 ? 50 : 1000/30
  const next=adaptive(camera,true,3,false,interval)
  if (ratio!==next) switches++
  ratio=next
  elapsed+=interval
}
assert(switches<=10,'Unstable live resolution, changed '+switches+' times per minute')
for (let n=0;n<1500;n++) ratio=adaptive(camera,true,3,false,34)
assert.equal(ratio,1.5)

camera.rotation.x=-Math.PI/2
assert.equal(sample(0),1)
for (let n=0;n<23;n++) assert.equal(sample(67),1)
assert.equal(sample(67),.85,'An overloaded overhead view can reduce the live buffer further')
assert.equal(resolution(camera,true,3,true),1.5)
assert.equal(sample(1500),.85,'A paused tab is not a recovery sample')
for (let n=0;n<89;n++) assert.equal(sample(34),.85)
assert.equal(sample(34),1)
assert.equal(resolution(camera,false,3),2)
assert.equal(resolution(camera,true,3,false,55,'high'),1.5,'Quality mode should preserve detail overhead')
assert.equal(resolution(camera,true,3,false,34,'eco'),.85)
assert.equal(resolution(camera,false,2,false,34,'eco'),.85)
assert.equal(resolution(camera,true,3,true,0,'eco'),1.5,'Eco mode should not affect photographs')
assert.equal(sample(34),1,'Automatic mode should re-evaluate the camera angle')
