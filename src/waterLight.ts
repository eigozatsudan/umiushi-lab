import * as T from 'three'

export function addSkinReflections(material:T.MeshStandardMaterial, moonlight:T.Uniform<number>) {
  material.onBeforeCompile=shader=>{
    shader.uniforms.moonReflection=moonlight
    shader.fragmentShader='uniform float moonReflection;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec3 eyeDirection = normalize(vViewPosition);
       float grazing = 1.0 - saturate(dot(normal, eyeDirection));
       vec3 moon = mat3(viewMatrix) * normalize(vec3(-0.35, 0.8, -0.5));
       float rim = pow(grazing, 1.65) * smoothstep(-0.45, 0.55, dot(normal, moon));
       outgoingLight += moonReflection * rim * vec3(0.18, 0.34, 0.48);
       #if defined(USE_ROUGHNESSMAP) && NUM_DIR_LIGHTS > 0
         // A soft reflection from the window rolls across the mantle as the eye moves.
         vec3 windowDir = mat3(viewMatrix) * normalize(vec3(-0.55,0.80,-0.45));
         float alignment = saturate(dot(normal,normalize(windowDir+eyeDirection)));
         float softness = smoothstep(.18,.43,roughnessFactor);
         float sheen = pow(alignment,mix(110.0,10.0,softness))*mix(.16,.065,softness);
         outgoingLight += (1.0-moonReflection)*directionalLights[0].color*sheen*smoothstep(0.0,.45,dot(normal,windowDir));
       #endif
       #include <opaque_fragment>`)
  }
}

export function createBedCaustics(surfaces:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>[], pattern:T.Texture) {
  const strength=new T.Uniform(0)
  const drift=new T.Uniform(new T.Vector2())
  let phase=0
  for (const material of new Set(surfaces.map(surface=>surface.material))) {
    material.onBeforeCompile=shader=>{
      shader.uniforms.causticMap={value:pattern}
      shader.uniforms.causticStrength=strength
      shader.uniforms.causticDrift=drift
      shader.vertexShader='varying vec3 bedPosition;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n bedPosition = (modelMatrix * vec4(transformed,1.0)).xyz;')
      shader.fragmentShader=`varying vec3 bedPosition;
        uniform sampler2D causticMap;
        uniform float causticStrength;
        uniform vec2 causticDrift;
        `+shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
          if (causticStrength>0.0) {
            float windowSide = 1.0-smoothstep(-2.7,2.2,bedPosition.x+.48*bedPosition.z);
            vec2 uv = (bedPosition.xz-.32*bedPosition.y)*vec2(.20,.25)+causticDrift;
            float crest = smoothstep(.80,.94,texture2D(causticMap,uv).r);
            reflectedLight.directDiffuse *= 1.0+causticStrength*windowSide*(crest-.20);
          }`)
    }
  }
  function advance(seconds:number) {
    if (!strength.value) return
    phase=(phase+.17*seconds)%(2*Math.PI)
    drift.value.set(.065*Math.sin(phase),.033*Math.sin(2*phase))
  }
  return {strength,advance}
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
  pattern.wrapS = pattern.wrapT = T.RepeatWrapping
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
