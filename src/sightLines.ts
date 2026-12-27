import * as T from 'three'

function isVisible(object:T.Object3D|null) {
  while (object) {
    if (!object.visible) return false
    object=object.parent
  }
  return true
}

// Only the immutable, front-facing terrain meshes use this shortcut. Moving
// animals and plants still use Three's raycast against their current pose.
const terrain=new WeakMap<T.Mesh,ReturnType<typeof indexMesh>>()
type Node = {box:T.Box3, start:number, end:number, children?:[Node,Node]}

// Find the first or last strip that can reach this camera. Keeping everything
// between the two edges retains a single draw call and the original GPU buffers.
function visibleEdge(node:Node,frustum:T.Frustum,last:boolean):number|undefined {
  if (!frustum.intersectsBox(node.box)) return
  if (!node.children) return last ? node.end : node.start
  return visibleEdge(node.children[last ? 1 : 0],frustum,last) ??
    visibleEdge(node.children[last ? 0 : 1],frustum,last)
}

export function indexTerrain(mesh:T.Mesh) {
  const tree=indexMesh(mesh)
  terrain.set(mesh,tree)
  const projection=new T.Matrix4(), frustum=new T.Frustum()
  // Three invokes these hooks separately for the tank and the water mirror.
  // Leave the complete mesh available to the shadow pass and CPU raycasts.
  mesh.onBeforeRender=(_renderer,_scene,camera,geometry)=>{
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
    frustum.setFromProjectionMatrix(projection)
    const start=visibleEdge(tree.root,frustum,false)
    if (start===undefined) geometry.setDrawRange(0,0)
    else geometry.setDrawRange(start,visibleEdge(tree.root,frustum,true)!-start)
  }
  mesh.onAfterRender=(_renderer,_scene,_camera,geometry)=>geometry.setDrawRange(0,Infinity)
}

export function pickVisible(picker:T.Raycaster,objects:T.Object3D[]) {
  const hits:T.Intersection[]=[]
  const dynamic:T.Object3D[]=[]
  for (const object of objects) {
    if (!isVisible(object)) continue
    const tree=object instanceof T.Mesh && terrain.get(object)
    if (tree && !object.children.length && object.material.side===T.FrontSide) {
      if (object.layers.test(picker.layers)) {
        const hit=tree.nearest(picker)
        if (hit) hits.push(hit)
      }
    } else dynamic.push(object)
  }
  return picker.intersectObjects(dynamic,true,hits).find(hit=>isVisible(hit.object))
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
  // Stationary scenery can be read in place. Store posed vertices as packed
  // coordinates, retaining the precision of Three.js's CPU ray tests.
  const posed=mesh.morphTargetInfluences?.length ? new T.BufferAttribute(new Float64Array(position.count*3),3) : null
  const points=posed ?? position
  const a=new T.Vector3(), b=new T.Vector3(), c=new T.Vector3()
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
      for (let i=node.start;i<node.end;i++) node.box.expandByPoint(a.fromBufferAttribute(points,indices[i]))
    }
  }
  function update() {
    // Plants and appendages switch index buffers without replacing vertices.
    if (index!==geometry.index) {
      index=geometry.index
      indices=triangles()
      if (root.end!==indices.length) root=partition(0,indices.length)
    }
    if (posed) for (let i=0;i<posed.count;i++) {
      mesh.getVertexPosition(i,a)
      posed.setXYZ(i,a.x,a.y,a.z)
    }
    refit(root)
  }
  update()

  const hit=new T.Vector3()
  function nearest(picker:T.Raycaster) {
    const ray=picker.ray.clone().applyMatrix4(new T.Matrix4().copy(mesh.matrixWorld).invert())
    let closest:T.Intersection|undefined
    function visit(node:Node) {
      if (!ray.intersectsBox(node.box)) return
      if (node.children) {
        visit(node.children[0])
        visit(node.children[1])
        return
      }
      for (let i=node.start;i<node.end;i+=3) {
        a.fromBufferAttribute(points,indices[i])
        b.fromBufferAttribute(points,indices[i+1])
        c.fromBufferAttribute(points,indices[i+2])
        if (!ray.intersectTriangle(a,b,c,true,hit)) continue
        hit.applyMatrix4(mesh.matrixWorld)
        const distance=picker.ray.origin.distanceTo(hit)
        if (distance<picker.near || distance>picker.far || (closest && distance>=closest.distance)) continue
        closest={object:mesh,point:hit.clone(),distance,faceIndex:i/3}
      }
    }
    visit(root)
    return closest
  }
  function intersects(node:Node,ray:T.Ray,segment:T.Box3,farSquared:number):boolean {
    if (!segment.intersectsBox(node.box) || !ray.intersectsBox(node.box)) return false
    if (node.children) return intersects(node.children[0],ray,segment,farSquared) ||
      intersects(node.children[1],ray,segment,farSquared)
    for (let i=node.start;i<node.end;i+=3) {
      a.fromBufferAttribute(points,indices[i])
      b.fromBufferAttribute(points,indices[i+1])
      c.fromBufferAttribute(points,indices[i+2])
      if (ray.intersectTriangle(a,b,c,false,hit) && ray.origin.distanceToSquared(hit)<farSquared) return true
    }
    return false
  }
  return {update,nearest,get index(){return index},get root(){return root},
    blocks:(ray:T.Ray,segment:T.Box3,farSquared:number)=>intersects(root,ray,segment,farSquared)}
}

