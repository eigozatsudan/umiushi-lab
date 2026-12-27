import * as T from 'three'
import type {createAquarium} from './aquarium'
import {createPortraitRenderer} from './portrait'
import {createRoom} from './room'
import {createBedCaustics, createWaterLight} from './waterLight'
import {lightingForHour, lightingPresets, type LightingMode} from './lighting'
import {createContactShade} from './contactShade'
import type {Specimen} from './specimen'

export function createLightingController(scene:T.Scene,renderer:T.WebGLRenderer,
  aquarium:ReturnType<typeof createAquarium>,viewport:HTMLElement,mobile:MediaQueryList) {
  const ambient = new T.HemisphereLight()
  const light = new T.DirectionalLight()
  const waterLight = createWaterLight(mobile.matches)
  const moonReflection = new T.Uniform(0)
  const lightingButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.lighting-shortcuts button'))
  let lighting:LightingMode='day'
  const room = createRoom()
  const shade=createContactShade()
  const water=createBedCaustics(aquarium.surfaces,waterLight.map!,shade.map)
  water.immerse(aquarium.seaweed.group,'seaweed')
  const roomBackground = new T.Color()
  const inspectionLight = new T.PointLight(0xffe6b8,0,2.2)
  const tapHint = document.getElementById('tap-hint')!
  let lightUntil = 0
  let refreshNext=true
  function applyLighting(mode:LightingMode) {
    refreshNext=true
    lighting=mode
    const preset = lightingPresets[mode]
    for (const button of lightingButtons) button.setAttribute('aria-pressed',String(button.value===mode))
    ambient.color.setHex(preset.sky)
    ambient.groundColor.setHex(preset.ground)
    ambient.intensity = preset.ambient
    light.color.setHex(preset.sun)
    light.intensity = preset.sunIntensity
    waterLight.color.setHex(preset.waterLight)
    waterLight.intensity = preset.waterIntensity
    if (mode==='dusk') {
      light.position.set(-6,3,-5.6)
      waterLight.position.set(-5.4,3.5,-5.6)
    } else if (mode==='night') {
      // Raking moonlight catches the wet mantle and feelers against the darker sand.
      light.position.set(-3.5,5.1,-5.4)
      waterLight.position.set(-1.8,5.8,-4.2)
    } else {
      light.position.set(-3,8,4)
      waterLight.position.set(-2.4,8.2,-2.1)
    }
    water.tint.value.setHex(preset.fog)
    water.density.value=preset.density
    room.setLighting(mode)
    aquarium.setWaterColor(mode)
    water.strength.value=preset.caustics
    roomBackground.setHex(preset.room)
    viewport.classList.toggle('night', mode==='night')
    tapHint.textContent = mode==='night' ? 'タップで照らす・起こす' : 'タップで起こす'
    lightUntil = 0
    inspectionLight.intensity = 0
  }
  applyLighting('day')
  scene.add(ambient,light,waterLight,waterLight.target,inspectionLight)
  const portrait = createPortraitRenderer(renderer,[ambient,light,waterLight])
  // The portrait has its own light and always needs a fresh shadow.
  waterLight.shadow.autoUpdate=false
  function takePortrait(...args:Parameters<typeof portrait>) {
    water.immerse(args[0])
    const previousMoon=moonReflection.value, previousWater=water.active.value
    moonReflection.value=0
    water.active.value=false
    // The portrait renders synchronously, only its pixel readback is pending.
    try { return portrait(...args) }
    finally {
      water.active.value=previousWater
      moonReflection.value=previousMoon
    }
  }
  // Keep the specimen portraits in daylight while the tank follows local time at startup.
  applyLighting(lightingForHour(new Date().getHours()))
  scene.background = roomBackground

  function resizeShadow() {
    const size = mobile.matches ? 512 : 1024
    if (waterLight.shadow.mapSize.x !== size) {
      waterLight.shadow.mapSize.set(size,size)
      waterLight.shadow.map?.dispose()
      waterLight.shadow.map = null
    }
  }
  resizeShadow()
  mobile.addEventListener('change',resizeShadow)

  function illuminate(ray:T.Ray,waterBounds:T.Box3,hit?:T.Intersection) {
    if (lighting==='night') {
      const point=hit?.point ?? ray.intersectBox(waterBounds,new T.Vector3())
      if (point) {
        // Aim from the viewer's side so a tap on a rock lights its visible face.
        inspectionLight.position.copy(point).addScaledVector(ray.direction,hit ? -.5 : .5)
        lightUntil=performance.now()+5000
      }
    }
  }
  function prepareView(camera:T.Camera,time:number,residents:readonly Specimen[],snail:T.Group,food:T.Group,force=false) {
    // Count rendered frames so slow devices also skip every other shadow pass.
    const refresh=force || !mobile.matches || !waterLight.shadow.map || refreshNext
    refreshNext=!refresh
    waterLight.shadow.needsUpdate=refresh
    aquarium.reuseReflection(!refresh)
    for (const resident of residents) water.immerse(resident.slug)
    for (const meal of food.children) water.immerse(meal)
    water.immerse(snail)
    shade.update(residents,snail,aquarium.heightAt)
    inspectionLight.intensity=2.4*T.MathUtils.clamp((lightUntil-time)/1000,0,1)
    moonReflection.value=lighting==='night' ? 1 : 0
    room.updateView(camera)
  }
  for (const button of lightingButtons) {
    button.onclick=()=>{
      const mode=button.value
      if (lighting!==mode && (mode==='day' || mode==='dusk' || mode==='night')) applyLighting(mode)
    }
  }
  return {room,moonReflection,takePortrait,illuminate,prepareView,immerse:water.immerse,
    get inspectionActive(){return inspectionLight.intensity>0},
    advance:water.advance,get label(){return lightingButtons.find(button=>button.value===lighting)!.textContent!}}
}
