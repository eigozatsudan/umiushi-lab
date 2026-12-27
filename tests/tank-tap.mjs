import assert from 'node:assert/strict'
import {onTankTap,tankPoint} from '../src/tankTap.ts'
import {BoxGeometry, Group, Mesh, PerspectiveCamera, Raycaster, Vector2, Vector3} from 'three'
import {pickNearbySpecimen, pickVisible} from '../src/sightLines.ts'

const canvas=new EventTarget()
const rect={left:10,right:110,top:20,bottom:100,width:100,height:80}
canvas.getBoundingClientRect=()=>rect
assert.deepEqual(tankPoint(20,45,rect,false),{x:10,y:25,width:100,height:80})
assert.deepEqual(tankPoint(20,45,rect,true),{x:25,y:90,width:80,height:100})
const taps=[]
onTankTap(canvas,(x,y,pointerType)=>taps.push([x,y,pointerType]))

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
pointer('pointerdown',11,0,1,{pointerType:'touch'})
pointer('pointerup',10,0,0,{pointerType:'touch'})
assert.deepEqual(taps,[[10,50,'touch']])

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

// A near miss in the overview can select a visible flank, never one behind a rock.
const camera=new PerspectiveCamera(60,390/320,.1,80)
camera.position.set(0,0,5)
camera.updateMatrixWorld()
const subject={slug:new Group(),viewSamples:()=>[new Vector3(0,0,0)]}
const other={slug:new Group(),viewSamples:()=>[new Vector3(-.08,0,0)]}
const nearby=x=>pickNearbySpecimen(new Vector2(2*x/390,0),camera,390,320,
  [other,subject],[other.slug,subject.slug,rock])
rock.position.z=-2
rock.updateMatrixWorld()
assert.equal(nearby(7),subject.slug)
assert.equal(nearby(-1),subject.slug)
assert.equal(nearby(-6),other.slug)
assert.equal(nearby(9),null)
rock.position.z=2
rock.updateMatrixWorld()
assert.equal(nearby(7),null)
rock.visible=false
assert.equal(nearby(7),subject.slug)
subject.slug.visible=false
assert.equal(nearby(7),null)
