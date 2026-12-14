import * as T from 'three'
import type {createAquarium} from './aquarium'
import {createPortraitRenderer} from './portrait'
import {createRoom} from './room'
import {createBedCaustics, createWaterLight} from './waterLight'
import {lightingForHour, lightingPresets} from './lighting'
import {createContactShade} from './contactShade'
import type {Specimen} from './specimenManager'

export function createLightingController(scene:T.Scene,renderer:T.WebGLRenderer,
  aquarium:ReturnType<typeof createAquarium>,viewport:HTMLElement,mobile:MediaQueryList) {
  const ambient = new T.HemisphereLight()
  const light = new T.DirectionalLight()
  const waterLight = createWaterLight(mobile.matches)
  const moonReflection = new T.Uniform(0)
  const lighting = document.querySelector<HTMLSelectElement>('#lighting')!
  const shortcuts = document.querySelector<HTMLElement>('.lighting-shortcuts')!
  const lightingButtons = Array.from(lighting.options,option=>{
    const button = document.createElement('button')
    button.type = 'button'
    button.value = option.value
    button.textContent = option.text
    button.onclick = ()=>{
      if (lighting.value===button.value) return
      lighting.value = button.value
      applyLighting()
    }
    shortcuts.append(button)
    return button
  })
  const room = createRoom()
  const shade=createContactShade()
  const water=createBedCaustics(aquarium.surfaces,waterLight.map!,shade.map)
  water.immerse(aquarium.seaweed.group)
  const roomBackground = new T.Color()
  const inspectionLight = new T.PointLight(0xffe6b8,0,2.2)
  const tapHint = document.getElementById('tap-hint')!
  let lightUntil = 0
  function applyLighting() {
    const value = lighting.value
    const mode = value==='night' || value==='dusk' ? value : 'day'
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
      light.position.set(2,3,-6)
      waterLight.position.set(-1.8,5.8,-4.2)
    } else {
      light.position.set(-3,8,4)
      waterLight.position.set(-2.4,8.2,-2.1)
    }
    water.tint.value.setHex(preset.fog)
    water.density.value=preset.density
    room.setLighting(mode)
    aquarium.setWaterColor(mode)
    aquarium.waterSurface.material.uniforms.tint.value.setHex(preset.water)
    aquarium.waterSurface.material.uniforms.nightGlass.value=mode==='night' ? 1 : 0
    water.strength.value=preset.caustics
    roomBackground.setHex(preset.room)
    viewport.classList.toggle('night', mode==='night')
    tapHint.textContent = mode==='night' ? 'タップで照らす・起こす' : 'タップで起こす'
    lightUntil = 0
    inspectionLight.intensity = 0
  }
  applyLighting()
  scene.add(ambient,light,waterLight,waterLight.target,inspectionLight)
  const portrait = createPortraitRenderer(renderer,[ambient,light,waterLight])
  function takePortrait(...args:Parameters<typeof portrait>) {
    water.immerse(args[0])
    water.active.value=false
    try { return portrait(...args) }
    finally { water.active.value=true }
  }
  // Keep the specimen portraits in daylight while the tank follows local time at startup.
  lighting.value = lightingForHour(new Date().getHours())
  applyLighting()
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
    if (lighting.value==='night') {
      const point=hit?.point ?? ray.intersectBox(waterBounds,new T.Vector3())
      if (point) {
        // Aim from the viewer's side so a tap on a rock lights its visible face.
        inspectionLight.position.copy(point).addScaledVector(ray.direction,hit ? -.5 : .5)
        lightUntil=performance.now()+5000
      }
    }
  }
  function prepareView(camera:T.Camera,time:number,residents:readonly Specimen[],snail:T.Group,food:T.Group) {
    for (const resident of residents) water.immerse(resident.slug)
    for (const meal of food.children) water.immerse(meal)
    water.immerse(snail)
    shade.update(residents,snail,aquarium.heightAt)
    inspectionLight.intensity=2.4*T.MathUtils.clamp((lightUntil-time)/1000,0,1)
    moonReflection.value=lighting.value==='night' ? 1 : 0
    room.updateView(camera)
  }
  function enable() {
    lighting.addEventListener('change',applyLighting)
    lighting.disabled=false
  }
  return {room,moonReflection,takePortrait,illuminate,prepareView,enable,
    advance:water.advance,get label(){return lighting.selectedOptions[0].text}}
}
