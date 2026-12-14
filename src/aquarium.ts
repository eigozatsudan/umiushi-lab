import * as T from 'three'
import {Reflector} from 'three/addons/objects/Reflector.js'
import {createSubstrate} from './substrate.ts'
import {createGroundHeight} from './ground.ts'
import {createSeaweed} from './seaweed.ts'
import {populationLimit} from './species.ts'
import {lightingPresets, type LightingMode} from './lighting.ts'

// Tint the far pane by the length of the ray inside the water. The near
// pane stays clear when the camera moves outside or through the glass.
function createGlass(phase:T.IUniform<number>) {
  const shallow=new T.Uniform(new T.Color()), deep=new T.Uniform(new T.Color())
  const sunlight=new T.Uniform(new T.Color())
  const height=3.53
  const glass=new T.Mesh(new T.BoxGeometry(9,height,5.5),new T.ShaderMaterial({
    side:T.DoubleSide,transparent:true,depthWrite:false,
    uniforms:{phase,shallow,deep,sunlight},
    vertexShader:`
      varying vec3 pane, outward;
      void main() {
        pane = (modelMatrix * vec4(position,1.0)).xyz;
        outward = normal;
        gl_Position = projectionMatrix * viewMatrix * vec4(pane,1.0);
      }
    `,
    fragmentShader:`
      varying vec3 pane, outward;
      uniform vec3 shallow, deep, sunlight;
      uniform float phase;
      void main() {
        vec3 eye = cameraPosition-pane;
        vec3 ray = normalize(eye);
        float depth = 3.37-pane.y;
        float facing = dot(ray,outward);
        float fresnel = pow(1.-min(abs(facing),1.),4.);
        gl_FragColor = vec4(.20,.73,.78,.014+.09*fresnel);
        if (abs(outward.y)<.5) {
          // Trace a second rim through the thickness of the side pane.
          // Only the cut edge and the reflected window need a glass sample.
          vec3 glassRay = refract(-ray,faceforward(outward,-ray,outward),1./1.49);
          vec3 inside = pane+.044*glassRay/max(.1,abs(dot(glassRay,outward)));
          float side = abs(outward.x)>.5 ? 2.75-abs(inside.z) : 4.5-abs(inside.x);
          float edge = min(side,3.53-inside.y);
          float aa = max(fwidth(edge),.002);
          float thickness = 1.-smoothstep(.023-aa,.023+aa,edge);
          float bevel = 1.-smoothstep(.004,.008+aa,abs(edge-.036));
          vec3 mirror = reflect(-ray,outward);
          float window = smoothstep(.94,.995,dot(mirror,normalize(vec3(-.65,.26,-1.))));
          gl_FragColor.rgb = mix(vec3(.035,.38,.41),sunlight,.26+.64*bevel);
          gl_FragColor.a += thickness*.24+bevel*.19+.08*window;
        }
        if (depth>0.0 && facing<0.0) {
          vec3 edge = mix(vec3(-4.5,0.,-2.75),vec3(4.5,3.37,2.75),step(vec3(0.),ray));
          vec3 travel = abs(edge-pane)/max(abs(ray),vec3(.00001));
          float path = min(length(eye),min(travel.x,min(travel.y,travel.z)));
          float haze = 1.0-exp(-.51*path);
          float u = pane.x+.38*pane.z-.48*depth;
          float bands = sin(4.2*u+.44*sin(phase+u))+.55*sin(11.*u-phase*.52)+.27*cos(23.*u+phase);
          float shafts = smoothstep(.2,1.85,bands)*(.55+.45*cos(1.8*u+phase*.3));
          vec3 water = mix(shallow,deep,smoothstep(-.6,3.3,depth));
          water += sunlight*(.065+.35*shafts)*exp(-.68*depth);
          gl_FragColor = vec4(water,.04+.94*haze);
        }
        #include <colorspace_fragment>
      }
    `,
  }))
  glass.position.y=height/2
  glass.renderOrder=-1
  function setWaterColor(mode:LightingMode) {
    const preset=lightingPresets[mode]
    shallow.value.setHex(preset.shallow)
    deep.value.setHex(preset.deep)
    sunlight.value.setHex(preset.water)
  }
  setWaterColor('day')
  return {glass,setWaterColor}
}

