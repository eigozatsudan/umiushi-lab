import {footprintScale,halfWidth,halfDepth,waterLevel} from './tankDimensions.ts'
import * as T from 'three'
import {Reflector} from 'three/addons/objects/Reflector.js'
import {createSubstrate} from './substrate.ts'
import {createGroundHeight} from './ground.ts'
import {createSeaweed} from './seaweed.ts'
import {populationLimit} from './species.ts'
import {createGlass, rimShader, waterWaves} from './tankGlass.ts'

function createWaterSurface(glass:ReturnType<typeof createGlass>, swimmers:T.Group[]) {
  const {phase,waterlineView,nightGlass,sunlight}=glass.uniforms
  const positions = Array.from({length:populationLimit},()=>new T.Vector3())
  const headings = Array.from({length:populationLimit},()=>new T.Vector2())
  const frameSize = new T.Vector2()
  // A small planar reflection is sufficient once the ripples distort it.
  const surface = new Reflector(new T.PlaneGeometry(2*halfWidth,2*halfDepth,90,56),{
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
      phase, tint:sunlight, swimmerCount:{value:0},
      positions:{value:positions}, headings:{value:headings}, waterlineView, nightGlass,
      background:{value:null as T.FramebufferTexture|null}, frameSize:{value:frameSize}, refractStrength:{value:0},
    },
    vertexShader:`
      ${waterWaves}
      uniform mat4 textureMatrix;
      varying vec4 reflectedUv;
      varying vec3 surface;
      varying vec2 slope;
      void main() {
        reflectedUv = textureMatrix * vec4(position, 1.0);
        surface = (modelMatrix * vec4(position, 1.0)).xyz;
        vec3 wave = waterWave(surface.xz);
        surface.y += wave.x;
        slope = wave.yz;
        gl_Position = projectionMatrix * viewMatrix * vec4(surface, 1.0);
      }
    `,
    fragmentShader:`
      ${rimShader}
      varying vec3 surface;
      varying vec2 slope;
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
        vec2 tilt = -slope+.025*vec2(ripple,crossWave)+.009*capillary;
        vec3 normal = normalize(vec3(tilt.x,1.0,tilt.y));
        vec3 viewDir = normalize(cameraPosition-surface);
        float grazing = pow(max(0.0,1.0-abs(dot(normal,viewDir))), 3.0);
        vec3 reflection = reflect(-viewDir,normal);
        // A broad reflection on the window side breaks into streaks along the ripples.
        float windowLight = smoothstep(.72,.99,dot(reflection,normalize(vec3(-.55,.28,-1.0))));
        float glint = windowLight*(.16+.72*smoothstep(.25,1.25,ripple+.48*crossWave+.25*capillary));
        float sky = smoothstep(.8,1.32,crossWave+.32*ripple)*(.25+.75*grazing);
        vec2 rim = vec2(${halfWidth},${halfDepth})-abs(p);
        float edge = min(rim.x,rim.y);
        float meniscus = (1.0-smoothstep(.009,.026+fwidth(edge),edge))*rimVisibility(p);
        float crests = 0.0;
        float clearView = 0.0;
        vec2 wakeOffset = vec2(0.0);
        for (int i=0; i<swimmerCount; i++) {
          vec2 delta = p-positions[i].xz;
          float nearSurface = 1.0-smoothstep(.12,.52,surface.y-positions[i].y);
          if (nearSurface==0.0 || dot(delta,delta)>1.85) continue;
          // Keep the drifter visible through the window's reflection at grazing angles.
          float separation = length(cross(viewDir,positions[i]-surface));
          float localView = (1.-smoothstep(.15,.46,separation))*(1.-smoothstep(.74,1.85,dot(delta,delta)));
          clearView = max(clearView,nearSurface*localView);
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
        if (viewDir.y>0.) {
          // Project the window and its mullion onto the rippled water.
          vec2 wall = surface.xy+reflection.xy*((8.+p.y)/max(.001,-reflection.z));
          float pane = (1.-smoothstep(2.65,3.2,abs(wall.x+6.)))
            *smoothstep(.04,.15,abs(wall.x+6.))*(1.-smoothstep(3.95,4.28,wall.y))
            *smoothstep(2.7,3.4,wall.y);
          float gleam = smoothstep(.976,.999,dot(reflection,normalize(vec3(-.57,.18,-1.))));
          float shine = min(1.,.52*pane+.51*gleam+.33*glint+.28*sky+.78*meniscus);
          vec3 reflected = mix(vec3(.018,.087,.103),tint,.17+.83*shine);
          gl_FragColor.rgb = reflected+tint*(.38*gleam+.36*pane+.34*min(crests,1.));
          gl_FragColor.a = min(.72,(.026+.39*grazing+.33*shine)*(1.-.88*clearView)
            +.33*meniscus+.32*min(crests,1.));
          if (nightGlass>.5) {
            // Break the moon's reflection into silver flecks on the existing waves.
            float moon = smoothstep(.988,.9995,dot(reflection,normalize(vec3(-.48,.26,-1.))));
            float glitter = moon*smoothstep(-.6,1.3,ripple+.53*crossWave+.33*capillary);
            gl_FragColor.rgb += vec3(.41,.78,1.)*glitter*(1.-clearView);
            gl_FragColor.a += .45*glitter*(1.-clearView)*(1.-gl_FragColor.a);
          }
        }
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
  surface.position.y=waterLevel
  const renderReflection=surface.onBeforeRender.bind(surface)
  let reuse=false, reflected=false
  const lastEye=new T.Matrix4(),lastProjection=new T.Matrix4()
  surface.onBeforeRender=(renderer,scene,camera,geometry,drawMaterial,group)=>{
    const fromBelow=camera.position.y<surface.position.y
    const underwater=fromBelow && waterlineView.value>0
    // A cached reflection is only valid for the camera that projected it.
    if (underwater && (!reuse || !reflected || !lastEye.equals(camera.matrixWorld) ||
        !lastProjection.equals(camera.projectionMatrix))) {
      renderReflection(renderer,scene,camera,geometry,drawMaterial,group)
      lastEye.copy(camera.matrixWorld)
      lastProjection.copy(camera.projectionMatrix)
    }
    reflected=underwater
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
  return {waterSurface:surface,reuseReflection:(active:boolean)=>{reuse=active}}
}

export function createAquarium(swimmers:T.Group[] = []) {
  const tank=new T.Group()
  let seed=918
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
  const {floor,surfaces,centerRock,leftRock,rightRock,reefs} = createSubstrate(random)
  tank.add(...surfaces)
  const heightAt=createGroundHeight(surfaces)
  const seaweed = createSeaweed(heightAt.surfaceAt,random)
  tank.add(seaweed.group)
  const glass=createGlass()
  const {phase,waterlineView,nightGlass}=glass.uniforms
  const {waterSurface,reuseReflection}=createWaterSurface(glass,swimmers)
  tank.add(glass.back,glass.front,waterSurface)
  function setWaterlineView(active:boolean) {
    waterlineView.value=active ? 1 : 0
  }
  const coords=Array.from({length:900},(_,i)=>i%3===1?.13+random()*3.1:
    (2*random()-1)*(i%3===0 ? halfWidth-.2 : halfDepth-.15))
  const dust=new T.BufferGeometry()
  dust.setAttribute('position',new T.Float32BufferAttribute(coords,3))
  const particles=new T.Points(dust,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{pixelRatio:{value:1},phase,nightGlass},
    vertexShader:`
      uniform float pixelRatio, phase, nightGlass;
      varying float opacity, bubble, glow;
      void main() {
        float seed = fract(float(gl_VertexID)*.618034);
        float t = phase*(.54+.52*seed)+dot(position,vec3(1.,2.,.8));
        vec3 current = vec3(.17*sin(t),.10*cos(t*.64+seed*18.),.12*cos(t+.7));
        vec3 location = position+current;
        bubble = gl_VertexID%9==0 ? 1. : 0.;
        float lift = fract(seed*17.+phase*(.09+.07*seed));
        if (bubble>.5) {
          // Small, staggered releases beside the two rear beds.
          location.xz = ${footprintScale}*mix(vec2(-3.36,-1.91),vec2(3.48,-2.11),step(.5,seed))
            + current.xz + (.06+.21*lift)*vec2(sin(189.*seed),cos(139.*seed));
          location.y = .36+2.98*lift;
        }
        vec4 eye = modelViewMatrix*vec4(location,1.0);
        float depth = -eye.z;
        opacity = mix(.16+.32*seed+.11*sin(t*2.),.81*smoothstep(0.,.09,lift)*(1.-smoothstep(.91,1.,lift)),bubble)
          *(1.-.52*nightGlass)*smoothstep(.45,2.4,depth);
        float size = 10.+16.*seed+bubble*(35.+52.*fract(229.*seed));
        gl_PointSize = pixelRatio*clamp(size/max(depth,.1),1.2,4.2+9.*bubble);
        // A fraction of the drifting particles light up in slow, staggered
        // pulses. The shared wave clock also pauses them for reduced motion.
        glow = -1.;
        if (nightGlass>.5 && bubble<.5 && seed>.55) {
          float pulse = .5+.5*sin(t*2.6+8.*seed);
          glow = (.11+.89*pulse*pulse)*smoothstep(1.1,4.,depth);
          gl_PointSize = pixelRatio*clamp((120.+100.*glow)/max(depth,.1),6.,16.);
        }
        gl_Position = projectionMatrix*eye;
      }
    `,
    fragmentShader:`
      varying float opacity, bubble, glow;
      void main() {
        float radius = length(gl_PointCoord-.5);
        if (glow>=0.) {
          float core = 1.-smoothstep(.035,.115,radius);
          float halo = 1.-smoothstep(0.,.5,radius);
          vec3 light = mix(vec3(.012,.65,1.),vec3(.68,1.,1.),core);
          gl_FragColor = vec4(light,glow*(.65*core+.36*halo*halo));
        } else {
          float highlight = 1.-smoothstep(.03,.18,length(gl_PointCoord-vec2(.34,.27)));
          float rim = .76*smoothstep(.22,.41,radius)+highlight;
          float crescent = smoothstep(.58,.86,gl_PointCoord.y);
          vec3 film = mix(vec3(.025,.19,.28),vec3(.94,1.,1.),min(1.,.35+highlight+crescent));
          gl_FragColor = vec4(mix(vec3(.82,.96,1.),film,bubble),
            opacity*mix(1.,rim,bubble)*(1.0-smoothstep(.35*bubble+.10,.50,radius)));
        }
        #include <colorspace_fragment>
      }
    `,
  }))
  tank.add(particles)
  return {tank,particles,waterSurface,reuseReflection,setWaterColor:glass.setWaterColor,setWaterlineView,
    seaweed,feedingObstacles:{canopies:seaweed.canopies,reefs},floor,surfaces,heightAt,centerRock,leftRock,rightRock}
}
