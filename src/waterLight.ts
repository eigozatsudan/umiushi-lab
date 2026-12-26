import {halfWidth,halfDepth,waterLevel} from './tankDimensions.ts'
import * as T from 'three'

// A small linear environment map of the window, surface and blue water.
// Sample it only for the wet film on the mantle, leaving the pigments intact.
function waterReflections() {
  const width=128,height=64
  const data=new Uint8Array(width*height*4)
  for (let j=0;j<height;j++) for (let i=0;i<width;i++) {
    const u=(i+.5)/width, v=(j+.5)/height
    const sky=T.MathUtils.smoothstep(v,.52,.92)
    const window=Math.exp(-((u-.32)**2*95+(v-.74)**2*120))
    const bars=(Math.abs(u-.32)<.004 || Math.abs(v-.74)<.009) ? .31 : 1
    const sheen=window*bars*(.82+.18*Math.cos(94*u+8*Math.sin(v*28)))
    const k=4*(j*width+i)
    data[k]=6+28*sky+216*sheen
    data[k+1]=14+59*sky+180*sheen
    data[k+2]=23+66*sky+157*sheen
    data[k+3]=255
  }
  const map=new T.DataTexture(data,width,height)
  map.wrapS=T.RepeatWrapping
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}
const reflectionMap=waterReflections()

export function addSkinReflections(material:T.MeshStandardMaterial, moonlight:T.Uniform<number>) {
  material.onBeforeCompile=shader=>{
    shader.uniforms.moonReflection=moonlight
    shader.uniforms.waterReflections={value:reflectionMap}
    shader.fragmentShader='uniform float moonReflection;\nuniform sampler2D waterReflections;\n'+shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `vec3 eyeDirection = normalize(vViewPosition);
       float grazing = 1.0 - saturate(dot(normal, eyeDirection));
       vec3 moon = mat3(viewMatrix) * normalize(vec3(-0.35, 0.8, -0.5));
       float rim = pow(grazing, 1.65) * smoothstep(-0.45, 0.55, dot(normal, moon));
       outgoingLight += moonReflection * rim * vec3(0.11, 0.32, 0.57);
       #if NUM_DIR_LIGHTS > 0
         vec3 sun = directionalLights[0].direction;
         float backlight = saturate(.32-.68*dot(normal,sun));
         vec3 tissue = sqrt(diffuseColor.rgb)*directionalLights[0].color;
         #ifdef USE_ROUGHNESSMAP
           // Backlight through the thin lateral folds, with a diffuse band
           // just inside the lip. Keep depth writing and the opaque silhouette.
           float lip = pow(abs(sin(6.283185*vRoughnessMapUv.y)),6.0);
           float thin = lip*(.08+.32*backlight+.19*grazing);
           outgoingLight += tissue*(.024*backlight+thin)*vec3(1.0,.86,.75);
           vec3 ray = inverseTransformDirection(reflect(-eyeDirection,normal),viewMatrix);
           vec2 uv = vec2(.5+atan(ray.z,ray.x)/6.283185,.5+.5*ray.y);
           float film = 1.0-smoothstep(.17,.53,roughnessFactor);
           vec3 environment = texture2D(waterReflections,uv).rgb;
           // Keep the colour of the mantle in the broad reflection. Only
           // the bright streaks of the window reflect its full white light.
           vec3 reflection = environment*(.54+.46*sqrt(diffuseColor.rgb)+.65*environment);
           outgoingLight += reflection*(.016+.17*film+.23*grazing*grazing)*(1.0-.68*moonReflection);
           vec3 windowDir = mat3(viewMatrix)*normalize(vec3(-.55,.80,-.45));
           float alignment = saturate(dot(normal,normalize(windowDir+eyeDirection)));
           float sheen = pow(alignment,mix(35.0,185.0,film))*(.085+.29*film);
           outgoingLight += (1.0-.58*moonReflection)*directionalLights[0].color*sheen*saturate(dot(normal,windowDir));
         #else
           // The fine gill vanes and cerata catch light on both surfaces.
           // Soften their shaded edges without washing out the darker cores.
           outgoingLight += tissue*backlight*(.095+.26*grazing);
           outgoingLight += tissue*grazing*grazing*.15;
         #endif
       #endif
       #include <opaque_fragment>`)
  }
}

