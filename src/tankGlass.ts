import {halfWidth,halfDepth,waterLevel} from './tankDimensions.ts'
import * as T from 'three'
import {lightingPresets, type LightingMode} from './lighting.ts'

// CPU sample of waterWave below, for animals resting against the surface film.
export function waveHeight(x:number,z:number,phase:number) {
  return .012*Math.sin(3.4*x+2.1*z+phase+.7*Math.sin(2.6*z))
    +.008*Math.cos(-1.8*x+5.3*z+.73*phase)+.003*Math.sin(8.7*x-6.1*z-1.4*phase)
}

// The contact line on the glass follows the same long waves as the surface.
export const waterWaves = `
  uniform float phase;
  vec3 waterWave(vec2 p) {
    vec2 a = vec2(3.4,2.1), b = vec2(-1.8,5.3), c = vec2(8.7,-6.1);
    float u = dot(p,a)+phase+.7*sin(2.6*p.y);
    float v = dot(p,b)+.73*phase;
    float w = dot(p,c)-1.4*phase;
    float height = .012*sin(u)+.008*cos(v)+.003*sin(w);
    a.y += 1.82*cos(2.6*p.y);
    vec2 slope = .012*cos(u)*a-.008*sin(v)*b+.003*cos(w)*c;
    return vec3(height,slope);
  }
`

export const rimShader = `
  uniform float waterlineView;
  uniform float nightGlass;
  float rimVisibility(vec2 positionXZ) {
    float towardCamera = dot(positionXZ, vec2(viewMatrix[0].z,viewMatrix[2].z));
    float farSide = 1.0-smoothstep(-.8,.8,towardCamera);
    return (1.0-.20*nightGlass)*(1.0-max(.92*waterlineView,.75*nightGlass)*farSide);
  }
`

const outerX=halfWidth+.012, outerZ=halfDepth+.012

