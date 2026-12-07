import * as T from 'three'
import {createSubstrate} from './substrate.ts'
import {createSeaweed} from './seaweed.ts'

export function createAquarium() {
  const tank=new T.Group()
  let seed=918
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
  const {surfaces,centerRock,leftRock,rightRock} = createSubstrate(random)
  tank.add(...surfaces)
  const seaweed = createSeaweed(surfaces,random)
  tank.add(seaweed.group)
  const box=new T.BoxGeometry(9,3.4,5.5)
  const glass=new T.Mesh(box,new T.MeshBasicMaterial({color:0x70ced5,transparent:true,opacity:.088,depthWrite:false,side:T.DoubleSide}))
  glass.position.y=1.7;tank.add(glass)
  const edges=new T.LineSegments(new T.EdgesGeometry(box),new T.LineBasicMaterial({color:0xa8eaeb,transparent:true,opacity:.77}))
  edges.position.copy(glass.position);tank.add(edges)
  const coords=Array.from({length:300},(_,i)=>i%3===1?random()*3.3:(random()-.5)*(i%3===0?8.7:5.3))
  const dust=new T.BufferGeometry()
  dust.setAttribute('position',new T.Float32BufferAttribute(coords,3))
  const particles=new T.Points(dust,new T.PointsMaterial({color:0xf1ffff,size:.026,transparent:true,opacity:.67}))
  tank.add(particles)
  return {tank,particles,seaweed,surfaces,centerRock,leftRock,rightRock}
}
