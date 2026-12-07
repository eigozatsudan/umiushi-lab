import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Spherical, Vector3, type PerspectiveCamera } from 'three'
export function createControls(camera:PerspectiveCamera,canvas:HTMLCanvasElement){
  const controls=new OrbitControls(camera,canvas)
  controls.target.set(0,1,0)
  controls.enableDamping=true
  controls.enablePan=false
  controls.minDistance=2.2
  controls.maxDistance=24
  controls.maxPolarAngle=Math.PI*.48
  const step = Math.PI/24
  const orbit = new Spherical()
  const offset = new Vector3()
  canvas.addEventListener('keydown',event=>{
    if (event.altKey || event.ctrlKey || event.metaKey) return
    orbit.setFromVector3(offset.subVectors(camera.position,controls.target))
    switch (event.key) {
      case 'ArrowLeft': orbit.theta-=step; break
      case 'ArrowRight': orbit.theta+=step; break
      case 'ArrowUp': orbit.phi-=step; break
      case 'ArrowDown': orbit.phi+=step; break
      default: return
    }
    event.preventDefault()
    controls.dispatchEvent({type:'start'})
    orbit.phi=Math.max(controls.minPolarAngle,Math.min(controls.maxPolarAngle,orbit.phi))
    camera.position.copy(controls.target).add(offset.setFromSpherical(orbit.makeSafe()))
    controls.update()
    controls.dispatchEvent({type:'end'})
  })
  controls.update()
  return controls
}
