import * as T from 'three'
import {Reflector} from 'three/addons/objects/Reflector.js'
import {createSubstrate} from './substrate.ts'
import {createSeaweed} from './seaweed.ts'
import {populationLimit} from './species.ts'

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
        float ripple = sin(p.x*4.0+p.y*2.8+phase+sin(p.y*2.1));
        vec3 normal = normalize(vec3(.060*ripple, 1.0, .045*cos(p.y*5.2-p.x+phase*.7)));
        vec3 viewDir = normalize(cameraPosition-surface);
        float grazing = pow(1.0-abs(dot(normal,viewDir)), 3.0);
        vec3 reflection = reflect(-viewDir,normal);
        // A broad reflection on the window side breaks into streaks along the ripples.
        float windowLight = smoothstep(.72,.99,dot(reflection,normalize(vec3(-.55,.28,-1.0))));
        float glint = windowLight*(.28+.72*smoothstep(-.35,.95,ripple));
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
        gl_FragColor = vec4(tint, .025 + grazing*.10 + .26*glint + .44*meniscus + .22*min(crests,1.0));
        if (waterlineView>.5 && viewDir.y<0.0) {
          // The waterline orbit looks up by at most 21.6 degrees. Let ripples
          // soften the transition without hiding the clear view at that limit.
          float facing = mix(-viewDir.y,abs(dot(normal,viewDir)),.20);
          float reflectivity = .60*(1.0-smoothstep(.12,.35,facing));
          vec2 uv = reflectedUv.xy/reflectedUv.w + normal.xz*.12 + wakeOffset;
          vec3 reflected = texture2D(tDiffuse,clamp(uv,0.0,1.0)).rgb * mix(vec3(1.0),tint,.28);
          float coating = gl_FragColor.a;
          gl_FragColor.a += (1.0-coating)*reflectivity;
          gl_FragColor.rgb = mix(reflected,tint,coating/gl_FragColor.a);
        }
        #include <colorspace_fragment>
        if (refractStrength>0.0) {
          vec2 offset = vec2(ripple,cos(p.y*5.2-p.x+phase*.7))*.0018;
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
  const seaweed = createSeaweed(surfaces,random)
  tank.add(seaweed.group)
  const glassHeight=3.53
  const box=new T.BoxGeometry(9,glassHeight,5.5)
  const glass=new T.Mesh(box,new T.MeshBasicMaterial({color:0x70ced5,transparent:true,opacity:.088,depthWrite:false,side:T.DoubleSide}))
  glass.position.y=glassHeight/2;tank.add(glass)
  const waterlineView=new T.Uniform(0)
  const nightGlass=new T.Uniform(0)
  const edgeMaterial=new T.LineBasicMaterial({color:0xa8eaeb,transparent:true,opacity:.77})
  edgeMaterial.onBeforeCompile=shader=>{
    shader.uniforms.waterlineView=waterlineView
    shader.uniforms.nightGlass=nightGlass
    shader.vertexShader='varying vec2 rimXZ;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n rimXZ = (modelMatrix * vec4(position,1.0)).xz;')
    shader.fragmentShader='varying vec2 rimXZ;\n'+rimShader+shader.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n diffuseColor.a *= rimVisibility(rimXZ);')
  }
  const edges=new T.LineSegments(new T.EdgesGeometry(box),edgeMaterial)
  edges.position.copy(glass.position);tank.add(edges)
  const waterSurface=createWaterSurface(waterlineView,nightGlass,swimmers)
  function setWaterlineView(active:boolean) {
    waterlineView.value=active ? 1 : 0
  }
  tank.add(waterSurface)
  const coords=Array.from({length:300},(_,i)=>i%3===1?random()*3.3:(random()-.5)*(i%3===0?8.7:5.3))
  const dust=new T.BufferGeometry()
  dust.setAttribute('position',new T.Float32BufferAttribute(coords,3))
  const particles=new T.Points(dust,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{pixelRatio:{value:1}},
    vertexShader:`
      uniform float pixelRatio;
      varying float opacity;
      void main() {
        vec4 eye = modelViewMatrix*vec4(position,1.0);
        float depth = -eye.z;
        opacity = .52*smoothstep(.45,2.4,depth);
        gl_PointSize = pixelRatio*clamp(7.0/max(depth,.1),1.0,3.0);
        gl_Position = projectionMatrix*eye;
      }
    `,
    fragmentShader:`
      varying float opacity;
      void main() {
        float radius = length(gl_PointCoord-.5);
        gl_FragColor = vec4(.87,.96,1.0,opacity*(1.0-smoothstep(.10,.50,radius)));
        #include <colorspace_fragment>
      }
    `,
  }))
  tank.add(particles)
  return {tank,particles,waterSurface,setWaterlineView,seaweed,floor,surfaces,centerRock,leftRock,rightRock}
}
