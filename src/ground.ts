import * as T from 'three'

// Rasterize the upper surface once. Each triangle contributes its highest
// possible height in the cell, so narrow pebbles also support the foot.
export function createGroundHeight(surfaces: T.Mesh[]) {
  const bounds = new T.Box3()
  for (const mesh of surfaces) bounds.expandByObject(mesh)
  const cell = .02
  const width = Math.ceil((bounds.max.x-bounds.min.x)/cell)+2
  const depth = Math.ceil((bounds.max.z-bounds.min.z)/cell)+2
  const heights = new Float32Array(width*depth).fill(bounds.min.y)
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
  return (x:number,z:number) => {
    const gx=T.MathUtils.clamp((x-bounds.min.x)/cell,0,width-2)
    const gz=T.MathUtils.clamp((z-bounds.min.z)/cell,0,depth-2)
    const ix=Math.floor(gx), iz=Math.floor(gz), k=iz*width+ix
    const tx=gx-ix, tz=gz-iz
    return T.MathUtils.lerp(T.MathUtils.lerp(corners[k],corners[k+1],tx),
      T.MathUtils.lerp(corners[k+width],corners[k+width+1],tx),tz)
  }
}
