import * as T from 'three'
import {lightingPresets, type LightingMode} from './lighting'
import {footprintScale} from './tankDimensions'

function canvasMap(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  paint(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}

function woodGrain() {
  return canvasMap(512,256,ctx => {
    ctx.fillStyle = '#c69c74'
    ctx.fillRect(0,0,512,256)
    for (let i=0; i<380; i++) {
      const y = (i*.618034%1)*262-3
      ctx.strokeStyle = i%3 ? 'rgba(87,51,32,.13)' : 'rgba(255,230,189,.24)'
      ctx.lineWidth = .4+(i%5)*.22
      ctx.beginPath()
      for (let x=0; x<=512; x+=8) {
        const knot = Math.exp(-(((x-322)/74)**2+((y-156)/17)**2))
        const grain = y+1.4*Math.sin(x/67+y*.16)+2.6*Math.sin(x/109+y*.07)+1.9*(y-156)*knot
        if (x===0) ctx.moveTo(x,grain)
        else ctx.lineTo(x,grain)
      }
      ctx.stroke()
    }
  })
}

function windowView(mode: LightingMode) {
  const {horizon,hills} = lightingPresets[mode]
  return canvasMap(512,256,ctx => {
    const sky = ctx.createLinearGradient(0,0,0,256)
    sky.addColorStop(0,horizon[0])
    sky.addColorStop(1,horizon[1])
    ctx.fillStyle = sky
    ctx.fillRect(0,0,512,256)
    if (mode==='night') {
      // Scale the disc for the 6.8 by 5 window, whose map has a 2:1 aspect.
      ctx.save()
      ctx.translate(171,31)
      ctx.scale(1,256/5/(512/6.8))
      const halo=ctx.createRadialGradient(0,0,10,0,0,93)
      halo.addColorStop(0,'#c8edff')
      halo.addColorStop(.16,'rgba(109,184,255,.49)')
      halo.addColorStop(1,'rgba(55,127,255,0)')
      ctx.fillStyle=halo
      ctx.fillRect(-93,-93,186,186)
      ctx.fillStyle='#edfaff'
      ctx.beginPath()
      ctx.arc(0,0,15,0,2*Math.PI)
      ctx.fill()
      ctx.restore()
    }
    if (mode==='dusk') {
      const glow = ctx.createRadialGradient(182,157,10,182,157,92)
      glow.addColorStop(0,'#ffde9e')
      glow.addColorStop(1,'rgba(255,184,134,0)')
      ctx.fillStyle = glow
      ctx.fillRect(90,65,184,184)
      ctx.fillStyle = '#fff1bf'
      ctx.beginPath()
      ctx.arc(182,157,12,0,2*Math.PI)
      ctx.fill()
    }
    for (let layer=0; layer<2; layer++) {
      ctx.fillStyle = hills[layer]
      ctx.beginPath()
      ctx.moveTo(0,256)
      for (let x=0; x<=512; x+=3) {
        ctx.lineTo(x,162+layer*38+17*Math.sin(x/72+layer*2)+7*Math.cos(x/25)+2*Math.sin(x*.15+layer))
      }
      ctx.lineTo(512,256)
      ctx.fill()
    }
  })
}

export function createRoom() {
  const group = new T.Group()
  const matte = (color: T.ColorRepresentation) => new T.MeshStandardMaterial({color,roughness:.9,fog:false})
  const timber = matte(0xffffff)
  timber.map = woodGrain()
  const walnut = matte(0x99795e)
  walnut.map = timber.map
  const cream = matte(0xece1cb), trim = matte(0xd4c6ac), charcoal = matte(0x403e37)
  const plaster = matte(0xc5b9a6), sage = matte(0x89998b)
  // Broad bounced light across the plaster, with darker floor and corner seams.
  plaster.map=canvasMap(512,384,ctx=>{
    const image=ctx.createImageData(512,384)
    for (let i=0;i<512*384;i++) {
      const u=(i%512)/512,v=Math.floor(i/512)/384
      const edge=Math.min(u,1-u,v,1-v)
      const light=175+67*Math.sin(Math.PI*u)*Math.sin(Math.PI*v)-53*Math.exp(-edge*20)
      const tone=light+6*Math.sin(i*157.21+Math.sin(i*63))
      image.data.set([tone*.95,tone,tone*1.02,255],4*i)
    }
    ctx.putImageData(image,0,0)
  })
  const brass = matte(0xa78251)
  brass.roughness=.32
  brass.metalness=.32
  const unit = new T.BoxGeometry()
  const transform = new T.Object3D()
  // Batch fixed joinery on each wall so orbiting the room stays inexpensive.
  const batches = new Map<T.Group,Map<T.Material,T.Matrix4[]>>()
  function box(parent:T.Group, material:T.Material, x:number,y:number,z:number, w:number,h:number,d:number, lean=0) {
    if (!batches.has(parent)) batches.set(parent,new Map())
    const materials = batches.get(parent)!
    if (!materials.has(material)) materials.set(material,[])
    transform.position.set(x,y,z)
    transform.scale.set(w,h,d)
    transform.rotation.set(0,0,lean)
    transform.updateMatrix()
    materials.get(material)!.push(transform.matrix.clone())
  }
  function turned(parent:T.Group, material:T.Material, x:number,y:number,z:number, profile:number[][]) {
    const mesh = new T.Mesh(new T.LatheGeometry(profile.map(([r,h])=>new T.Vector2(r,h)),24),material)
    mesh.position.set(x,y,z)
    parent.add(mesh)
  }

  const floorY = -5.1
  const planks = timber.map.clone()
  planks.wrapS = planks.wrapT = T.RepeatWrapping
  planks.repeat.set(5,58)
  const floorMaterial = matte(0xc5b49d)
  floorMaterial.map = planks
  const floor = new T.Mesh(new T.PlaneGeometry(76,76),floorMaterial)
  floor.rotation.x = -Math.PI/2
  floor.position.y = floorY
  group.add(floor)

  const shadowMap = canvasMap(128,128,ctx => {
    const fade = ctx.createRadialGradient(64,64,14,64,64,64)
    fade.addColorStop(0,'rgba(46,31,20,.50)')
    fade.addColorStop(.65,'rgba(46,31,20,.28)')
    fade.addColorStop(1,'rgba(46,31,20,0)')
    ctx.fillStyle = fade
    ctx.fillRect(0,0,128,128)
  })
  const shadow = new T.Mesh(new T.PlaneGeometry(16,10),new T.MeshBasicMaterial({
    map:shadowMap,transparent:true,depthWrite:false,fog:false,
  }))
  shadow.position.set(0,floorY+.008,0)
  shadow.rotation.x = -Math.PI/2
  const cabinet=new T.Group()
  cabinet.scale.set(footprintScale,1,footprintScale)
  cabinet.add(shadow)
  group.add(cabinet)

  // The tank base ends at y=-.32. A dark pad seats it on the oak cabinet.
  box(cabinet,charcoal,0,-.36,0,9.13,.08,5.61)
  box(cabinet,timber,0,-.53,0,9.64,.26,6.04)
  box(cabinet,walnut,0,-.695,0,9.51,.085,5.94)
  box(cabinet,walnut,0,-2.52,0,9.30,3.72,5.72)
  box(cabinet,charcoal,0,-4.74,0,8.70,.72,5.20)
  for (const side of [-1,1]) {
    for (let i=-1; i<=1; i++) {
      box(cabinet,timber,i*3.07,-2.51,side*2.89,3.02,3.50,.08)
      for (const inset of [-1,1]) {
        box(cabinet,walnut,i*3.07+inset*1.39,-2.51,side*2.93,.045,3.29,.026)
        box(cabinet,walnut,i*3.07,-2.51+inset*1.62,side*2.93,2.8,.05,.026)
        box(cabinet,brass,i*3.07+inset*.24,-1.04,side*2.95,.05,.11,.08)
      }
      box(cabinet,brass,i*3.07,-1.04,side*2.96,.62,.055,.065)
    }
  }

  const walls: T.Group[] = []
  function wall(x:number,z:number,yaw:number,width:number) {
    const panel = new T.Group()
    panel.position.set(x,0,z)
    panel.rotation.y = yaw
    group.add(panel)
    walls.push(panel)
    box(panel,plaster,0,3,-.15,width,16.2,.28)
    box(panel,trim,0,floorY+.21,.045,width,.42,.10)
    return panel
  }
  const back = wall(0,-8,0,24)
  const front = wall(0,12,Math.PI,24)
  const left = wall(-12,2,Math.PI/2,20)
  const right = wall(12,2,-Math.PI/2,20)

  const views = {day:windowView('day'),dusk:windowView('dusk'),night:windowView('night')}
  const pane = new T.MeshBasicMaterial({map:views.day,fog:false})
  const glass = new T.Mesh(new T.PlaneGeometry(6.8,5.0),pane)
  glass.position.set(-6,1.50,.09)
  back.add(glass)
  for (const x of [-9.45,-6,-2.55]) box(back,cream,x,1.50,.19,.14,5.26,.17)
  for (const y of [-1.07,1.22,4.07]) box(back,cream,-6,y,.19,7.04,.14,.17)
  box(back,timber,-6,-1.23,.36,7.38,.16,.76)
  box(back,brass,-6,4.40,.40,8.46,.065,.065)
  const linen = matte(0xddd2b7)
  linen.side = T.DoubleSide
  for (const side of [-1,1]) {
    const cloth = new T.PlaneGeometry(1,1,36,12)
    const pos = cloth.getAttribute('position')
    for (let i=0; i<pos.count; i++) {
      const u = pos.getX(i)+.5, v = pos.getY(i)+.5
      const fold = .12*Math.cos(7*Math.PI*u+.4*(1-v))
      const width = 1.04+.42*(1-v)-.23*Math.sin(Math.PI*v)
      pos.setXYZ(i,side*(3.26+(u-.43)*width),-1.68+6.02*v+.055*fold*(1-v),.46+fold)
    }
    pos.needsUpdate = true
    cloth.computeVertexNormals()
    const curtain = new T.Mesh(cloth,linen)
    curtain.position.x = -6
    back.add(curtain)
  }

  const covers = [0x5f7068,0xa46651,0xc9b58f,0x646f7d].map(matte)
  const clay = matte(0xb57f63)
  clay.roughness=.31
  function shelf(parent:T.Group,x:number,y:number) {
    box(parent,walnut,x,y,.56,4.4,.15,1.08)
    for (let i=0; i<6; i++) {
      const h = .68+.24*Math.sin(2*i)
      box(parent,covers[i%4],x-1.54+i*.23,y+.08+h/2,.53,.19,h,.53,i===5 ? -.17 : 0)
      if (i!==5) {
        box(parent,brass,x-1.54+i*.23,y+h-.04,.80,.15,.023,.012)
        box(parent,cream,x-1.54+i*.23,y+.26,.80,.11,.044,.012)
      }
    }
    turned(parent,clay,x+1.13,y+.08,.53,[[.24,0],[.36,.18],[.39,.48],[.23,.68],[.14,.72],[.15,.82]])
    turned(parent,sage,x+1.13,y+.08,.53,[[.36,.17],[.38,.29],[.394,.47],[.372,.52]])
    turned(parent,cream,x+1.13,y+.08,.53,[[.38,.29],[.385,.32]])
  }
  shelf(back,2.7,3.37)
  shelf(front,-3.5,.4)

  function print(parent:T.Group,x:number,y:number) {
    box(parent,walnut,x,y,.09,2.32,3.06,.16)
    box(parent,cream,x,y,.19,2.15,2.89,.04)
    box(parent,sage,x,y-.18,.23,1.63,1.94,.03)
    const sun = new T.Mesh(new T.CircleGeometry(.37,32),clay)
    sun.position.set(x+.22,y+.26,.26)
    parent.add(sun)
  }
  print(left,1,1.65)
  print(right,-1,1.85)
  print(front,4,1.65)

  const shade = new T.MeshStandardMaterial({color:0xf3dfbe,emissive:0xffb566,side:T.DoubleSide,fog:false})
  shade.map=canvasMap(256,128,ctx=>{
    const wash=ctx.createLinearGradient(0,0,0,128)
    wash.addColorStop(0,'#a59476')
    wash.addColorStop(.45,'#fff9e7')
    wash.addColorStop(1,'#c9ba98')
    ctx.fillStyle=wash
    ctx.fillRect(0,0,256,128)
    ctx.fillStyle='rgba(92,62,39,.19)'
    for (let x=0;x<256;x+=4) ctx.fillRect(x,0,1,128)
  })
  shade.emissiveMap=shade.map
  turned(back,walnut,5.9,floorY,.95,[[0,0],[.67,.03],[.61,.15],[.09,.24],[.07,5.18]])
  turned(back,shade,5.9,.02,.95,[[1.02,0],[.68,1.36],[.65,1.39]])
  turned(back,brass,5.9,.02,.95,[[1.027,0],[1.017,.042]])
  const roomLight = new T.PointLight(0xffe3b3,24,18)
  group.add(roomLight)
  for (const [parent,materials] of batches) {
    for (const [material,matrices] of materials) {
      const mesh = new T.InstancedMesh(unit,material,matrices.length)
      matrices.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix))
      parent.add(mesh)
    }
  }
  const inward = new T.Vector3(), offset = new T.Vector3()
  function updateView(camera:T.Camera) {
    // Hide a near wall and its fittings together when the orbit passes behind it.
    for (const panel of walls) {
      inward.set(0,0,1).applyQuaternion(panel.quaternion)
      panel.visible = offset.subVectors(camera.position,panel.position).dot(inward)>1.65
    }
  }
  function setLighting(mode:LightingMode) {
    const preset = lightingPresets[mode]
    pane.map = views[mode]
    shade.emissiveIntensity = preset.shade
    roomLight.color.setHex(preset.lamp)
    roomLight.intensity = preset.lampIntensity
    if (mode==='night') roomLight.position.set(5.9,.60,-6.85)
    else roomLight.position.set(-6,3.2,-5.6)
  }
  return {group,updateView,setLighting}
}