// Join the four sides with mitred cuts. The open top has a polished flat
// surface between two narrow bevels, visible even when looking straight down.
function paneGeometry() {
  const positions:number[]=[], indices:number[]=[], bevels:number[]=[]
  const profile=[[0,-.32,0],[0,3.519,0],[.011,3.53,1],[.055,3.53,.25],[.066,3.519,.9]]
  const corners=[[-1,1],[1,1],[1,-1],[-1,-1]]
  for (let i=0;i<4;i++) {
    for (let j=0;j<profile.length;j++) {
      const [inset,y,light]=profile[j]
      const k=positions.length/3
      for (const [x,z] of [corners[i],corners[(i+1)%4]]) {
        // Keep the outside face clear of the sand bed, including its vertical cut.
        positions.push(x*(outerX-inset),y,z*(outerZ-inset))
        bevels.push(light)
      }
      if (j>0) indices.push(k-2,k-1,k,k,k-1,k+1)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('bevel',new T.Float32BufferAttribute(bevels,1))
  geometry.setIndex(indices)
  return geometry
}

export function createGlass() {
  const phase=new T.Uniform(0), waterlineView=new T.Uniform(0), nightGlass=new T.Uniform(0)
  const shallow=new T.Uniform(new T.Color()), deep=new T.Uniform(new T.Color())
  const sunlight=new T.Uniform(new T.Color())
  const geometry=paneGeometry()
  const uniforms={phase,shallow,deep,sunlight,waterlineView,nightGlass}
  const vertexShader=`
    attribute float bevel;
    varying float cut;
    varying vec3 pane;
    void main() {
      cut = bevel;
      pane = (modelMatrix * vec4(position,1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(pane,1.0);
    }
  `
  const fragmentShader=`
    ${rimShader}
    ${waterWaves}
    varying float cut;
    varying vec3 pane;
    uniform vec3 shallow, deep, sunlight;

    // Trace the segment inside water, so zooming out through air doesn't add fog.
    vec4 throughWater(vec3 ray, float distanceToEye, float depth) {
      vec3 edge = mix(vec3(-${halfWidth},0.,-${halfDepth}),vec3(${halfWidth},${waterLevel},${halfDepth}),step(vec3(0.),ray));
      vec3 travel = abs(edge-pane)/max(abs(ray),vec3(.00001));
      float path = min(distanceToEye,min(travel.x,min(travel.y,travel.z)));
      float haze = 1.0-exp(-.86*path-.65*smoothstep(.04,.52,ray.y));
      // Refracted bands fan out from the window and soften towards the sand.
      float u = (pane.x+.42*pane.z-.48*depth)/(1.+.09*depth);
      float curl = .42*sin(2.1*u+phase)+.21*cos(3.6*u-phase*.7);
      float bands = sin(4.2*u+curl)+.56*sin(11.*u-phase*.52+curl)+.31*cos(23.*u+phase);
      float shafts = smoothstep(-.2,1.74,bands)*(.63+.37*cos(1.94*u+phase*.31));
      float strands = sin(37.*u+curl*4.+phase)+.72*sin(57.*u-phase*1.3);
      float wash = .48+.52*cos(1.22*u+.36*phase);
      float scatter = exp(-.66*depth);
      vec3 water = mix(deep,shallow,exp(-.73*depth));
      // Project two hazy rock ridges beyond the far pane. World coordinates
      // keep the relief continuous around the glass corners during an orbit.
      vec2 farReef = pane.xz-2.6*ray.xz;
      vec2 nearReef = pane.xz-.96*ray.xz;
      float distant = 1.68+.38*sin(dot(farReef,vec2(1.45,1.92)))
        +.17*cos(dot(farReef,vec2(4.7,-3.4)))+.08*sin(dot(farReef,vec2(11.,9.)));
      float ledge = .95+.36*sin(dot(nearReef,vec2(1.9,-1.3)))
        +.15*sin(dot(nearReef,vec2(6.7,5.6)))+.055*cos(dot(nearReef,vec2(23.,-19.)));
      float rock = .29*smoothstep(-.24,.25,distant-pane.y)
        +.41*smoothstep(-.12,.15,ledge-pane.y);
      water = mix(water,deep*vec3(.34,.51,.54),rock);
      water *= .74+.26*wash;
      // At night the narrow window light only reaches one side of the reef.
      float source = 1.-smoothstep(.2,3.8,abs(u+3.6));
      float beam = mix(.054*wash+(.34+.09*strands)*shafts,
        .015*wash+(.095+.86*source)*(.14+shafts*(.87+.13*strands)),nightGlass);
      water += sunlight*beam*scatter*(1.-rock);
      return vec4(water,.04+.96*haze);
    }

    void main() {
      vec3 eye = cameraPosition-pane;
      vec3 ray = normalize(eye);
      vec2 border = vec2(${outerX},${outerZ})-abs(pane.xz);
      float side = max(border.x,border.y);
      float edge = min(side,min(3.53-pane.y,pane.y+.32));
      float aa = max(.001,fwidth(edge)*.6);
      float visibility = rimVisibility(pane.xz);
      float depth = ${waterLevel}+waterWave(pane.xz).x-pane.y;
      float dy = max(.001,fwidth(depth)*.6);
      vec3 glass = mix(vec3(.008,.14,.13),sunlight,.10);
      if (cut>0.) {
        gl_FragColor = vec4(mix(glass,sunlight,cut*cut),.88*visibility);
      #ifdef FLIP_SIDED
      } else if (depth>0.) {
        gl_FragColor = throughWater(ray,length(eye),depth);
      #endif
      } else {
        vec3 outward = border.x<border.y ? vec3(sign(pane.x),0.,0.) : vec3(0.,0.,sign(pane.z));
        float facing = abs(dot(ray,outward));
        float fresnel = pow(1.-facing,4.);
        vec3 mirror = reflect(-ray,outward);
        float window = smoothstep(.91,.99,dot(mirror,normalize(vec3(-.65,.26,-1.))));
        // The tinted cut has a dark inner seam and two fine specular edges.
        float seal = 1.-smoothstep(.052-aa,.052+aa,edge);
        float shine = 1.-smoothstep(.005,.009+aa,abs(edge-.047));
        shine += 1.-smoothstep(.003,.011+aa,edge);
        float bevel = clamp(shine,0.,1.)*(.62+.3*abs(dot(ray,normalize(vec3(-.4,1.,.3)))));
        gl_FragColor = vec4(mix(glass,sunlight,.17+.83*bevel),.007+.13*fresnel+.09*window);
        gl_FragColor.a += (.29*seal+.43*bevel)*visibility*mix(.52,1.,smoothstep(-.32,.06,pane.y));
      }
      float wet = 1.-smoothstep(.013,.021+dy,abs(depth));
      float crest = 1.-smoothstep(.003,.009+dy,abs(depth+.009));
      float line = visibility*(.30*wet+.43*crest);
      gl_FragColor.rgb = mix(gl_FragColor.rgb,mix(glass,sunlight,crest),line);
      gl_FragColor.a = min(1.,gl_FragColor.a+line);
      #include <colorspace_fragment>
    }
  `
  function pane(side:T.Side,order:number) {
    const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
      side,transparent:true,depthWrite:false,uniforms,vertexShader,fragmentShader,
    }))
    mesh.renderOrder=order
    return mesh
  }
  function setWaterColor(mode:LightingMode) {
    const preset=lightingPresets[mode]
    shallow.value.setHex(preset.shallow)
    deep.value.setHex(preset.deep)
    sunlight.value.setHex(preset.water)
    nightGlass.value=mode==='night' ? 1 : 0
  }
  setWaterColor('day')
  // Water and suspended particles must be behind the near pane but in front of the far one.
  return {back:pane(T.BackSide,-1),front:pane(T.FrontSide,1),uniforms,setWaterColor}
}
