import * as T from 'three'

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
  const camera = new T.PerspectiveCamera(26, 2.5, .1, 50)
  const direction = new T.Vector3(1.6,1.95,3.2).normalize()
  const width = 400, height = 160
  const target = new T.WebGLRenderTarget(width,height,{colorSpace:T.SRGBColorSpace})
  const pixels = new Uint8Array(width*height*4)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const image = context.createImageData(width,height)

  return (specimen: T.Group) => {
    const gl = renderer.getContext()
    if (gl.isContextLost()) return ''
    const model = specimen.clone()
    model.position.set(0,0,0)
    model.rotation.set(0,0,0)
    model.scale.setScalar(1)
    stage.add(model)
    const box = new T.Box3().setFromObject(model,true)
    const center = box.getCenter(new T.Vector3())
    model.position.sub(center)
    camera.position.set(0,0,0)
    camera.lookAt(direction.clone().negate())
    camera.updateMatrixWorld()
    box.translate(center.negate()).applyMatrix4(camera.matrixWorldInverse)
    const halfHeight = Math.max(box.max.y, -box.min.y, box.max.x/camera.aspect, -box.min.x/camera.aspect)
    const distance = box.max.z+1.08*halfHeight/Math.tan(T.MathUtils.degToRad(camera.fov/2))
    camera.position.copy(direction).multiplyScalar(Math.max(3.9,distance))

    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(target)
      renderer.render(stage,camera)
      renderer.readRenderTargetPixels(target,0,0,width,height,pixels)
      if (gl.isContextLost()) return ''
    } finally {
      renderer.setRenderTarget(previous)
      stage.remove(model)
    }
    // WebGL reads from the bottom row; ImageData starts at the top.
    const stride = width*4
    for (let y=0; y<height; y++) {
      image.data.set(pixels.subarray(y*stride,(y+1)*stride),(height-1-y)*stride)
    }
    context.putImageData(image,0,0)
    return canvas.toDataURL()
  }
}
