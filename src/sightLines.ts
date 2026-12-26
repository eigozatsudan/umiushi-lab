import * as T from 'three'

function isVisible(object:T.Object3D|null) {
  while (object) {
    if (!object.visible) return false
    object=object.parent
  }
  return true
}

export function pickVisible(picker:T.Raycaster,objects:T.Object3D[]) {
  return picker.intersectObjects(objects,true).find(hit=>isVisible(hit.object))
}

// A narrow mantle can be only a few pixels tall in the full tank. When
// a finger misses, check the nearest projected sample with one extra ray.
export function pickNearbySpecimen(tap:T.Vector2,camera:T.PerspectiveCamera,width:number,height:number,
  specimens:readonly {slug:T.Group,viewSamples:()=>T.Vector3[]}[],objects:T.Object3D[]) {
  let best=8**2
  let nearest:T.Group|undefined
  const projected=new T.Vector3(), target=new T.Vector3()
  for (const {slug,viewSamples} of specimens) {
    if (!isVisible(slug)) continue
    for (const sample of viewSamples()) {
      projected.copy(sample).project(camera)
      if (Math.abs(projected.z)>1 || Math.abs(projected.x)>1 || Math.abs(projected.y)>1) continue
      const dx=(projected.x-tap.x)*width/2, dy=(projected.y-tap.y)*height/2
      const distance=dx*dx+dy*dy
      if (distance>=best) continue
      best=distance
      nearest=slug
      target.copy(sample)
    }
  }
  if (!nearest) return null
  const direction=target.sub(camera.position)
  const ray=new T.Raycaster(camera.position,direction.clone().normalize(),0,direction.length())
  return pickVisible(ray,objects.filter(object=>object!==nearest)) ? null : nearest
}

// The procedural meshes lay out adjacent triangles in strips (sand rows, mantle
// rings and individual blades). Keep small runs together in a tree of bounds.
function indexMesh(mesh:T.Mesh) {
  const geometry=mesh.geometry
  const position=geometry.getAttribute('position')
  let index=geometry.index
  const triangles=()=>index?.array ?? Uint32Array.from({length:position.count},(_,i)=>i)
  let indices=triangles()
  const points=Array.from({length:position.count},()=>new T.Vector3())
  type Node = {box:T.Box3, start:number, end:number, children?:[Node,Node]}
  function partition(start:number,end:number):Node {
    const node:Node={box:new T.Box3(),start,end}
    if (end-start>24*3) {
      const middle=start+3*Math.floor((end-start)/6)
      node.children=[partition(start,middle),partition(middle,end)]
    }
    return node
  }
  let root=partition(0,indices.length)
  function refit(node:Node) {
    if (node.children) {
      const [left,right]=node.children
      refit(left)
      refit(right)
      node.box.copy(left.box).union(right.box)
    } else {
      node.box.makeEmpty()
      for (let i=node.start;i<node.end;i++) node.box.expandByPoint(points[indices[i]])
    }
  }
  function update() {
    // Seaweed switches the triangle index while retaining the same vertices.
    if (index!==geometry.index) {
      index=geometry.index
      indices=triangles()
      if (root.end!==indices.length) root=partition(0,indices.length)
    }
    for (let i=0;i<points.length;i++) mesh.getVertexPosition(i,points[i])
    refit(root)
  }
  update()

  const hit=new T.Vector3()
  function intersects(node:Node,ray:T.Ray,segment:T.Box3,farSquared:number):boolean {
    if (!segment.intersectsBox(node.box) || !ray.intersectsBox(node.box)) return false
    if (node.children) return intersects(node.children[0],ray,segment,farSquared) ||
      intersects(node.children[1],ray,segment,farSquared)
    for (let i=node.start;i<node.end;i+=3) {
      const a=points[indices[i]], b=points[indices[i+1]], c=points[indices[i+2]]
      if (ray.intersectTriangle(a,b,c,false,hit) && ray.origin.distanceToSquared(hit)<farSquared) return true
    }
    return false
  }
  return {update,get index(){return index},
    blocks:(ray:T.Ray,segment:T.Box3,farSquared:number)=>intersects(root,ray,segment,farSquared)}
}

export function createSightLines(scenery:T.Object3D[], residents:T.Group[]) {
  const staticTrees=new WeakMap<T.BufferGeometry,ReturnType<typeof indexMesh>>()
  function indexRoot(root:T.Object3D) {
    const meshes:T.Mesh[]=[]
    root.traverse(part=>{if (part instanceof T.Mesh) meshes.push(part)})
    return meshes.map(mesh=>{
      const weights=mesh.morphTargetInfluences ?? []
      const tree=staticTrees.get(mesh.geometry) ?? indexMesh(mesh)
      if (!weights.length) staticTrees.set(mesh.geometry,tree)
      return {mesh,tree,sphere:new T.Sphere(),inverse:new T.Matrix4(),
        weights:weights.slice(),version:(mesh.geometry.getAttribute('position') as T.BufferAttribute).version}
    })
  }
  const sceneryEntries=scenery.flatMap(indexRoot)
  const residentEntries=new WeakMap<T.Group,ReturnType<typeof indexRoot>>()
  // Broad-phase bounds and transforms are shared by all rays in one search.
  return (selected?:T.Group)=>{
    const blockers=sceneryEntries.filter(({mesh})=>isVisible(mesh))
    for (const root of residents) {
      if (root===selected) continue
      let entries=residentEntries.get(root)
      if (!entries) {
        entries=indexRoot(root)
        residentEntries.set(root,entries)
      }
      blockers.push(...entries.filter(({mesh})=>isVisible(mesh)))
    }
    for (const {mesh,sphere,inverse} of blockers) {
      mesh.updateWorldMatrix(true,false)
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere()
      sphere.copy(mesh.geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld)
      inverse.copy(mesh.matrixWorld).invert()
    }
    const prepared=new Set<T.Mesh>()
    const worldRay=new T.Ray(), localRay=new T.Ray(), stop=new T.Vector3()
    const segment=new T.Box3(), worldSegment=new T.Box3()
    return (eye:T.Vector3,sample:T.Vector3)=>{
      worldRay.origin.copy(eye)
      worldRay.direction.subVectors(sample,eye).normalize()
      // Stop just before the sample so contact with its supporting rock is allowed.
      stop.copy(sample).addScaledVector(worldRay.direction,-.005)
      worldSegment.set(eye,eye).expandByPoint(stop)
      for (const entry of blockers) {
        const {mesh,sphere,inverse,tree}=entry
        if (!worldSegment.intersectsSphere(sphere) || !worldRay.intersectsSphere(sphere)) continue
        // A search can span multiple frames and a change of detail level.
        const reindexed=tree.index!==mesh.geometry.index
        if (reindexed || !prepared.has(mesh)) {
          const weights=mesh.morphTargetInfluences ?? []
          const version=(mesh.geometry.getAttribute('position') as T.BufferAttribute).version
          if (reindexed || version!==entry.version || weights.some((weight,i)=>weight!==entry.weights[i])) {
            tree.update()
            entry.version=version
            entry.weights=weights.slice()
          }
          prepared.add(mesh)
        }
        localRay.origin.copy(eye).applyMatrix4(inverse)
        localRay.direction.copy(stop).applyMatrix4(inverse)
        segment.set(localRay.origin,localRay.origin).expandByPoint(localRay.direction)
        localRay.direction.sub(localRay.origin)
        const farSquared=localRay.direction.lengthSq()
        localRay.direction.normalize()
        if (tree.blocks(localRay,segment,farSquared)) return true
      }
      return false
    }
  }
}