// Distance from a submerged fragment to the eye or the first pane / water
// surface, whichever is closer. Air outside the tank never adds turbidity.
const waterPath=(scenery:boolean)=>`
  vec3 sight = cameraPosition-waterPosition;
  float distanceToEye = length(sight);
  vec3 directionToEye = sight/max(distanceToEye,.00001);
  vec3 boundary = mix(vec3(-${halfWidth},0.,-${halfDepth}),vec3(${halfWidth},${waterLevel},${halfDepth}),step(vec3(0.),directionToEye));
  vec3 travel = abs(boundary-waterPosition)/max(abs(directionToEye),vec3(.00001));
  float path = min(distanceToEye,min(travel.x,min(travel.y,travel.z)));
  // Red light attenuates first. The blue-green veil is a separate contribution.
  float depth = smoothstep(1.8,6.8,path);
  float opticalPath = path*(.72+.28*depth);
  vec3 transmission = exp(-vec3(.074,.031,.018)*opticalPath);
  float scatter = 1.-exp(-waterDensity*opticalPath);
  vec3 veil = mix(vec3(.8,1.25,.84),vec3(.52,.78,1.34),depth);
  outgoingLight = outgoingLight*transmission + waterTint*veil*scatter;
  ${scenery ? `
    // Soften distant reef detail while keeping markings on the animals legible.
    float luminance = dot(outgoingLight,vec3(.2126,.7152,.0722));
    vec3 haze = waterTint*vec3(.28,.34,.47) + .22*luminance;
    outgoingLight = mix(outgoingLight,haze,.34*depth);
  ` : ''}
`

export function createBedCaustics(surfaces:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>[], pattern:T.Texture, shade?:T.Texture) {
  const strength=new T.Uniform(0)
  const drift=new T.Uniform(new T.Vector2())
  const tint=new T.Uniform(new T.Color())
  const density=new T.Uniform(0)
  const active=new T.Uniform(true)
  const immersed=new WeakSet<T.Object3D>()
  const coated=new WeakSet<T.MeshStandardMaterial>()
  let phase=0
  function immerse(root:T.Object3D,kind:'subject'|'bed'|'seaweed'='subject') {
    if (immersed.has(root)) return
    immersed.add(root)
    const bed=kind==='bed'
    root.traverse(part=>{
      if (!(part instanceof T.Mesh) || !(part.material instanceof T.MeshStandardMaterial)) return
      const material=part.material
      if (coated.has(material)) return
      coated.add(material)
      const prior=material.onBeforeCompile
      const key=material.customProgramCacheKey()
      material.customProgramCacheKey=()=>key+'|submerged|'+kind
      material.onBeforeCompile=(shader,renderer)=>{
        prior.call(material,shader,renderer)
        shader.uniforms.causticMap={value:pattern}
        shader.uniforms.causticStrength=strength
        shader.uniforms.causticDrift=drift
        shader.uniforms.waterTint=tint
        shader.uniforms.waterDensity=density
        shader.uniforms.underWater=active
        if (bed && shade) shader.uniforms.footShade={value:shade}
        shader.vertexShader='varying vec3 waterPosition;\n'+shader.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\n waterPosition = (modelMatrix * vec4(transformed,1.0)).xyz;')
        shader.fragmentShader=`varying vec3 waterPosition;
          uniform sampler2D causticMap;
          uniform float causticStrength,waterDensity;
          uniform vec3 waterTint;
          uniform bool underWater;
          uniform vec2 causticDrift;
          ${bed && shade ? 'uniform sampler2D footShade;' : ''}
          `+shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
            if (underWater && causticStrength>0.0) {
              float windowSide = 1.0-.42*smoothstep(-2.7,2.2,waterPosition.x+.48*waterPosition.z);
              vec2 uv = (waterPosition.xz-.32*waterPosition.y)*vec2(.23,.31);
              vec2 swell = sin(uv.yx*vec2(13.,18.)-causticDrift*31.+uv*6.);
              float crest = smoothstep(.78,.94,texture2D(causticMap,uv+causticDrift+.014*swell).r);
              float focus = crest*(.89+.26*swell.x+.14*swell.y);
              float gain = causticStrength*windowSide*${bed ? '.87' : '.35'};
              reflectedLight.directDiffuse *= 1.0+gain*(focus*vec3(1.13,1.32,1.35)-.28);
            }`).replace('#include <opaque_fragment>',`
            if (underWater) {
              ${bed && shade ? `outgoingLight *= 1.0-.72*texture2D(footShade,waterPosition.xz/vec2(${(2*halfWidth).toFixed(1)},${2*halfDepth})+.5).r;` : ''}
              ${waterPath(kind!=='subject')}
            }
            #include <opaque_fragment>`)
      }
    })
  }
  for (const surface of surfaces) immerse(surface,'bed')
  function advance(seconds:number) {
    if (!strength.value) return
    phase=(phase+.17*seconds)%(2*Math.PI)
    drift.value.set(.065*Math.sin(phase),.033*Math.sin(2*phase))
  }
  return {strength,advance,tint,density,active,immerse}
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
    const value = Math.round(184+46*crest+18*a*b+10*Math.cos(u+v+.6*a))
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
