import * as T from 'three'
import {createSubstrate} from './substrate.ts'
import {createSeaweed} from './seaweed.ts'

function createWaterSurface() {
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false, side:T.DoubleSide,
    uniforms:{phase:{value:0}, tint:{value:new T.Color()}},
    vertexShader:`
      varying vec3 surface;
      void main() {
        surface = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(surface, 1.0);
      }
    `,
    fragmentShader:`
      varying vec3 surface;
      uniform float phase;
      uniform vec3 tint;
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
        float meniscus = 1.0-smoothstep(.009,.026+fwidth(edge),edge);
        gl_FragColor = vec4(tint, .025 + grazing*.10 + .26*glint + .44*meniscus);
        #include <colorspace_fragment>
      }
    `,
  })
  const surface=new T.Mesh(new T.PlaneGeometry(8.98,5.48),material)
  surface.rotation.x=-Math.PI/2
  surface.position.y=3.37
  return surface
}

export function createAquarium() {
  const tank=new T.Group()
  let seed=918
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296)
  const {surfaces,centerRock,leftRock,rightRock} = createSubstrate(random)
  tank.add(...surfaces)
  const seaweed = createSeaweed(surfaces,random)
  tank.add(seaweed.group)
  const glassHeight=3.53
  const box=new T.BoxGeometry(9,glassHeight,5.5)
  const glass=new T.Mesh(box,new T.MeshBasicMaterial({color:0x70ced5,transparent:true,opacity:.088,depthWrite:false,side:T.DoubleSide}))
  glass.position.y=glassHeight/2;tank.add(glass)
  const edges=new T.LineSegments(new T.EdgesGeometry(box),new T.LineBasicMaterial({color:0xa8eaeb,transparent:true,opacity:.77}))
  edges.position.copy(glass.position);tank.add(edges)
  const waterSurface=createWaterSurface()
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
  return {tank,particles,waterSurface,seaweed,surfaces,centerRock,leftRock,rightRock}
}
