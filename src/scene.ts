import * as T from 'three'
import {shadeSand} from './substrate'
import {onTankTap, tankPoint} from './tankTap'
import {pickNearbySpecimen, pickVisible} from './sightLines'
import type {CaptureObservation} from './observationJournal'
import {createAquarium} from './aquarium'
import {createSnail} from './snail'
import {createFishSchool} from './fish'
import {startupPopulation} from './populationStore'
import {createLightingController} from './lightingController'
import {createCameraController} from './cameraController'
import {createViewResolution} from './observationView'
import {createSpecimenManager} from './specimenManager'

export async function startScene(canvas: HTMLCanvasElement, compactLayout: MediaQueryList, onFirstFrame?:()=>void): Promise<CaptureObservation> {
  const mobile = matchMedia('(pointer: coarse), (max-width: 780px)')
  const renderer = new T.WebGLRenderer({canvas, alpha:true, antialias:true, powerPreference:'low-power'})
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.setClearColor(0,0)
  const scene = new T.Scene()
  const viewport = document.getElementById('viewport')!
  const surfaceSwimmers:T.Group[]=[]
  const aquarium=createAquarium(surfaceSwimmers)
  const lighting=createLightingController(scene,renderer,aquarium,viewport,mobile)
  const {tank,particles,heightAt}=aquarium
  for (const surface of aquarium.surfaces) surface.receiveShadow = true
  for (const rock of [aquarium.centerRock,aquarium.leftRock,aquarium.rightRock]) rock.castShadow = true
  for (const clump of aquarium.seaweed.group.children) clump.castShadow = clump.receiveShadow = true
  shadeSand(aquarium.floor,heightAt)
  const snail=createSnail(heightAt)
  const fish=createFishSchool(lighting.moonReflection)
  tank.add(snail.group,fish.group)
  lighting.immerse(fish.group)
  const fishToggle=document.querySelector<HTMLButtonElement>('#fish-toggle')!
  const fishKey='umiushi-show-fish'
  let showFish=true
  try { showFish=localStorage.getItem(fishKey)!=='false' } catch { /* Storage is optional. */ }
  fishToggle.setAttribute('aria-pressed',String(showFish))
  fishToggle.onclick=()=>{
    showFish=!showFish
    if (showFish) fish.advance(0,manager.specimens,reduced.matches)
    fishToggle.setAttribute('aria-pressed',String(showFish))
    try { localStorage.setItem(fishKey,String(showFish)) } catch { /* Keep the choice for this visit. */ }
  }
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const {residents,provisional}=await startupPopulation()
  const manager=createSpecimenManager(scene,aquarium,heightAt,surfaceSwimmers,residents,
    lighting.moonReflection,lighting.takePortrait,reduced,provisional)
  scene.add(tank,...manager.roots,lighting.room.group)
  const view=createCameraController(renderer,aquarium,heightAt,snail.group,manager,reduced,compactLayout)
  const {camera,waterBounds}=view
  const viewResolution=createViewResolution()
  let running=false, inView=true

  function renderView(time:number,photo=false) {
    const ratio=viewResolution(camera,mobile.matches,devicePixelRatio,photo)
    if (renderer.getPixelRatio()!==ratio) renderer.setPixelRatio(ratio)
    particles.material.uniforms.pixelRatio.value=ratio
    const following=view.mode==='specimen'
    fish.group.visible=showFish && !following
    if (fishToggle.disabled!==following) fishToggle.disabled=following
    aquarium.seaweed.setDetail(camera)
    for (const specimen of manager.specimens) specimen.setDetail(camera)
    lighting.prepareView(camera,time,manager.specimens,snail.group,manager.feeding.food)
    view.updateMarker()
    renderer.render(scene,camera)
    if (onFirstFrame && !renderer.getContext().isContextLost()) {
      document.querySelector('.online')!.textContent='● SYSTEM ONLINE'
      onFirstFrame()
      onFirstFrame=undefined
    }
  }
  manager.connect(()=>{
    view.selectionChanged()
    // Present the live view in the same turn as the offscreen portrait.
    if ((running || onFirstFrame) && !renderer.getContext().isContextLost()) renderView(performance.now())
  },view.rosterChanged)

  const ripple=document.createElement('span')
  ripple.className='tap-ripple'
  canvas.after(ripple)
  const picker=new T.Raycaster()
  const scenery = [...aquarium.surfaces,aquarium.seaweed.group,snail.group,fish.group,manager.feeding.food]
  onTankTap(canvas,(clientX,clientY,pointerType,rect)=>{
    const {x,y,width,height}=tankPoint(clientX,clientY,rect,viewport.classList.contains('rotated'))
    const tap=new T.Vector2(x/width*2-1,1-y/height*2)
    const objects=[...manager.roots,...scenery]
    picker.setFromCamera(tap,camera)
    const hit=pickVisible(picker,objects)
    if (manager.feeding.handleTap(hit)) return
    lighting.illuminate(picker.ray,waterBounds,hit)
    let root:T.Object3D|null=hit?.object ?? null
    while (root && root.parent!==scene && root!==fish.group) root=root.parent
    if (pointerType==='touch' && view.mode==='overview' && (!root || root===tank)) {
      root=pickNearbySpecimen(tap,camera,width,height,manager.specimens,objects)
    }
    if (root===fish.group) {
      if (!reduced.matches) fish.startle(hit?.object)
    } else manager.tap(root)
    ripple.style.left=x+'px'
    ripple.style.top=y+'px'
    ripple.getAnimations().forEach(animation=>animation.cancel())
    ripple.animate([
      {opacity:.85, transform:'translate(-50%,-50%) scale(1)'},
      {opacity:0, transform:'translate(-50%,-50%) scale('+(reduced.matches?1:2.6)+')'}
    ],{duration:500,easing:'ease-out'})
  })

  let previous=0
  function frame(time:number){
    if(time-previous < (mobile.matches?32:15))return
    const seconds=previous===0?0:Math.min((time-previous)/1000,.1)
    previous=time
    if (!reduced.matches) aquarium.waterSurface.material.uniforms.phase.value+=seconds*.54
    manager.advance(seconds)
    view.advance(seconds)
    if (showFish) fish.advance(seconds,manager.specimens,reduced.matches)
    if (!reduced.matches) {
      snail.advance(seconds)
      aquarium.seaweed.advance(seconds)
      lighting.advance(seconds)
    }
    renderView(time)
  }
  function visibility(){
    const active=inView && !document.hidden && !document.querySelector('dialog[open]') &&
      !renderer.getContext().isContextLost()
    if (running===active) return
    running=active
    previous=0
    renderer.setAnimationLoop(active ? frame : null)
  }
  // Scrolling to the journal and opening a photo both leave the tab visible.
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries=>{
      inView=entries[entries.length-1].isIntersecting
      visibility()
    }).observe(canvas)
  }
  const dialogs=new MutationObserver(visibility)
  document.querySelectorAll('dialog').forEach(dialog=>dialogs.observe(dialog,{attributeFilter:['open']}))
  document.addEventListener('visibilitychange',visibility)
  const live=viewport.querySelector<HTMLElement>('.hud strong')!
  const online=document.querySelector<HTMLElement>('.online')!
  const liveLabel=live.textContent
  canvas.addEventListener('webglcontextlost',()=>{
    visibility()
    view.clearMarker()
    live.textContent='描画を一時停止'
    live.classList.add('paused')
    online.textContent='RENDERER OFFLINE'
  })
  canvas.addEventListener('webglcontextrestored',()=>{
    live.textContent=liveLabel
    live.classList.remove('paused')
    online.textContent='● SYSTEM ONLINE'
    manager.showPortrait()
    visibility()
  })
  visibility()
  return ()=>{
    if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost')
    renderView(performance.now(),true)
    return {
      view:view.mode,
      specimen:manager.observationLabel,
      lighting:lighting.label,time:Date.now(),
    }
  }
}
