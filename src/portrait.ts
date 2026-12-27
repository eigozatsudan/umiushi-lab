import * as T from 'three'
import type {Species} from './species'

// The belly-up drifter shows both fans from above. A lower angle separates the leaf folds and cerata.
const portraitDirections:Record<Species,[number,number,number]> = {
  dragon:[.30,4.8,1.25], leaf:[1.35,1.35,3.4], exoptata:[1.6,1.95,3.2],
  blue:[.9,2.5,3.1], anna:[.9,2.5,3.1], dancer:[.65,3.1,2.8], verconis:[1.25,2.2,3.2],
}

// Photograph the specimen's current pose without moving it or resizing the live view.
export function createPortraitRenderer(renderer: T.WebGLRenderer, lights: T.Light[]) {
  const stage = new T.Scene()
  for (const light of lights) {
    const copy = light.clone()
    stage.add(copy)
    if (copy instanceof T.SpotLight && light instanceof T.SpotLight) {
      copy.map = light.map
      copy.shadow.mapSize.set(512,512)
      stage.add(copy.target)
    }
  }
  const width = 512, height = 240
  const camera = new T.PerspectiveCamera(26,width/height,.1,50)
  const target = new T.WebGLRenderTarget(width,height,{colorSpace:T.SRGBColorSpace})
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width,height)

  return async (specimen:T.Group,kind:Species):Promise<Blob|null> => {
    const gl = renderer.getContext()
    if (gl.isContextLost()) return null
    const model = specimen.clone()
    model.position.set(0,0,0)
    // Standardize the heading while keeping the surface drifter belly-up.
    model.rotation.y = 0
    model.scale.setScalar(1)
    stage.add(model)
    const box = new T.Box3().setFromObject(model,true)
    const center = box.getCenter(new T.Vector3())
    model.position.sub(center)
    const direction=new T.Vector3(...portraitDirections[kind]).normalize()
    camera.position.set(0,0,0)
    camera.lookAt(direction.clone().negate())
    camera.updateMatrixWorld()
    model.updateMatrixWorld(true)
    const point=new T.Vector3(), toCamera=new T.Matrix4()
    const slope=.95*Math.tan(T.MathUtils.degToRad(camera.fov/2))
    let distance=0
    model.traverse(part=>{
      if (!(part instanceof T.Mesh)) return
      toCamera.multiplyMatrices(camera.matrixWorldInverse,part.matrixWorld)
      for (let i=0;i<part.geometry.attributes.position.count;i++) {
        part.getVertexPosition(i,point).applyMatrix4(toCamera)
        const halfHeight=Math.max(Math.abs(point.y),Math.abs(point.x)/camera.aspect)
        distance=Math.max(distance,point.z+Math.max(camera.near,halfHeight/slope))
      }
    })
    camera.position.copy(direction).multiplyScalar(distance)

    const previous = renderer.getRenderTarget()
    // Each in-flight selection owns its readback. Restore the tank immediately
    // so the next live frame can run while the GPU finishes this portrait.
    const pixels=new Uint8Array(width*height*4)
    let ready
    try {
      renderer.setRenderTarget(target)
      renderer.render(stage,camera)
      ready=renderer.readRenderTargetPixelsAsync(target,0,0,width,height,pixels)
    } finally {
      renderer.setRenderTarget(previous)
      stage.remove(model)
    }
    await ready
    if (gl.isContextLost()) return null
    // WebGL reads from the bottom row; ImageData starts at the top.
    const stride = width*4
    let left=width, right=-1, top=height, bottom=-1
    for (let y=0; y<height; y++) {
      const row=height-1-y
      image.data.set(pixels.subarray(y*stride,(y+1)*stride),row*stride)
      for (let x=0;x<width;x++) {
        if (!pixels[y*stride+x*4+3]) continue
        left=Math.min(left,x)
        right=Math.max(right,x)
        top=Math.min(top,row)
        bottom=Math.max(bottom,row)
      }
    }
    if (right<left) return null
    const bodyWidth=right-left+1, bodyHeight=bottom-top+1
    const padX=Math.ceil(bodyWidth*.10), padY=Math.ceil(bodyHeight*.10)
    canvas.width=bodyWidth+2*padX
    canvas.height=bodyHeight+2*padY
    context.putImageData(image,padX-left,padY-top)
    return new Promise(resolve=>canvas.toBlob(resolve))
  }
}
