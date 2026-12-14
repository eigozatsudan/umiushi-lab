import * as T from 'three'
import {shadeSand} from './substrate'
import {onTankTap} from './tankTap'
import {pickVisible} from './sightLines'
import type {CaptureObservation} from './observationJournal'
import {createAquarium} from './aquarium'
import {createSnail} from './snail'
import {defaultResidents, initialResidents, InvalidPopulationError, readPopulation} from './populationStore'
import {createLightingController} from './lightingController'
import {createCameraController} from './cameraController'
import {createSpecimenManager} from './specimenManager'

export async function startScene(canvas: HTMLCanvasElement, onFirstFrame?:()=>void): Promise<CaptureObservation> {
  const mobile = matchMedia('(pointer: coarse), (max-width: 780px)')
  const renderer = new T.WebGLRenderer({canvas, alpha:true, antialias:true, powerPreference:'low-power'})
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.setClearColor(0,0)
  const scene = new T.Scene()
  const viewport = document.getElementById('viewport')!
  const viewer = viewport.parentElement!
  const surfaceSwimmers:T.Group[]=[]
  const aquarium=createAquarium(surfaceSwimmers)
  const lighting=createLightingController(scene,renderer,aquarium,viewport,mobile)
  const {tank,particles,heightAt}=aquarium
  for (const surface of aquarium.surfaces) surface.receiveShadow = true
  for (const rock of [aquarium.centerRock,aquarium.leftRock,aquarium.rightRock]) rock.castShadow = true
  for (const clump of aquarium.seaweed.group.children) clump.castShadow = clump.receiveShadow = true
  shadeSand(aquarium.floor,heightAt)
  const snail=createSnail(heightAt)
  tank.add(snail.group)
  const compactLayout=matchMedia('(max-width: 780px), (orientation: landscape) and (max-width: 1024px) and (max-height: 520px)')
  const observationControls=document.querySelector<HTMLElement>('.observation-controls')!
  const feedingControls=document.querySelector<HTMLElement>('.feeding-controls')!
  function placeObservationControls() {
    if (compactLayout.matches) {
      viewer.append(observationControls)
      observationControls.append(feedingControls)
    } else {
      viewer.insertBefore(feedingControls,viewport)
      document.querySelector('aside .spec')!.prepend(observationControls)
    }
  }
  placeObservationControls()
  compactLayout.addEventListener('change',placeObservationControls)

  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let provisional=false
  const residents=await readPopulation().catch(error=>{
    provisional=true
    return error instanceof InvalidPopulationError ? defaultResidents() : initialResidents()
  })
  const manager=createSpecimenManager(scene,aquarium,heightAt,surfaceSwimmers,residents,
    lighting.moonReflection,lighting.takePortrait,reduced,provisional)
  scene.add(tank,...manager.roots,lighting.room.group)
  function updatePixelRatio() {
    const ratio=Math.min(devicePixelRatio,mobile.matches ? 1.5 : 2)
    if (renderer.getPixelRatio()!==ratio) renderer.setPixelRatio(ratio)
    particles.material.uniforms.pixelRatio.value=ratio
  }
  updatePixelRatio()
  mobile.addEventListener('change',updatePixelRatio)
  const view=createCameraController(renderer,aquarium,heightAt,snail.group,manager,reduced,compactLayout)
  const {camera,waterBounds}=view

  function renderView(time:number) {
    aquarium.seaweed.setDetail(camera)
    lighting.prepareView(camera,time,manager.specimens,snail.group,manager.feeding.food)
    view.updateMarker(time)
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
    if (!renderer.getContext().isContextLost()) renderView(performance.now())
  },view.rosterChanged)

  const ripple=document.createElement('span')
  ripple.className='tap-ripple'
  canvas.after(ripple)
  const picker=new T.Raycaster()
  const scenery = [...aquarium.surfaces,aquarium.seaweed.group,snail.group,manager.feeding.food]
  onTankTap(canvas,(x,y)=>{
    const rect=canvas.getBoundingClientRect()
    picker.setFromCamera(new T.Vector2((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2),camera)
    const hit=pickVisible(picker,[...manager.roots,...scenery])
    if (manager.feeding.handleTap(hit)) return
    lighting.illuminate(picker.ray,waterBounds,hit)
    let root:T.Object3D|null=hit?.object ?? null
    while (root && root.parent!==scene) root=root.parent
    manager.tap(root)
    ripple.style.left=(x-rect.left)+'px'
    ripple.style.top=(y-rect.top)+'px'
    ripple.getAnimations().forEach(animation=>animation.cancel())
    ripple.animate([
      {opacity:.85, transform:'translate(-50%,-50%) scale(1)'},
      {opacity:0, transform:'translate(-50%,-50%) scale('+(reduced.matches?1:2.6)+')'}
    ],{duration:500,easing:'ease-out'})
  })

  let previous=0
  function frame(time:number){
    if(time-previous < (mobile.matches?32:15))return
    updatePixelRatio()
    const seconds=previous===0?0:Math.min((time-previous)/1000,.1)
    previous=time
    manager.advance(seconds)
    view.advance(seconds)
    if (!reduced.matches) {
      snail.advance(seconds)
      aquarium.seaweed.advance(seconds)
      lighting.advance(seconds)
      aquarium.waterSurface.material.uniforms.phase.value+=seconds*.54
    }
    renderView(time)
  }
  function visibility(){
    previous=0
    renderer.setAnimationLoop(document.hidden || renderer.getContext().isContextLost() ? null : frame)
  }
  document.addEventListener('visibilitychange',visibility)
  const live=viewport.querySelector<HTMLElement>('.hud strong')!
  const online=document.querySelector<HTMLElement>('.online')!
  const liveLabel=live.textContent
  canvas.addEventListener('webglcontextlost',()=>{
    visibility()
    view.clearMarker()
    live.textContent='描画を一時停止'
    online.textContent='RENDERER OFFLINE'
  })
  canvas.addEventListener('webglcontextrestored',()=>{
    live.textContent=liveLabel
    online.textContent='● SYSTEM ONLINE'
    manager.showPortrait()
    visibility()
  })
  visibility()
  lighting.enable()
  return ()=>{
    if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost')
    renderView(performance.now())
    return {
      view:view.mode,
      specimen:manager.observationLabel,
      lighting:lighting.label,time:Date.now(),
    }
  }
}
