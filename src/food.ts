import * as T from 'three'

export function clearFood(group:T.Group) {
  group.removeFromParent()
  const geometries=new Set<T.BufferGeometry>(), materials=new Set<T.Material>()
  group.traverse(part=>{
    if (!(part instanceof T.Mesh)) return
    geometries.add(part.geometry)
    materials.add(part.material)
  })
  for (const geometry of geometries) geometry.dispose()
  for (const material of materials) material.dispose()
}
