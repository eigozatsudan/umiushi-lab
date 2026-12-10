import * as T from 'three'

export function createSandTrails(floor:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>) {
  const bounds=new T.Box3().setFromObject(floor)
  const density=64 // mask texels per world unit
  const width=Math.ceil((bounds.max.x-bounds.min.x)*density)
  const depth=Math.ceil((bounds.max.z-bounds.min.z)*density)
  const pixels=new Uint8Array(width*depth)
  const map=new T.DataTexture(pixels,width,depth,T.RedFormat)
  map.minFilter=map.magFilter=T.LinearFilter
  map.needsUpdate=true

  const caustics=floor.material.onBeforeCompile
  floor.material.onBeforeCompile=function(shader,renderer) {
    caustics.call(this,shader,renderer)
    shader.uniforms.trailMap={value:map}
    shader.uniforms.trailBounds={value:new T.Vector4(bounds.min.x,bounds.min.z,density/width,density/depth)}
    shader.vertexShader='varying vec3 trailCoord;\nuniform vec4 trailBounds;\n'+shader.vertexShader.replace(
      '#include <project_vertex>',`#include <project_vertex>
        vec2 sandXZ=(modelMatrix*vec4(transformed,1.0)).xz;
        trailCoord=vec3((sandXZ-trailBounds.xy)*trailBounds.zw,step(.5,objectNormal.y));`)
    shader.fragmentShader='varying vec3 trailCoord;\nuniform sampler2D trailMap;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`#include <color_fragment>
        float trail=texture2D(trailMap,trailCoord.xy).r*trailCoord.z;
        diffuseColor.rgb*=1.0-.23*trail;`).replace(
      '#include <normal_fragment_maps>',`#include <normal_fragment_maps>
        vec2 texel=1.0/vec2(textureSize(trailMap,0));
        vec2 slope=vec2(texture2D(trailMap,trailCoord.xy+vec2(texel.x,0.)).r,
                        texture2D(trailMap,trailCoord.xy+vec2(0.,texel.y)).r)*trailCoord.z-trail;
        normal=normalize(normal+mat3(viewMatrix)*vec3(slope.x,0.,slope.y)*${.017*density});`)
  }

  let dirty=false, uploadTime=0, fadeTime=0, occupied=false
  function press(x:number,z:number,radius:number) {
    const cx=(x-bounds.min.x)*density-.5, cz=(z-bounds.min.z)*density-.5
    const r=radius*density
    for (let row=Math.max(0,Math.ceil(cz-r));row<=Math.min(depth-1,cz+r);row++) {
      for (let col=Math.max(0,Math.ceil(cx-r));col<=Math.min(width-1,cx+r);col++) {
        const distance=((col-cx)**2+(row-cz)**2)/(r*r)
        if (distance>=1) continue
        const pressure=Math.round(255*(1-T.MathUtils.smoothstep(distance,0,1)))
        const i=row*width+col
        if (pressure>pixels[i]) {
          pixels[i]=pressure
          dirty=occupied=true
        }
      }
    }
  }
  function advance(seconds:number) {
    if (!occupied && !dirty) return
    fadeTime+=seconds
    uploadTime+=seconds
    // Settle by two pressure levels per second, independent of frame rate.
    const fade=Math.floor(fadeTime)*2
    if (fade) {
      fadeTime%=1
      occupied=false
      for (let i=0;i<pixels.length;i++) {
        if (!pixels[i]) continue
        pixels[i]=Math.max(0,pixels[i]-fade)
        if (pixels[i]) occupied=true
      }
      dirty=true
    }
    if (dirty && uploadTime>=.1) {
      map.needsUpdate=true
      dirty=false
      uploadTime=0
    }
  }
  return {press,advance}
}
