import * as T from 'three'

// Keep the cool surface reflection narrow on the damp mantle and appendages.
export function addMoonReflection(material:T.MeshStandardMaterial, strength:T.Uniform<number>) {
  material.onBeforeCompile=shader=>{
    shader.uniforms.moonReflection=strength
    shader.fragmentShader='uniform float moonReflection;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float grazing = 1.0 - saturate(dot(normal, normalize(vViewPosition)));
       vec3 moon = mat3(viewMatrix) * normalize(vec3(-0.35, 0.8, -0.5));
       float rim = pow(grazing, 3.0) * smoothstep(-0.35, 0.6, dot(normal, moon));
       outgoingLight += moonReflection * rim * vec3(0.14, 0.27, 0.38);
       #include <opaque_fragment>`)
  }
}

export function createWaterLight(mobile: boolean) {
  // Project a low-contrast ripple pattern with the light. It follows the tank,
  // so a moving animal passes through the same highlights as the surrounding rock.
  const size = 256
  const pixels = new Uint8Array(size*size*4)
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const u = 2*Math.PI*x/size, v = 2*Math.PI*y/size
    const a = Math.sin(5*u+1.6*Math.sin(3*v)+.7*Math.cos(u-v))
    const b = Math.cos(4*v+1.4*Math.cos(2*u)+.9*Math.sin(u+v))
    const crest = Math.exp(-7*(a+b)**2)
    const value = Math.round(191+42*crest+10*a*b)
    const i = 4*(y*size+x)
    pixels[i] = pixels[i+1] = pixels[i+2] = value
    pixels[i+3] = 255
  }
  const pattern = new T.DataTexture(pixels,size,size)
  pattern.magFilter = T.LinearFilter
  pattern.minFilter = T.LinearMipmapLinearFilter
  pattern.generateMipmaps = true
  pattern.needsUpdate = true

  const light = new T.SpotLight(0xffffff,120,16,.80,.35,2)
  light.position.set(-2.4,8.2,-2.1)
  light.target.position.set(0,.7,0)
  light.map = pattern
  light.castShadow = true
  const resolution = mobile ? 512 : 1024
  light.shadow.mapSize.set(resolution,resolution)
  light.shadow.camera.near = 2
  light.shadow.bias = -.00015
  light.shadow.normalBias = .006
  light.shadow.radius = 1.4
  return light
}
