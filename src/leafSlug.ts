import * as T from 'three'

const smooth = T.MathUtils.smoothstep
const foldWave = (u:number, side:number) => Math.sin(16*u+.85*side)+.28*Math.sin(28*u-1.4*side)

// Each cross-section runs from the dorsal groove over both lips to the foot.
export function appendLeafVertex(points: number[], u: number, s: number, c: number) {
  const taper = Math.sin(Math.PI*u)**(.62-.24*smooth(u,.78,.99))
  const head = Math.exp(-(((u-.86)/.11)**2))
  const mantle = smooth(u,0,.16)*(1-smooth(u,.64,.81))
  const wave = foldWave(u,s)
  const lip = s**4 * mantle
  const spine = .19*Math.sin(5*u) + .25*(1-u)**3
  const radius = taper*(.27+.23*head+.26*mantle)
  const roll = .5+.5*Math.tanh(1.8*wave)
  const z = spine + radius*s*(1 - .24*c + mantle*.16*wave) - s*lip*(.065+.09*roll)
  const frill=.033*Math.sin(47*u+2*s)*lip**2
  const y = .09 + taper*((.16+.13*head)*(1+c) + lip*(.53+.22*wave+.13*c*roll)+frill)
  points.push((u-.5)*2.6,y,z)
}

export function paintLeafMantle(pixels: Uint8Array, width: number, height: number, variant=0) {
  const olive = new T.Color(0x608c38), butter = new T.Color(0xe3ec84)
  const dark = new T.Color(0x251c1a), orange = new T.Color(0xff8d21)
  const cream = new T.Color(0xf8f4cf), color = new T.Color()
  // One irregular fleck per occupied cell. Wrap the rows across the dorsal seam.
  let seed = 1673+Math.imul(variant,2654435761)
  function random() {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0
    return seed/4294967296
  }
  const columns = 38, rows = 24
  const flecks = Array.from({length:columns*rows}, () => ({
    x:.25+.5*random(), y:.27+.46*random(),
    rx:.10+.17*random(), ry:.07+.12*random(), pigment:random(),
  }))
  for (let y=0; y<height; y++) {
    const v = (y+.5)/height
    const side = Math.min(v,1-v)
    for (let x=0; x<width; x++) {
      const u = (x+.5)/width
      const mottle = Math.sin(17*u+3*Math.cos(2*Math.PI*v))*Math.cos(6*Math.PI*v+8*u)
      color.copy(olive).lerp(butter,.37+.28*mottle+.16*Math.sin(Math.PI*side*2))
      const lip = smooth(u,.035,.14)*(1-smooth(u,.67,.80))
      // Branching veins fan out from the groove and return down the outer wall.
      const span=Math.min(side,.5-side)
      const vein=16*u+.92*Math.sin(8*span)+.23*mottle+.14*Math.sin(27*u)
      const branch=Math.abs(Math.sin(Math.PI*(vein+.34*Math.sin(39*span+12*u))))
      const network=(1-smooth(Math.abs(Math.sin(Math.PI*vein)),.01,.19))+.54*(1-smooth(branch,0,.14))
      const foldArea=lip*smooth(span,.025,.095)*(1-smooth(span,.18,.23))
      const shade=1-smooth(Math.abs(Math.sin(Math.PI*(vein-.059))),0,.24)
      color.lerp(olive,.74*shade*foldArea).lerp(cream,.42*network*foldArea)
      color.multiplyScalar(1-.41*lip*(1-smooth(side,.01,.11)))
      const col = Math.floor(u*columns), row = Math.floor(v*rows)
      const fleck = flecks[row*columns+col]
      const radius = Math.hypot((u*columns-col-fleck.x)/fleck.rx,(v*rows-row-fleck.y)/fleck.ry)
      if (fleck.pigment < .53) color.lerp(dark,1-smooth(radius,.73,1.15))
      else if (fleck.pigment > .93) color.lerp(cream,1-smooth(radius,.68,1.12))
      const fold = .5+.5*Math.tanh(1.8*foldWave(u,v<.5 ? 1 : -1))
      const edge = side-.25+.005*Math.sin(24*u+2*fold)
      const distance = Math.abs(edge)
      const bandWidth = .032+.014*(1-fold)
      const inkWidth = .005+.007*(1-fold)
      color.lerp(orange,lip*(1-smooth(distance,bandWidth-.005,bandWidth)))
      // The exposed inner edge is paler where the lip rolls over.
      color.lerp(cream,lip*(.24+.46*fold)*Math.exp(-((edge+.021)**2)/.000055))
      color.lerp(dark,lip*(1-smooth(distance,inkWidth,inkWidth+.004)))
      const eye=Math.hypot((u-.786)/.010,(side-.135)/.016)
      color.lerp(cream,.56*(1-smooth(eye,1,1.7))).lerp(dark,1-smooth(eye,.69,1.12))
      color.convertLinearToSRGB()
      const index = 4*(y*width+x)
      pixels[index] = Math.round(255*color.r)
      pixels[index+1] = Math.round(255*color.g)
      pixels[index+2] = Math.round(255*color.b)
      pixels[index+3] = 255
    }
  }
}

export function createLeafRhinophore() {
  // Return inside the lip to leave a visible hollow at the orange tip.
  const profile = [[.098,0],[.088,.12],[.068,.31],[.062,.44],[.052,.48],[.039,.48],[.031,.42],[.049,.23],[.083,.006]]
  const section = profile.map(([r,y]) => new T.Vector2(r,y))
  const segments = 32
  const geometry = new T.LatheGeometry(section,segments,.20,1.89*Math.PI)
  const indices = Array.from(geometry.index!.array)
  for (const [a,b,c] of T.ShapeUtils.triangulateShape(section,[])) {
    const end = segments*profile.length
    indices.push(a,b,c,end+c,end+b,end+a)
  }
  geometry.setIndex(indices)
  const green = new T.Color(0xa3c363), orange = new T.Color(0xff982e)
  const lip = new T.Color(0x71532f)
  const colors: number[] = []
  const color = new T.Color()
  const position = geometry.getAttribute('position')
  for (let i=0; i<position.count; i++) {
    const y = position.getY(i)
    const seam = Math.floor(i/profile.length)/segments
    color.copy(green).lerp(orange,smooth(y,.26,.44))
    color.multiplyScalar(.94+.18*Math.cos(6*Math.PI*seam+3*y))
    if (i%profile.length >= 5) color.setHex(0x59412d)
    if (y>.18 && (seam<.05 || seam>.95)) color.lerp(lip,.65)
    position.setX(i,position.getX(i)+.044*(y/.48)**2)
    position.setY(i,y+.036*(y/.48)**2*Math.sin(2*Math.PI*seam+.4))
    colors.push(color.r,color.g,color.b)
  }
  geometry.computeVertexNormals()
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  return geometry
}
