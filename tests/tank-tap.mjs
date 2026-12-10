import assert from 'node:assert/strict'
import {onTankTap} from '../src/tankTap.ts'
import {BoxGeometry, Group, Mesh, Raycaster, Vector3} from 'three'
import {pickVisible} from '../src/sightLines.ts'

const canvas=new EventTarget()
canvas.getBoundingClientRect=()=>({left:10,right:110,top:20,bottom:100})
const taps=[]
onTankTap(canvas,(x,y)=>taps.push([x,y]))

function pointer(type,x,button,buttons,options={}) {
  canvas.dispatchEvent(Object.assign(new Event(type),{
    pointerId:1,isPrimary:true,clientX:x,clientY:50,button,buttons,...options,
  }))
}

// A release within tap tolerance can still be outside the captured canvas.
pointer('pointerdown',11,0,1)
pointer('pointerup',9,0,0)

// Additional mouse buttons generate pointermove while the first is held.
pointer('pointerdown',40,0,1)
pointer('pointermove',40,2,3)
pointer('pointermove',40,2,1)
pointer('pointerup',40,0,0)

// Modified mouse gestures and two-finger gestures must not wake a specimen.
pointer('pointerdown',40,0,1,{shiftKey:true})
pointer('pointerup',40,0,0)
pointer('pointerdown',40,0,1)
pointer('pointerdown',65,0,1,{pointerId:2,isPrimary:false})
pointer('pointerup',65,0,0,{pointerId:2,isPrimary:false})
pointer('pointerup',40,0,0)

// A fresh tap just inside the edge still works.
pointer('pointerdown',11,0,1)
pointer('pointerup',10,0,0)
assert.deepEqual(taps,[[10,50]])

// A retracted mouth retains its geometry in front of the feeding rock.
const mouth=new Mesh(new BoxGeometry()), rock=new Mesh(new BoxGeometry())
const head=new Group().add(mouth)
head.position.y=2
head.updateMatrixWorld(true)
const ray=new Raycaster(new Vector3(0,4,0),new Vector3(0,-1,0))
const pick=()=>pickVisible(ray,[head,rock])?.object
assert.equal(pick(),mouth)
mouth.visible=false
assert.equal(pick(),rock)
mouth.visible=true
head.visible=false
assert.equal(pick(),rock)
