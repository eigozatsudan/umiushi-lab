import * as T from 'three'

const {smoothstep,clamp}=T.MathUtils

// Cross sections run from the base of the tail to the tip of the snout.
// The head retains its width a little longer than its depth.
export function section(u:number) {
  const arch=Math.sin(Math.PI*u)**.8*(.53+.95*u)
  const root=Math.max(0,1-4*u)**2
  const cheek=u**5*(1-u)**.43
  return {
    x:.69*u-.285,
    y:.014*arch-.007*u**4+.003*root,
    h:.126*arch+.034*root+.041*cheek,
    w:(.067*arch+.013*root+.068*cheek)*Math.sqrt(Math.min(1,24*u))
  }
}

export function skinV(h:number,height:number) {
  // Fewer rows of scales fit around the thin tail.
  return .5+.5*height*Math.sqrt(h/.15)
}

function texture(data:Uint8Array,width:number,height:number,format:T.PixelFormat) {
  const map=new T.DataTexture(data,width,height,format)
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}

const bell=(x:number)=>Math.exp(-x*x)

export function fishSkin() {
  const width=512, height=256
  const pixels=new Uint8Array(width*height*4), relief=new Uint8Array(width*height)
  const flank=new T.Color(0xff8831), back=new T.Color(0xd73a30), belly=new T.Color(0xffecd3)
  const pearl=new T.Color(0xffcf99), lilac=new T.Color(0xc992ec), pigment=new T.Color()
  const silver=new T.Color(0xd1e7ff)
  for (let x=0;x<width;x++) {
    const u=(x+.5)/width, {h}=section(u)
    const scaled=smoothstep(u,.005,.12)*(1-smoothstep(u,.63,.73))
    const radius=skinV(h,1)-.5
    const flow=.66*Math.sin(4*u)
    const cheek=smoothstep(u,.66,.75)*(1-smoothstep(u,.87,.96))
    for (let y=0;y<height;y++) {
      const i=x+y*width, v=(y+.5)/height
      const level=(v-.5)/radius
      const line=.07+.38*flow
      const rows=21*v-flow+.05*Math.sin(14*u+12*v)
      const row=Math.floor(rows), dy=rows-row-.5
      const column=u*44+.5*(row%2)-1.25*dy*dy+.095*Math.sin(row*6.8+8*u)
      const arc=column-Math.floor(column)
      const grain=Math.sin(170.2*row+(54.7+row*2.6)*Math.floor(column))
      const scales=scaled*(1-smoothstep(Math.abs(level),.75,1))
      const seam=bell((arc-.16)*9), rim=bell((arc-.34)*8)
      const glint=rim*bell(dy*3-.35)*(.5+.5*grain)**3
      const pore=scaled*bell((level-line)*48)*bell((arc-.52)*5)
      pigment.copy(flank).lerp(back,smoothstep(level,-.05,1))
        .lerp(belly,smoothstep(-level,.12,1))
        .lerp(pearl,.28*bell((level-.04)*6)+.14*scaled*bell((level-line)*20))
        .lerp(silver,.39*scales*glint)
        .multiplyScalar(.92+scales*(.077*grain-.15*seam+.09*rim)-.32*pore)
      // A fine wash of lilac runs from below the eye to the gill cover.
      pigment.lerp(lilac,.84*cheek*bell((level+.37-1.24*(u-.7))*21))
      pigment.lerp(pearl,.53*cheek*bell((level+.30-1.24*(u-.7))*16))
      // Unmapped details (eyes and lips) sample the neutral corner.
      if (x<16 && y<16) pigment.setScalar(1)
      pixels[4*i]=clamp(pigment.r*255,0,255)
      pixels[4*i+1]=clamp(pigment.g*255,0,255)
      pixels[4*i+2]=clamp(pigment.b*255,0,255)
      pixels[4*i+3]=255
      relief[i]=128+scales*(57*rim-70*seam+16*grain)-42*pore
    }
  }
  return {map:texture(pixels,width,height,T.RGBAFormat),bumpMap:texture(relief,width,height,T.RedFormat)}
}
