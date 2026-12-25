import * as T from 'three'

// Each vertical plane bounds a colony or the complete sway of a clump in one direction.
// The two morph weights are cos(t) and sin(t), so their largest combined
// displacement along the normal is the length of the two projections.
export function footprintPlanes(mesh:T.Mesh,first=0,end=mesh.geometry.getAttribute('position').count) {
  const rest=mesh.geometry.getAttribute('position')
  const [a,b]=mesh.geometry.morphAttributes.position ?? []
  return Array.from({length:16},(_,i)=>{
    const angle=i*2*Math.PI/16
    const normal=new T.Vector3(Math.cos(angle),0,Math.sin(angle))
    let limit=-Infinity
    for (let j=first;j<end;j++) {
      const mid=normal.x*rest.getX(j)+normal.z*rest.getZ(j)
      const waveA=a ? normal.x*a.getX(j)+normal.z*a.getZ(j) : 0
      const waveB=b ? normal.x*b.getX(j)+normal.z*b.getZ(j) : 0
      limit=Math.max(limit,mid+(a ? Math.hypot(waveA,waveB) : 0))
    }
    return new T.Plane(normal,-(normal.dot(mesh.position)+limit))
  })
}

// Rasterize the upper surface once. Each triangle contributes its highest
// possible height in the cell, so narrow pebbles also support the foot.
export function createGroundHeight(surfaces: T.Mesh[]) {
  const bounds = new T.Box3()
  for (const mesh of surfaces) bounds.expandByObject(mesh)
  const cell = .02
  const width = Math.ceil((bounds.max.x-bounds.min.x)/cell)+2
  const depth = Math.ceil((bounds.max.z-bounds.min.z)/cell)+2
  const heights = new Float32Array(width*depth).fill(bounds.min.y)
  // Food touches the rendered triangles directly. Index them in coarser buckets
  // alongside the conservative height field used by moving feet.
  const bucketSize=8, columns=Math.ceil(width/bucketSize)
  const buckets:{triangle:T.Triangle,mesh:T.Mesh}[][]=Array.from({length:columns*Math.ceil(depth/bucketSize)},()=>[])
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3()
  const normal = new T.Vector3(), edge = new T.Vector3()
  for (const mesh of surfaces) {
    const geometry = mesh.geometry
    const positions = geometry.getAttribute('position')
    const indices = geometry.index
    const vertex = (target: T.Vector3, i: number) =>
      target.fromBufferAttribute(positions, indices ? indices.getX(i) : i).applyMatrix4(mesh.matrixWorld)
    for (let i=0; i<(indices?.count ?? positions.count); i+=3) {
      vertex(a,i); vertex(b,i+1); vertex(c,i+2)
      normal.crossVectors(edge.subVectors(b,a), new T.Vector3().subVectors(c,a))
      if (normal.y <= 1e-9) continue
      const half = cell/2
      const maxY = Math.max(a.y,b.y,c.y)
      const rise = half*(Math.abs(normal.x)+Math.abs(normal.z))/normal.y
      const edges = [[a,b],[b,c],[c,a]]
      const x0 = Math.floor((Math.min(a.x,b.x,c.x)-bounds.min.x)/cell)
      const z0 = Math.floor((Math.min(a.z,b.z,c.z)-bounds.min.z)/cell)
      const x1 = Math.ceil((Math.max(a.x,b.x,c.x)-bounds.min.x)/cell)
      const z1 = Math.ceil((Math.max(a.z,b.z,c.z)-bounds.min.z)/cell)
      const face={triangle:new T.Triangle(a.clone(),b.clone(),c.clone()),mesh}
      for (let z=Math.floor(z0/bucketSize);z<=Math.floor(z1/bucketSize);z++) {
        for (let x=Math.floor(x0/bucketSize);x<=Math.floor(x1/bucketSize);x++) {
          buckets[z*columns+x].push(face)
        }
      }
      for(let z=z0;z<=z1;z++) for(let x=x0;x<=x1;x++) {
        const px=bounds.min.x+(x+.5)*cell, pz=bounds.min.z+(z+.5)*cell
        if(edges.some(([p,q]) => (q.x-p.x)*(pz-p.z)-(q.z-p.z)*(px-p.x) >
          half*(Math.abs(q.x-p.x)+Math.abs(q.z-p.z)))) continue
        const y=a.y-((px-a.x)*normal.x+(pz-a.z)*normal.z)/normal.y
        const k=z*width+x
        heights[k]=Math.max(heights[k],Math.min(y+rise,maxY))
      }
    }
  }
  // Each corner supports all four adjacent cells. Interpolating their upper
  // bounds keeps a continuous surface without extending cliffs across the sand.
  const corners = heights.slice()
  for (let z=1; z<depth; z++) for (let x=1; x<width; x++) {
    const k=z*width+x
    corners[k]=Math.max(heights[k],heights[k-1],heights[k-width],heights[k-width-1])
  }
  // A turning mantle can sweep sideways over a vertical edge in a single
  // frame. Approach steep faces gradually without lowering any support.
  const step=cell*2.5
  for (let z=0;z<depth;z++) {
    const row=z*width
    for (let i=row+1;i<row+width;i++) corners[i]=Math.max(corners[i],corners[i-1]-step)
    for (let i=row+width-2;i>=row;i--) corners[i]=Math.max(corners[i],corners[i+1]-step)
  }
  for (let i=width;i<corners.length;i++) corners[i]=Math.max(corners[i],corners[i-width]-step)
  for (let i=corners.length-width-1;i>=0;i--) corners[i]=Math.max(corners[i],corners[i+width]-step)
  function heightAt(x:number,z:number) {
    const gx=T.MathUtils.clamp((x-bounds.min.x)/cell,0,width-2)
    const gz=T.MathUtils.clamp((z-bounds.min.z)/cell,0,depth-2)
    const ix=Math.floor(gx), iz=Math.floor(gz), k=iz*width+ix
    const tx=gx-ix, tz=gz-iz
    return T.MathUtils.lerp(T.MathUtils.lerp(corners[k],corners[k+1],tx),
      T.MathUtils.lerp(corners[k+width],corners[k+width+1],tx),tz)
  }
  const ray=new T.Ray(new T.Vector3(),new T.Vector3(0,-1,0)), hit=new T.Vector3()
  const contact:{height:number,mesh?:T.Mesh}={height:0}
  function contactAt(x:number,z:number) {
    const ix=Math.floor((x-bounds.min.x)/(cell*bucketSize)), iz=Math.floor((z-bounds.min.z)/(cell*bucketSize))
    ray.origin.set(x,bounds.max.y+1,z)
    contact.height=bounds.min.y
    contact.mesh=undefined
    for (const {triangle,mesh} of buckets[iz*columns+ix] ?? []) {
      if (ray.intersectTriangle(triangle.a,triangle.b,triangle.c,true,hit) && hit.y>=contact.height) {
        contact.height=hit.y
        contact.mesh=mesh
      }
    }
    return contact
  }
  return Object.assign(heightAt,{contactAt,surfaceAt:(x:number,z:number)=>contactAt(x,z).height})
}
