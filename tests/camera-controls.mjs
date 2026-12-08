import assert from 'node:assert/strict'
import {PerspectiveCamera} from 'three'
import {createControls} from '../src/controls.ts'
import {createViewZoom} from '../src/observationView.ts'

const zoom=createViewZoom()
zoom.remember(24,15)
assert.equal(zoom.distance(39,2.2,39),39)
assert.equal(zoom.distance(15,2.2,24),24,'A clamped fullscreen view must retain the previous zoom')
zoom.remember(31.2,39)
assert(Math.abs(zoom.distance(15,2.2,24)-12)<1e-10,'A fullscreen zoom adjustment must carry back to the panel')

const canvas=Object.assign(new EventTarget(),{
  style:{}, clientHeight:400, getRootNode(){return this},
  setPointerCapture(){}, releasePointerCapture(){},
})
const camera=new PerspectiveCamera(35,1.5,.1,80)
camera.position.set(0,2,4)
let manualMoves=0
const controls=createControls(camera,canvas,()=>manualMoves++)
function finger(type,id,x,y=150) {
  canvas.dispatchEvent(Object.assign(new Event(type),{
    pointerId:id, pointerType:'touch', button:0, pageX:x, clientX:x, pageY:y, clientY:y,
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