// Both the glass outline and the water's meniscus contribute a bright line at the far rim.
const rimShader = `
  uniform float waterlineView;
  uniform float nightGlass;
  float rimVisibility(vec2 positionXZ) {
    float towardCamera = dot(positionXZ, vec2(viewMatrix[0].z,viewMatrix[2].z));
    float farSide = 1.0-smoothstep(-.8,.8,towardCamera);
    return (1.0-.20*nightGlass)*(1.0-max(.92*waterlineView,.75*nightGlass)*farSide);
  }
`

function createWaterSurface(waterlineView:T.Uniform<number>, nightGlass:T.Uniform<number>, swimmers:T.Group[]) {
  const positions = Array.from({length:populationLimit},()=>new T.Vector3())
  const headings = Array.from({length:populationLimit},()=>new T.Vector2())
  const frameSize = new T.Vector2()
  // A small planar reflection is sufficient once the ripples distort it.
  const surface = new Reflector(new T.PlaneGeometry(8.98,5.48),{
    textureWidth:384,textureHeight:256,multisample:0,
  }) as Reflector & {material:T.ShaderMaterial}
  surface.getRenderTarget().texture.type=T.UnsignedByteType
  const material = surface.material
  material.setValues({
    transparent:true, depthWrite:false, side:T.DoubleSide,
    forceSinglePass:true,
    defines:{MAX_SWIMMERS:populationLimit},
    uniforms:{
      ...material.uniforms,
      phase:{value:0}, tint:{value:new T.Color()}, swimmerCount:{value:0},
      positions:{value:positions}, headings:{value:headings}, waterlineView, nightGlass,
      background:{value:null as T.FramebufferTexture|null}, frameSize:{value:frameSize}, refractStrength:{value:0},
    },
    vertexShader:`
      uniform mat4 textureMatrix;
      varying vec4 reflectedUv;
      varying vec3 surface;
      void main() {
        reflectedUv = textureMatrix * vec4(position, 1.0);
        surface = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(surface, 1.0);
      }
    `,
    fragmentShader:`
      ${rimShader}
      varying vec3 surface;
      uniform float phase;
      uniform vec3 tint, positions[MAX_SWIMMERS];
      uniform vec2 frameSize, headings[MAX_SWIMMERS];
      uniform int swimmerCount;
      uniform sampler2D background;
      uniform sampler2D tDiffuse;
      varying vec4 reflectedUv;
      uniform float refractStrength;
      void main() {
        vec2 p = surface.xz;
        float swell = sin(p.x*4.0+p.y*2.8+phase+sin(p.y*2.1));
        float chop = cos(p.y*5.2-p.x+phase*.7);
        float ripple = swell+.42*sin(11.*p.x-7.*p.y-1.2*phase+chop);
        float crossWave = chop+.46*cos(17.*p.y+5.*p.x+phase*1.6+swell);
        float capillary = sin(35.*p.x+15.*p.y+2.4*phase+crossWave*2.);
        vec3 normal = normalize(vec3(.067*ripple+.011*capillary, 1.0, .064*crossWave));
        vec3 viewDir = normalize(cameraPosition-surface);
        float grazing = pow(max(0.0,1.0-abs(dot(normal,viewDir))), 3.0);
        vec3 reflection = reflect(-viewDir,normal);
        // A broad reflection on the window side breaks into streaks along the ripples.
        float windowLight = smoothstep(.72,.99,dot(reflection,normalize(vec3(-.55,.28,-1.0))));
        float glint = windowLight*(.16+.72*smoothstep(.25,1.25,ripple+.48*crossWave+.25*capillary));
        float sky = smoothstep(.8,1.32,crossWave+.32*ripple)*(.25+.75*grazing);
        vec2 rim = vec2(4.49,2.74)-abs(p);
        float edge = min(rim.x,rim.y);
        float meniscus = (1.0-smoothstep(.009,.026+fwidth(edge),edge))*rimVisibility(p);
        float crests = 0.0;
        vec2 wakeOffset = vec2(0.0);
        for (int i=0; i<swimmerCount; i++) {
          vec2 delta = p-positions[i].xz;
          float nearSurface = 1.0-smoothstep(.12,.52,surface.y-positions[i].y);
          if (nearSurface==0.0 || dot(delta,delta)>1.85) continue;
          vec2 heading = headings[i];
          vec2 local = vec2(dot(delta,heading),dot(delta,vec2(-heading.y,heading.x)));
          float radius = length(local*vec2(.92,1.4));
          float angle = atan(local.y,local.x+.00001);
          float wave = 22.0*radius-3.2*phase+.7*sin(2.0*angle+.5*phase);
          float wake = nearSurface*smoothstep(.32,.54,radius)*(1.0-smoothstep(.65,1.25,radius));
          crests += wake*pow(.5+.5*cos(wave),5.0)*(.55+.45*sin(angle-.4*phase));
          wakeOffset += delta/max(length(delta),.0001)*sin(wave)*wake*.003;
        }
        gl_FragColor = vec4(tint, .025 + grazing*.11 + .35*glint + .22*sky + .44*meniscus + .22*min(crests,1.0));
        if (waterlineView>.5 && viewDir.y<0.0) {
          float sparkle = smoothstep(.84,1.63,ripple+crossWave*.64+.24*capillary);
          vec3 transmitted = tint*mix(vec3(.04,.41,.63),vec3(1.0),.17+.83*sparkle);
          gl_FragColor.a = mix(gl_FragColor.a,1.0,(.42+.18*sky)*smoothstep(.22,.36,-viewDir.y));
          // The waterline orbit looks up by at most 21.6 degrees. Let ripples
          // soften the transition without hiding the clear view at that limit.
          float facing = mix(-viewDir.y,abs(dot(normal,viewDir)),.20);
          float reflectivity = .60*(1.0-smoothstep(.12,.35,facing));
          vec2 uv = reflectedUv.xy/reflectedUv.w + normal.xz*.12 + wakeOffset;
          vec3 reflected = texture2D(tDiffuse,clamp(uv,0.0,1.0)).rgb * mix(vec3(1.0),tint,.28);
          float coating = gl_FragColor.a;
          gl_FragColor.a += (1.0-coating)*reflectivity;
          gl_FragColor.rgb = mix(reflected,transmitted,coating/gl_FragColor.a);
        }
        #include <colorspace_fragment>
        if (refractStrength>0.0) {
          vec2 offset = vec2(ripple+.16*capillary,crossWave)*.0025;
          offset += wakeOffset;
          vec3 behind = texture2D(background,gl_FragCoord.xy/frameSize+offset).rgb;
          float weight = refractStrength*(1.0-gl_FragColor.a);
          gl_FragColor.rgb = (gl_FragColor.rgb*gl_FragColor.a+behind*weight)/(gl_FragColor.a+weight);
          gl_FragColor.a += weight;
        }
      }
    `,
  })
  surface.rotation.x=Math.PI/2
  surface.position.y=3.37
  const renderReflection=surface.onBeforeRender.bind(surface)
  surface.onBeforeRender=(renderer,scene,camera,geometry,drawMaterial,group)=>{
    const fromBelow=camera.position.y<surface.position.y
    const underwater=fromBelow && waterlineView.value>0
    if (underwater) renderReflection(renderer,scene,camera,geometry,drawMaterial,group)
    material.uniforms.swimmerCount.value=swimmers.length
    let strength=underwater ? .85 : 0
    for (let i=0;i<swimmers.length;i++) {
      const swimmer=swimmers[i]
      positions[i].copy(swimmer.position)
      headings[i].set(Math.cos(swimmer.rotation.y),-Math.sin(swimmer.rotation.y))
      if (fromBelow) continue
      const depth=surface.position.y-swimmer.position.y
      const proximity=1-T.MathUtils.smoothstep(camera.position.distanceTo(swimmer.position),2.8,4)
      strength=Math.max(strength,proximity*(1-T.MathUtils.smoothstep(depth,.12,.52)))
    }
    material.uniforms.refractStrength.value=strength
    if (!strength) return
    renderer.getDrawingBufferSize(frameSize)
    let texture=material.uniforms.background.value
    if (!texture || texture.image.width!==frameSize.x || texture.image.height!==frameSize.y) {
      texture?.dispose()
      texture=new T.FramebufferTexture(frameSize.x,frameSize.y)
      texture.magFilter=texture.minFilter=T.LinearFilter
      material.uniforms.background.value=texture
    }
    renderer.copyFramebufferToTexture(texture)
  }
  return surface
}

