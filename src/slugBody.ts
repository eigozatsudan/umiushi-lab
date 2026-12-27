import * as T from 'three'
import {appendLeafVertex} from './leafSlug.ts'
import {createMantleSkin, mantleRoughness, type MantlePixels} from './mantleSkin.ts'
import type {Species} from './species.ts'

// Breadth of the mantle, height of the back and depth of the folds above the foot.
const profiles = {
  blue:     {breadth:.86, height:1.12, fold:.073, waves:24},
  anna:     {breadth:1.01,height:.97,  fold:.088, waves:19},
  verconis: {breadth:.68, height:1.20, fold:.038, waves:17},
  dancer:   {breadth:1.44,height:.89,  fold:.14,  waves:18},
}

export function createSlugBody(variant:number,species:Species,skin?:MantlePixels) {
  const dancer=species==='dancer'
  const pos: number[] = [], uvs: number[] = [], indices: number[] = [], distant: number[] = []
  const surface=species==='dragon'
  const cerata=surface || species==='exoptata'
  const leaf=species==='leaf'
  const skirt=!leaf && !cerata
  const rings = dancer ? 84 : leaf ? 60 : 40, slices = dancer ? 56 : 40
  const rhythm=(variant%197)*2.39996
  const chin=new Float32Array(rings+1)
  for (let i = 0; i <= rings; i++) {
    // Slow the longitudinal spacing to zero at the pole. The foremost
    // rings turn under the head instead of continuing down to the sole.
    const section=i/rings
    const front=T.MathUtils.clamp((section-.85)/.15,0,1)
    const u=section+.15*front*front*(1-front)
    const head=T.MathUtils.smoothstep(u,.57,.9)
    const width = i===rings ? 0 : Math.sin(Math.PI*u)**(dancer ? .64-.10*head : .56-.17*head)*(.48+.22*u)
    const mantle=dancer ? T.MathUtils.smoothstep(u,.015,.35) : T.MathUtils.smoothstep(u,.075,.23)
    const edge=mantle*(1-T.MathUtils.smoothstep(u,dancer ? .69 : .84,1))
    // Keep the blue slug's mouth low against the rock for grazing.
    const bend = (species==='blue' ? .15 : .18-.07*head)*Math.sin(5*u)
    chin[i]=(species==='blue' ? .012 : skirt ? .115 : .045)*front**5
    for (let j = 0; j <= slices; j++) {
      const a = j / slices * Math.PI * 2, s = Math.sin(a), c = Math.cos(a)
      if (leaf) {
        appendLeafVertex(pos,u,s,c)
      } else if (cerata) {
        const taper = .52+.48*T.MathUtils.smoothstep(u,0,.52)
        const cheek=1+.28*head
        pos.push((u-.5)*2.6,.09+width*(.19+.36*c)*cheek,width*.37*taper*cheek*s+bend)
      } else {
        const {breadth,height,fold,waves}=profiles[species]
        const phase=waves*u+1.6*s+.8*Math.sin(6*u+rhythm)+.4*Math.sin(rhythm)
        const ripple=fold*(Math.sin(phase)+(dancer ? .15 : .29)*Math.sin(2*phase-3*s))
        const rim=Math.abs(s)**(dancer ? 3 : 6)*edge
        // Roll the free lip back underneath itself, then flare out again
        // into a wide, flat foot. Only the exposed rim carries the folds.
        const under=T.MathUtils.smoothstep(-c,0,.33)
        const sole=T.MathUtils.smoothstep(-c,.44,.86)
        const tuck=edge*under*(.46-.54*sole)
        const radius=width*breadth*(.45+.55*mantle)*(1-tuck+rim*(.13+(dancer ? .38 : .65)*ripple))
        const dome=.3+.62*c-.08*c**3+.11*edge*under*(1-sole)
        // The dancer has a fleshy midline inside a much thinner, rounded skirt.
        // Keep the extra volume off the foot and the free, moving edge.
        const back=dancer ? .19*mantle*Math.max(0,c)**4 : 0
        const y=.09+width*(height*dome*(.56+.44*mantle)+back+rim*(ripple+.063))
        const curl=(dancer ? .07*rim*Math.sin(phase)*width : 0)-.48*head*width**1.6*s*s
        pos.push((u-.5)*2.6+curl,y,bend+radius*s)
      }
      // Keep equal UV space for the curved sections near the mouth.
      uvs.push(section,j/slices)
      if (i<rings && j<slices) {
        const k=i*(slices+1)+j
        indices.push(k,k+1,k+slices+1,k+1,k+slices+2,k+slices+1)
        // Skip alternate rows and columns, keeping the seam and both ends.
        // The complete vertex grid still drives posing, contact and framing.
        if (i%2===0 && j%2===0) {
          const next=k+2*(slices+1)
          distant.push(k,k+2,next,k+2,next+2,next)
        }
      }
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uvs,2))
  geometry.setIndex(indices)
  function mantleNormals(mesh: T.BufferGeometry) {
    mesh.computeVertexNormals()
    const normals = mesh.getAttribute('normal')
    const seam = new T.Vector3(), other = new T.Vector3()
    for (let ring=1; ring<rings; ring++) {
      const first = ring*(slices+1), last = first+slices
      seam.fromBufferAttribute(normals,first).add(other.fromBufferAttribute(normals,last)).normalize()
      normals.setXYZ(first,seam.x,seam.y,seam.z)
      normals.setXYZ(last,seam.x,seam.y,seam.z)
    }
    // Every UV around each pole shares one point on the nose or tail.
    for (let i=0; i<=slices; i++) {
      normals.setXYZ(i,-1,0,0)
      normals.setXYZ(rings*(slices+1)+i,1,0,0)
    }
    return normals
  }
  const normal = mantleNormals(geometry)
  // Blend two quarter-cycle poses on the GPU, including their surface normals.
  const position = geometry.getAttribute('position')
  geometry.morphTargetsRelative = true
  geometry.morphAttributes.position = []
  geometry.morphAttributes.normal = []
  const rimLift=dancer ? .08 : .092
  function addPose(phase:number|'head'|'tail',mode:'crawl'|'swim'|'rim'|'dip'|'spread'='crawl') {
    const pose = position.clone()
    for (let i = 0; i < pose.count; i++) {
      const x = position.getX(i)
      const angle=2*Math.PI*(i % (slices+1))/slices
      const side = Math.sin(angle)
      const width = Math.sin(Math.PI*Math.floor(i/(slices+1))/rings)
      if (typeof phase==='string') {
        const bend=phase==='head' ? (surface ? .18 : -.22)*T.MathUtils.smoothstep(x,-.25,1.3)
          : surface ? .32*T.MathUtils.smoothstep(-x,.32,1.3)
          : -.18*T.MathUtils.smoothstep(-x,.08,1.3)
        pose.setZ(i,position.getZ(i)+bend)
        continue
      }
      if (mode==='dip') {
        // Only the forebody goes under the prey. Rotate each section along
        // the downward arc, keeping the posterior fans on the surface.
        const length=Math.max(0,x-.1)
        const a=length*.57, y=position.getY(i)-.09
        pose.setX(i,x-length+(1/.57-y)*Math.sin(a))
        pose.setY(i,.09+y*Math.cos(a)+(1-Math.cos(a))/.57)
        continue
      }
      if (mode==='rim') {
        // Confine the wave to the free edge between the dorsal attachments
        // and oral lobes. Positive lifts keep the fitted underside unchanged.
        const edge=T.MathUtils.smoothstep(Math.abs(side),.74,.99)*T.MathUtils.smoothstep(Math.cos(angle),-.23,.04)
        const crest=.5+.5*Math.cos(phase+4.6*x+1.14*side+.42*Math.sin(8*x+side))
        pose.setY(i,position.getY(i)+rimLift*width*edge*crest**2)
        continue
      }
      if (mode==='spread') {
        // Open the rolled margin outwards while drawing the edges of the
        // foot together. The middle of the sole doesn't move sideways.
        const sole=T.MathUtils.smoothstep(-Math.cos(angle),.28,.76)
        pose.setZ(i,position.getZ(i)+width*(.24*side**3*(1-sole)-.31*side*sole))
        continue
      }
      if (mode==='swim') {
        // Both edges beat together. Let the wave die away where the rolled
        // margin meets the foot so it doesn't pull the belly up with it.
        const edge=width*side**4*(1-T.MathUtils.smoothstep(-Math.cos(angle),.14,.60))
        // Use the section, since the rolled rim offsets individual vertices
        // along X and would throw the two sides out of sync.
        const beat=phase+4*Math.PI*Math.floor(i/(slices+1))/rings-.65*side**2
        pose.setY(i,position.getY(i)+.23*edge*Math.sin(beat))
        pose.setZ(i,position.getZ(i)+.05*side*edge*Math.cos(beat))
        continue
      }
      if (surface) {
        // An inverted drifter bends along its spine, with the long free
        // tail sweeping farther and later than the head.
        const tail=T.MathUtils.smoothstep(-x,-.25,1.3)
        const wave=phase+3.12*x
        const sway=(.175+.16*tail)*Math.sin(wave)
        const lift=(.115+.07*tail)*Math.cos(wave)
        // Tilt the section with the spine. Its two flanks then travel
        // different distances instead of sliding sideways in parallel.
        const ring=i-i%(slices+1)
        const y=position.getY(i)-.5*(position.getY(ring)+position.getY(ring+slices/2))
        const z=position.getZ(i)-position.getZ(ring)
        const tilt=3.12*(y*(.115+.07*tail)*Math.sin(wave)-z*(.175+.16*tail)*Math.cos(wave))
        pose.setXYZ(i,x+tilt,position.getY(i)+lift,position.getZ(i)+sway)
        continue
      }
      // A shortening section broadens as the muscular wave travels towards the tail.
      const wave=phase+2.7*x
      // The sole shortens in sections. Its sides bulge where the foot
      // contracts, while the mantle above travels a much shorter distance.
      const sole=width*T.MathUtils.smoothstep(-Math.cos(angle),.26,.85)
      const swell=-(.045*width+.056*sole)*side*Math.cos(wave)
      const flutter = (dancer ? .035 : .08)*width*side**4*Math.sin(phase + 4*x + side)
      // Roll the leaf folds towards the dorsal groove in a staggered wave.
      const roll=leaf ? width*side**6*(1-T.MathUtils.smoothstep(x,.25,.76))*Math.sin(phase+3*x+.7*side) : 0
      // The centre glides almost straight. Most of the side-to-side motion
      // is at the searching head, with a smaller release at the tail.
      const reach=T.MathUtils.smoothstep(x,.12,.94)
      const sway=T.MathUtils.lerp(.014+.046*T.MathUtils.smoothstep(-x,.4,1.3),.095+.045*x*x,reach)
      const sweep=sway*Math.sin(phase+1.8*x)
      pose.setXYZ(i,x+(.045+.085*sole)*Math.sin(wave),position.getY(i)+.016*Math.cos(wave)+flutter+.09*roll,
        position.getZ(i)+sweep+swell-.145*side*roll)
    }
    const bent = new T.BufferGeometry()
    bent.setIndex(geometry.index)
    bent.setAttribute('position', pose)
    const bentNormal = mantleNormals(bent)
    for (let i = 0; i < pose.count; i++) {
      pose.setXYZ(i, pose.getX(i)-position.getX(i), pose.getY(i)-position.getY(i), pose.getZ(i)-position.getZ(i))
      bentNormal.setXYZ(i, bentNormal.getX(i)-normal.getX(i), bentNormal.getY(i)-normal.getY(i), bentNormal.getZ(i)-normal.getZ(i))
    }
    geometry.morphAttributes.position!.push(pose)
    geometry.morphAttributes.normal!.push(bentNormal)
  }
  addPose(0)
  addPose(Math.PI/2)
  addPose('tail')
  addPose('head')
  if (surface) addPose(0,'dip')
  if (dancer) {
    addPose(0,'swim')
    addPose(Math.PI/2,'swim')
    addPose(0,'spread')
  }
  const rimStart=geometry.morphAttributes.position.length
  const rimPhases=[0,2*Math.PI/3,4*Math.PI/3]
  if (skirt) for (const phase of rimPhases) addPose(phase,'rim')
  const body = new T.Mesh(geometry, new T.MeshStandardMaterial({
    ...createMantleSkin(variant,species,skin), bumpScale:skirt ? .92 : .16,
    roughness:surface ? .76 : leaf ? .98 : dancer ? .87 : .86, roughnessMap:mantleRoughness, side:T.DoubleSide,
  }))
  return {body,geometry,distantIndex:new T.Uint16BufferAttribute(distant,1),position,normal,rings,slices,chin,rhythm,skirt,surface,dancer,
    rimStart,rimPhases,rimLift}
}
