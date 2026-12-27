import assert from 'node:assert/strict'
import {BoxGeometry, Group, Mesh, MeshBasicMaterial, Texture} from 'three'
import {disposeMeshGroup} from '../src/disposeMeshGroup.ts'

const tank=new Group(), model=new Group()
const texture=new Texture()
const shared=new MeshBasicMaterial({map:texture})
const other=new MeshBasicMaterial()
const geometry=new BoxGeometry()
const disposals=[]
for (const resource of [texture,geometry,shared,other]) {
  resource.addEventListener('dispose',()=>disposals.push(resource))
}
model.add(new Mesh(geometry,shared),new Group().add(new Mesh(geometry,[shared,other])))
tank.add(model)
disposeMeshGroup(model)
assert.equal(model.parent,null)
assert.equal(disposals.length,3)
assert.deepEqual(new Set(disposals),new Set([geometry,shared,other]))
