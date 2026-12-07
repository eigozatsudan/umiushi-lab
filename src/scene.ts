import * as T from 'three'
import {createGroundHeight} from './ground'
import {createCrawl, createRestSchedule} from './crawl'
import {onTankTap} from './tankTap'
import {observationDirection} from './observationView'
import {createPortraitRenderer} from './portrait'
import {createControls} from './controls'
import {createAquarium} from './aquarium'
import {createRoom} from './room'
import {createWaterLight} from './waterLight'
import {species, type Species} from './species'
import {createSurfaceDrift} from './surfaceDrift'
import {createSeaSlug} from './seaSlug'

export function startScene(canvas: HTMLCanvasElement) {
  const mobile = matchMedia('(pointer: coarse), (max-width: 780px)')
  const renderer = new T.WebGLRenderer({canvas, alpha:true, antialias:true, powerPreference:'low-power'})
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.setClearColor(0,0)
  const scene = new T.Scene()
  const fog = new T.FogExp2(0xffffff)
  scene.fog = fog
  const ambient = new T.HemisphereLight()
  const light = new T.DirectionalLight()
  const waterLight = createWaterLight(mobile.matches)
  const lighting = document.querySelector<HTMLSelectElement>('#lighting')!
  const viewport = document.getElementById('viewport')!
  const room = createRoom()
  const roomBackground = new T.Color()
  function applyLighting() {
    const night = lighting.value === 'night'
    ambient.color.setHex(night ? 0x9bbdee : 0xe1ffff)
    ambient.groundColor.setHex(night ? 0x58637c : 0x91a6aa)
    ambient.intensity = night ? .72 : 1.35
    light.color.setHex(night ? 0xabcfff : 0xfff4d5)
    light.intensity = night ? .55 : 1.15
    waterLight.color.setHex(night ? 0x99cafa : 0xfff2d7)
    waterLight.intensity = night ? 66 : 148
    fog.color.setHex(night ? 0x193552 : 0x3d858a)
    fog.density = night ? .036 : .024
    room.setNight(night)
    roomBackground.setHex(night ? 0x354454 : 0xbcb5a6)
    viewport.classList.toggle('night', night)
  }
  applyLighting()
  light.position.set(-3,8,4)
  scene.add(ambient,light,waterLight,waterLight.target)
  const aquarium=createAquarium()
  const {tank,particles}=aquarium
  for (const surface of aquarium.surfaces) surface.receiveShadow = true
  for (const rock of [aquarium.centerRock,aquarium.leftRock,aquarium.rightRock]) rock.castShadow = true
  for (const clump of aquarium.seaweed.group.children) clump.castShadow = clump.receiveShadow = true
  const heightAt=createGroundHeight(aquarium.surfaces)
  const selector=document.querySelector<HTMLSelectElement>('#specimen-select')!
  const specimenImage=document.querySelector<HTMLImageElement>('#specimen')!
  const takePortrait = createPortraitRenderer(renderer,[ambient,light,waterLight])
  const residents: Species[]=['blue','blue','blue','dancer','leaf','dragon','anna','exoptata','verconis']
  const count=residents.length
  const start=Math.random()
  const groundCount=residents.filter(kind=>kind!=='dragon').length
  const initialRests=createRestSchedule(groundCount)
  let groundIndex=0
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const specimens=residents.map((kind,index)=>{
    const info=species[kind]
    const model=createSeaSlug(index,kind)
    const {slug}=model
    slug.traverse(part => {
      if (!(part instanceof T.Mesh)) return
      part.castShadow = part.receiveShadow = true
    })
    const drift=kind==='dragon' ? createSurfaceDrift(slug) : undefined
    const crawl=drift ? undefined : createCrawl(slug,aquarium,(start+groundIndex/groundCount)%1,initialRests[groundIndex++],info.swims,.45)
    const phase=index*2*Math.PI/count
    crawl?.advance(0)
    model.poseBody(phase,.08)
    if(drift) drift.advance(0,reduced.matches)
    else model.settleOnGround(heightAt)
    const id='#'+String(index+1).padStart(3,'0')
    selector.add(new Option(id+'　'+info.name,String(index)))
    return {...model, crawl, drift, phase, photo: '', id, info, kind}
  })
  const crawlers=specimens.flatMap(({crawl})=>crawl ? [crawl] : [])
  const roots=specimens.map(specimen=>specimen.slug)
  scene.add(tank,...roots,room.group)
  scene.background = roomBackground
  let selected=specimens[0]
  document.getElementById('population-count')!.textContent=String(specimens.length)
  selector.disabled=false
  let following=false
  const movement=new T.Vector3()
  const camera=new T.PerspectiveCamera(35,1,.1,80)
  camera.position.set(3.4,4.1,9.4)
  const controls=createControls(camera,canvas)
  function applyQuality() {
    renderer.setPixelRatio(Math.min(devicePixelRatio,mobile.matches ? 1.5 : 2))
    const size = mobile.matches ? 512 : 1024
    if (waterLight.shadow.mapSize.x !== size) {
      waterLight.shadow.mapSize.set(size,size)
      waterLight.shadow.map?.dispose()
      waterLight.shadow.map = null
    }
  }
  applyQuality()
  mobile.addEventListener('change',applyQuality)
  const direction=new T.Vector3(.32,.34,1).normalize()
  const viewName=document.getElementById('viewname')!
  function framingDistance() {
    return following ? Math.max(2.2,3.15/camera.aspect) : Math.max(12.6,19/camera.aspect)
  }
  function stopOrbit() {
    controls.enableDamping=false
    controls.update()
    controls.enableDamping=true
  }
  function reset(){
    stopOrbit()
    following=false
    controls.minDistance=2.2
    controls.target.set(0,1,0)
    const distance=framingDistance()
    camera.position.copy(controls.target).addScaledVector(direction,distance)
    controls.update()
    viewName.textContent='PERSPECTIVE'
  }
  function resize(){
    const {width,height}=canvas.getBoundingClientRect()
    if (!width || !height) return
    const previousDistance = framingDistance()
    renderer.setSize(width,height,false)
    camera.aspect=width/height
    camera.updateProjectionMatrix()
    const distance = framingDistance()
    const offset = camera.position.clone().sub(controls.target)
    controls.maxDistance = Math.max(24,19/camera.aspect)
    offset.setLength(T.MathUtils.clamp(offset.length()*distance/previousDistance,controls.minDistance,controls.maxDistance))
    camera.position.copy(controls.target).add(offset)
    controls.update()
  }
  resize()
  reset()
  new ResizeObserver(()=>{resize()}).observe(canvas.parentElement!)
  document.getElementById('reset')!.onclick=reset
  const obstacles = [...aquarium.surfaces,...aquarium.seaweed.group.children]
  let autoView=false, checkViewIn=0
  let turnTo:T.Vector3|undefined
  controls.addEventListener('start',()=>{autoView=false; turnTo=undefined})
  function focus(){
    stopOrbit()
    following=true
    controls.minDistance=1.1
    controls.target.copy(selected.slug.position).y+=selected.drift ? -.04 : .14
    tank.updateWorldMatrix(true,true)
    const distance=framingDistance()
    const clear=observationDirection(controls.target,distance,direction,selected.viewSamples(),obstacles)
    camera.position.copy(controls.target).addScaledVector(clear,distance)
    autoView=true
    turnTo=undefined
    checkViewIn=.8
    controls.update()
    viewName.textContent='SPECIMEN '+selected.id
  }
  document.getElementById('focus')!.onclick=focus
  const wakeStatus=document.getElementById('wake-status')!
  let clearStatus=0
  function showPortrait() {
    selected.photo ||= takePortrait(selected.slug)
    if (selected.photo) specimenImage.src=selected.photo
    else specimenImage.removeAttribute('src')
  }
  canvas.addEventListener('webglcontextrestored',showPortrait)
  function select(index:number){
    selected=specimens[index]
    selector.selectedIndex=index
    showPortrait()
    wakeStatus.textContent=''
    specimenImage.alt=selected.info.name+'の模型'
    document.querySelector('.spec h2')!.textContent=selected.info.name
    document.querySelector('.spec .latin')!.textContent=selected.info.latin
    document.getElementById('body-color')!.textContent=selected.info.colors
    const [first,second]=selected.info.swatch
    document.querySelector<HTMLElement>('.swatch')!.style.background=
      `linear-gradient(90deg,${first} 55%,${second} 55%)`
    if(following) focus()
  }
  select(0)
  selector.onchange=()=>select(selector.selectedIndex)
  function zoom(factor:number){
    const offset=camera.position.clone().sub(controls.target)
    offset.setLength(T.MathUtils.clamp(offset.length()*factor,controls.minDistance,controls.maxDistance))
    camera.position.copy(controls.target).add(offset)
    controls.update()
  }
  document.getElementById('zoomin')!.onclick=()=>zoom(.8)
  document.getElementById('zoomout')!.onclick=()=>zoom(1.25)
  const ripple=document.createElement('span')
  ripple.className='tap-ripple'
  canvas.after(ripple)
  const picker=new T.Raycaster()
  let timeSinceStart=Infinity
  function allowAutomaticStart() {
    if (timeSinceStart<4) return false
    timeSinceStart=0
    return true
  }
  function wakeSelected() {
    const started=selected.drift?.wake() ?? selected.crawl?.wake(true)
    if(started && selected.crawl) timeSinceStart=0
    if (reduced.matches) {
      wakeStatus.textContent=selected.id+(started ? ' が反応しました' : ' は活動中です')
      window.clearTimeout(clearStatus)
      clearStatus=window.setTimeout(()=>{wakeStatus.textContent=''},3000)
    }
  }
  document.getElementById('wake')!.onclick=wakeSelected
  const pickables = [...roots,...aquarium.surfaces,aquarium.seaweed.group]
  onTankTap(canvas,(x,y)=>{
    const rect=canvas.getBoundingClientRect()
    picker.setFromCamera(new T.Vector2((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2),camera)
    const hit=picker.intersectObjects(pickables,true)[0]
    if(hit){
      let root:T.Object3D|null=hit.object
      while(root && root.parent!==scene) root=root.parent
      const index=roots.findIndex(slug=>slug===root)
      if(index>=0 && specimens[index]!==selected) select(index)
    }
    wakeSelected()
    ripple.style.left=(x-rect.left)+'px'
    ripple.style.top=(y-rect.top)+'px'
    ripple.getAnimations().forEach(animation=>animation.cancel())
    ripple.animate([
      {opacity:.85, transform:'translate(-50%,-50%) scale(1)'},
      {opacity:0, transform:'translate(-50%,-50%) scale('+(reduced.matches?1:2.6)+')'}
    ],{duration:500,easing:'ease-out'})
  })
  const viewOffset = new T.Vector3()
  const orbit = new T.Spherical(), goalOrbit = new T.Spherical()
  function followView(seconds:number) {
    const distance=viewOffset.subVectors(camera.position,controls.target).length()
    viewOffset.normalize()
    checkViewIn-=seconds
    if (!turnTo && checkViewIn<=0) {
      const clear=observationDirection(controls.target,distance,viewOffset,selected.viewSamples(),obstacles,4)
      if (clear.dot(viewOffset)<.999) turnTo=clear
      checkViewIn=.8
    }
    if (turnTo) {
      orbit.setFromVector3(viewOffset)
      goalOrbit.setFromVector3(turnTo)
      const angle=goalOrbit.theta-orbit.theta
      const blend=reduced.matches ? 1 : -Math.expm1(-5*seconds)
      orbit.theta+=Math.atan2(Math.sin(angle),Math.cos(angle))*blend
      orbit.phi=T.MathUtils.lerp(orbit.phi,goalOrbit.phi,blend)
      viewOffset.setFromSpherical(orbit)
      camera.position.copy(controls.target).addScaledVector(viewOffset,distance)
      if (viewOffset.dot(turnTo)>.9999) turnTo=undefined
    }
  }
  let previous=0
  function frame(time:number){
    if(time-previous < (mobile.matches?32:15))return
    const seconds=previous===0?0:Math.min((time-previous)/1000,.1)
    previous=time
    timeSinceStart+=seconds
    movement.copy(selected.slug.position)
    let groundIndex=0
    for(const specimen of specimens){
      let activity=0, swim=0, stroke=0
      if(specimen.drift){
        activity=specimen.drift.advance(seconds,reduced.matches)
      }else if(specimen.crawl){
        const leader=crawlers[(++groundIndex)%crawlers.length]
        activity=specimen.crawl.advance(seconds,leader.progress,allowAutomaticStart)
        swim=specimen.crawl.swim
        stroke=specimen.crawl.stroke
      }
      if(!reduced.matches) specimen.phase=(specimen.phase+seconds*(.28+.52*activity+1.35*stroke))%(2*Math.PI)
      specimen.poseBody(specimen.phase,reduced.matches ? .08 : .08+.92*Math.max(activity,stroke),specimen.drift?.crossflow)
      if(specimen.crawl) specimen.settleOnGround(heightAt,swim)
    }
    if(following){
      movement.subVectors(selected.slug.position,movement)
      camera.position.add(movement)
      controls.target.add(movement)
      if (autoView) followView(seconds)
    }
    if (!reduced.matches) {
      aquarium.seaweed.advance(seconds)
      particles.position.y=.065*Math.sin(time*.0005)
    }
    controls.update()
    room.updateView(camera)
    renderer.render(scene,camera)
  }
  function visibility(){
    previous=0
    renderer.setAnimationLoop(document.hidden?null:frame)
  }
  document.addEventListener('visibilitychange',visibility)
  visibility()
  lighting.addEventListener('change', applyLighting)
  lighting.disabled = false
}