export function createAquarium(swimmers:T.Group[] = []) {
  const tank=new T.Group()
  let seed=918
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
  const {floor,surfaces,centerRock,leftRock,rightRock} = createSubstrate(random)
  tank.add(...surfaces)
  const heightAt=createGroundHeight(surfaces)
  const seaweed = createSeaweed(heightAt.surfaceAt,random)
  tank.add(seaweed.group)
  const waterlineView=new T.Uniform(0)
  const nightGlass=new T.Uniform(0)
  const waterSurface=createWaterSurface(waterlineView,nightGlass,swimmers)
  const phase=waterSurface.material.uniforms.phase
  const {glass,setWaterColor}=createGlass(phase)
  tank.add(glass)
  const edgeMaterial=new T.LineBasicMaterial({color:0xa8eaeb,transparent:true,opacity:.77})
  edgeMaterial.onBeforeCompile=shader=>{
    shader.uniforms.waterlineView=waterlineView
    shader.uniforms.nightGlass=nightGlass
    shader.vertexShader='varying vec2 rimXZ;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n rimXZ = (modelMatrix * vec4(position,1.0)).xz;')
    shader.fragmentShader='varying vec2 rimXZ;\n'+rimShader+shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n diffuseColor.a *= rimVisibility(rimXZ);')
  }
  const edges=new T.LineSegments(new T.EdgesGeometry(glass.geometry),edgeMaterial)
  edges.position.copy(glass.position);tank.add(edges)
  function setWaterlineView(active:boolean) {
    waterlineView.value=active ? 1 : 0
  }
  tank.add(waterSurface)
  const coords=Array.from({length:900},(_,i)=>i%3===1?.13+random()*3.1:(random()-.5)*(i%3===0?8.6:5.2))
  const dust=new T.BufferGeometry()
  dust.setAttribute('position',new T.Float32BufferAttribute(coords,3))
  const particles=new T.Points(dust,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{pixelRatio:{value:1},phase,nightGlass},
    vertexShader:`
      uniform float pixelRatio, phase, nightGlass;
      varying float opacity, bubble;
      void main() {
        float seed = fract(float(gl_VertexID)*.618034);
        float t = phase*(.54+.52*seed)+dot(position,vec3(1.,2.,.8));
        vec3 current = vec3(.17*sin(t),.10*cos(t*.64+seed*18.),.12*cos(t+.7));
        vec3 location = position+current;
        bubble = gl_VertexID%13==0 ? 1. : 0.;
        float lift = fract(seed*17.+phase*(.09+.07*seed));
        if (bubble>.5) {
          // Small, staggered releases beside the two rear beds.
          location.xz = mix(vec2(-3.36,-1.91),vec2(3.48,-2.11),step(.5,seed))
            + current.xz + .17*vec2(sin(189.*seed),cos(139.*seed));
          location.y = .36+2.98*lift;
        }
        vec4 eye = modelViewMatrix*vec4(location,1.0);
        float depth = -eye.z;
        opacity = mix(.16+.32*seed+.11*sin(t*2.),.81*smoothstep(0.,.09,lift)*(1.-smoothstep(.91,1.,lift)),bubble)
          *(1.-.52*nightGlass)*smoothstep(.45,2.4,depth);
        gl_PointSize = pixelRatio*clamp((10.+16.*seed+36.*bubble)/max(depth,.1),1.2,4.2+5.*bubble);
        gl_Position = projectionMatrix*eye;
      }
    `,
    fragmentShader:`
      varying float opacity, bubble;
      void main() {
        float radius = length(gl_PointCoord-.5);
        float highlight = 1.-smoothstep(.03,.18,length(gl_PointCoord-vec2(.34,.27)));
        float rim = .62*smoothstep(.20,.41,radius)+highlight;
        gl_FragColor = vec4(.82,.96,1.0,opacity*mix(1.,rim,bubble)*(1.0-smoothstep(.35*bubble+.10,.50,radius)));
        #include <colorspace_fragment>
      }
    `,
  }))
  tank.add(particles)
  return {tank,particles,waterSurface,setWaterColor,setWaterlineView,seaweed,floor,surfaces,heightAt,centerRock,leftRock,rightRock}
}
