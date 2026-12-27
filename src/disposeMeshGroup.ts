import * as T from 'three'

// The children of one model may share meshes' geometry and materials.
// Textures can be shared across models, so their owner disposes them separately.
export function disposeMeshGroup(group:T.Group) {
  group.removeFromParent()
  const geometries=new Set<T.BufferGeometry>(), materials=new Set<T.Material>()
  group.traverse(part=>{
    if (!(part instanceof T.Mesh)) return
    geometries.add(part.geometry)
    if (Array.isArray(part.material)) {
      for (const material of part.material) materials.add(material)
    } else materials.add(part.material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
}