export function createSightLines(scenery:T.Object3D[], residents:T.Group[]) {
  type Tree=ReturnType<typeof indexMesh>
  type Blocker={mesh:T.Mesh,tree?:Tree,sphere:T.Sphere,inverse:T.Matrix4,weights:number[],version:number}
  const staticTrees=new WeakMap<T.BufferGeometry,Tree>()
  function indexRoot(root:T.Object3D) {
    const entries:Blocker[]=[]
    root.traverse(mesh=>{
      if (mesh instanceof T.Mesh) entries.push({mesh,sphere:new T.Sphere(),inverse:new T.Matrix4(),weights:[],version:-1})
    })
    return entries
  }
  function prepare(entry:Blocker) {
    const {mesh,tree}=entry
    const weights=mesh.morphTargetInfluences
    const version=(mesh.geometry.getAttribute('position') as T.BufferAttribute).version
    if (!tree) {
      entry.tree=terrain.get(mesh) ?? staticTrees.get(mesh.geometry) ?? indexMesh(mesh)
      if (!weights?.length) staticTrees.set(mesh.geometry,entry.tree)
    } else if (tree.index!==mesh.geometry.index || version!==entry.version ||
      weights?.some((weight,i)=>weight!==entry.weights[i])) {
      tree.update()
    } else return
    entry.version=version
    if (weights) for (let i=0;i<weights.length;i++) entry.weights[i]=weights[i]
  }
  const sceneryEntries=scenery.flatMap(indexRoot)
  const residentEntries=new WeakMap<T.Group,Blocker[]>()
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
        const {mesh,sphere,inverse}=entry
        if (!worldSegment.intersectsSphere(sphere) || !worldRay.intersectsSphere(sphere)) continue
        // Build the tree only if a ray actually reaches this object's bounds.
        // A search can span multiple frames and a change of detail level.
        if (!prepared.has(mesh) || entry.tree?.index!==mesh.geometry.index) {
          prepare(entry)
          prepared.add(mesh)
        }
        localRay.origin.copy(eye).applyMatrix4(inverse)
        localRay.direction.copy(stop).applyMatrix4(inverse)
        segment.set(localRay.origin,localRay.origin).expandByPoint(localRay.direction)
        localRay.direction.sub(localRay.origin)
        const farSquared=localRay.direction.lengthSq()
        localRay.direction.normalize()
        if (entry.tree!.blocks(localRay,segment,farSquared)) return true
      }
      return false
    }
  }
}
