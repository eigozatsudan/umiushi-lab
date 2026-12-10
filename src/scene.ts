import * as T from 'three'
import {createSandTrails} from './sandTrails'
import {createGroundHeight} from './ground'
import {createCrawl, createRestSchedule, crawlSpeed, residentCrawlScale, planCrawlerSpacing} from './crawl'
import {onTankTap} from './tankTap'
import {createOverviewFraming, createViewZoom, keepCameraAboveGround, startObservationSearch, observationDistance} from './observationView'
import {createSightLines, pickVisible} from './sightLines'
import {createPortraitRenderer} from './portrait'
import type {CaptureObservation} from './observationJournal'
import {createControls, waterlinePolarLimit} from './controls'
import {createAquarium} from './aquarium'
import {createRoom} from './room'
import {addSkinReflections, createBedCaustics, createWaterLight} from './waterLight'
import {lightingForHour, lightingPresets} from './lighting'
import {createSnail} from './snail'
import {species, type Species} from './species'
import {createSurfaceDrift, freeSurfaceOffset} from './surfaceDrift'
import {createSpongeMeal, createSurfaceMeal} from './feeding'
import {createSeaSlug} from './seaSlug'
import {setupPopulationEditor} from './population'
import {initialResidents, populationLimit, readPopulation, type Resident} from './populationStore'

// Place a new resident in the widest open stretch of its circular path.
function openPosition(progress:number[]) {
  if (!progress.length) return Math.random()
  progress.sort((a,b)=>a-b)
  let widest=0, middle=0
  for (let i=0;i<progress.length;i++) {
    const gap=(progress[i+1] ?? progress[0]+1)-progress[i]
    if (gap>widest) {
      widest=gap
      middle=(progress[i]+gap/2)%1
    }
  }
  return middle
}

export async function startScene(canvas: HTMLCanvasElement, onFirstFrame?:()=>void): Promise<CaptureObservation> {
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
  const viewport = document.getElementById('viewport')!
  const viewer = viewport.parentElement!
  const room = createRoom()
  const surfaceSwimmers:T.Group[]=[]
  const aquarium=createAquarium(surfaceSwimmers)
  const bedCaustics=createBedCaustics(aquarium.surfaces,waterLight.map!)
  const sandTrails=createSandTrails(aquarium.floor)
  const foot=new T.Vector3()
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
    fog.color.setHex(preset.fog)
    fog.density = preset.density
    room.setLighting(mode)
    aquarium.waterSurface.material.uniforms.tint.value.setHex(preset.water)
    aquarium.waterSurface.material.uniforms.nightGlass.value=mode==='night' ? 1 : 0
    bedCaustics.strength.value=preset.caustics
    roomBackground.setHex(preset.room)
    viewport.classList.toggle('night', mode==='night')
    tapHint.textContent = mode==='night' ? 'タップで照らす・起こす' : 'タップで起こす'
    lightUntil = 0
    inspectionLight.intensity = 0
  }
  applyLighting()
  scene.add(ambient,light,waterLight,waterLight.target,inspectionLight)
  const {tank,particles}=aquarium
  for (const surface of aquarium.surfaces) surface.receiveShadow = true
  for (const rock of [aquarium.centerRock,aquarium.leftRock,aquarium.rightRock]) rock.castShadow = true
  for (const clump of aquarium.seaweed.group.children) clump.castShadow = clump.receiveShadow = true
  const heightAt=createGroundHeight(aquarium.surfaces)
  const snail=createSnail(heightAt)
  tank.add(snail.group)
  const selector=document.querySelector<HTMLSelectElement>('#specimen-select')!
  const selectionCaption=document.getElementById('selection-caption')!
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
  const specimenImage=document.querySelector<HTMLImageElement>('#specimen')!
  const takePortrait = createPortraitRenderer(renderer,[ambient,light,waterLight])
  // Keep the specimen portraits in daylight while the tank follows local time at startup.
  lighting.value = lightingForHour(new Date().getHours())
  applyLighting()
  const residents=await readPopulation().catch(initialResidents)
  const start=Math.random()
  const groundCount=residents.filter(({kind})=>kind!=='dragon').length
  let groundScale=residentCrawlScale(groundCount)
  const surfaceCount=residents.length-groundCount
  const initialRests=createRestSchedule(groundCount)
  let groundIndex=0, surfaceIndex=0, surfaceTime=0
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  function createSpecimen(kind:Species,number:number,position:number,rest?:number) {
    const info=species[kind]
    const model=createSeaSlug(number-1,kind)
    const {slug}=model
    slug.traverse(part => {
      if (!(part instanceof T.Mesh)) return
      part.castShadow = part.receiveShadow = true
      if (part.material instanceof T.MeshStandardMaterial) addSkinReflections(part.material,moonReflection)
    })
    const drift=kind==='dragon' ? createSurfaceDrift(slug,position,surfaceTime) : undefined
    const crawl=drift ? undefined : createCrawl(slug,aquarium,position,rest,info.swims,groundScale)
    const phase=position*2*Math.PI
    crawl?.advance(0)
    model.poseBody(phase,.08)
    if(drift) drift.advance(0,reduced.matches)
    else model.settleOnGround(heightAt)
    const id='#'+String(number).padStart(3,'0')
    return {...model, crawl, drift, phase, photo:'', id, number, info, kind}
  }
  const specimens=residents.map(({kind,number})=>{
    if (kind==='dragon') {
      const slot=Math.floor(surfaceIndex++*populationLimit/surfaceCount)
      return createSpecimen(kind,number,(start+slot/populationLimit)%1)
    }
    const position=(start+groundIndex/groundCount)%1
    return createSpecimen(kind,number,position,initialRests[groundIndex++])
  })
  type Specimen=ReturnType<typeof createSpecimen>
  let sponge:{eater:Specimen, meal:ReturnType<typeof createSpongeMeal>}|undefined
  let jelly:{eater:Specimen, meal:NonNullable<ReturnType<typeof createSurfaceMeal>>}|undefined
  const feedMenu=document.querySelector<HTMLDetailsElement>('#feed-menu')!
  const spongeStatus=document.getElementById('sponge-status')!
  const preyStatus=document.getElementById('prey-status')!
  const spongeHint=document.getElementById('sponge-hint')!
  const rockButtons=Array.from(feedMenu.querySelectorAll<HTMLButtonElement>('[data-rock]'))
  const floatPrey=document.querySelector<HTMLButtonElement>('#float-prey')!
  const feedingRocks=[aquarium.leftRock,aquarium.centerRock,aquarium.rightRock]
  function refreshFood() {
    const hasBlue=specimens.some(specimen=>specimen.kind==='blue')
    for (const button of rockButtons) button.disabled=!hasBlue || (!!sponge && !sponge.meal.waiting)
    spongeHint.textContent=!hasBlue ? 'カイメンを食べるアオウミウシがいません。'
      : sponge?.meal.waiting ? '通り道が空くのを待っています。別の岩に置き直せます。'
      : sponge ? 'アオウミウシの給餌中です。' : 'カイメンを置く岩を、水槽か下のボタンで選んでください。'
    floatPrey.disabled=!!jelly || !specimens.some(specimen=>specimen.drift)
  }
  function surfaceSwimmer() {
    return selected?.drift ? selected : specimens.find(specimen=>specimen.drift)
  }
  type Crawl=ReturnType<typeof createCrawl>
  const leaders=new Map<Crawl,Crawl>()
  const groundResidents:T.Group[]=[]
  const roots:T.Group[]=[]
  function updateRoster() {
    for (const feeding of [sponge,jelly]) {
      if (feeding && !specimens.includes(feeding.eater)) {
        feeding.meal.dispose()
        const status=feeding===sponge ? spongeStatus : preyStatus
        status.textContent=feeding.eater.id+' が水槽から離れたため、給餌を終了しました。'
        if (feeding===sponge) sponge=undefined
        else jelly=undefined
      }
    }
    refreshFood()
    surfaceSwimmers.splice(0,surfaceSwimmers.length,...specimens.filter(specimen=>specimen.drift).map(specimen=>specimen.slug))
    groundResidents.splice(0,groundResidents.length,...specimens.filter(specimen=>specimen.crawl).map(specimen=>specimen.slug))
    roots.splice(0,roots.length,...specimens.map(specimen=>specimen.slug))
    selector.replaceChildren(...specimens.map(({id,info})=>new Option(id+'　'+info.name,id)))
    const crawlers=specimens.flatMap(({crawl})=>crawl ? [crawl] : []).sort((a,b)=>a.progress-b.progress)
    leaders.clear()
    if (crawlers.length>1) crawlers.forEach((crawl,i)=>leaders.set(crawl,crawlers[(i+1)%crawlers.length]))
    return crawlers
  }
  updateRoster()
  scene.add(tank,...roots,room.group)
  scene.background = roomBackground
  let selected:Specimen|undefined
  let following=false
  const movement=new T.Vector3()
  const camera=new T.PerspectiveCamera(35,1,.1,80)
  camera.position.set(3.4,4.1,9.4)
  let autoView=false
  let manualGesture=false
  let interacting=false, gestureDistance=0
  const controls=createControls(camera,canvas,()=>{
    autoView=false
    manualGesture=true
  })
  const defaultPolarLimit=controls.maxPolarAngle
  const waterlineButton=document.querySelector<HTMLButtonElement>('#waterline')!
  let waterlineView=false
  const waterBounds = new T.Box3(new T.Vector3(-4.49,0,-2.74),new T.Vector3(4.49,aquarium.waterSurface.position.y,2.74))
  const correction=new T.Vector3()
  controls.addEventListener('change',()=>{
    waterBounds.clampPoint(controls.target,correction).sub(controls.target)
    controls.target.add(correction)
    camera.position.add(correction)
    keepCameraAboveGround(camera,controls.target,heightAt)
  })
  function updatePixelRatio() {
    const ratio=Math.min(devicePixelRatio,mobile.matches ? 1.5 : 2)
    if (renderer.getPixelRatio()!==ratio) renderer.setPixelRatio(ratio)
    particles.material.uniforms.pixelRatio.value=ratio
  }
  function applyQuality() {
    updatePixelRatio()
    const size = mobile.matches ? 512 : 1024
    if (waterLight.shadow.mapSize.x !== size) {
      waterLight.shadow.mapSize.set(size,size)
      waterLight.shadow.map?.dispose()
      waterLight.shadow.map = null
    }
  }
  applyQuality()
  mobile.addEventListener('change',applyQuality)
  const overview=createOverviewFraming(tank)
  const sightLines=createSightLines([...aquarium.surfaces,...aquarium.seaweed.group.children,snail.group],roots)
  let search:ReturnType<typeof startObservationSearch>|undefined
  let turnTo:T.Vector3|undefined
  let checkViewIn=0, previouslyObscured=false
  const viewZoom=createViewZoom()
  let specimenCorners:T.Vector3[]=[]
  const centerOffset=new T.Vector3()
  const targetCenter=new T.Vector3()
  const foodBounds=new T.Box3(), combinedBounds=new T.Box3()
  function measureSpecimen(selected:Specimen) {
    const {center,corners}=selected.viewBounds()
    if (jelly?.eater===selected) {
      foodBounds.setFromObject(jelly.meal.food)
      combinedBounds.setFromPoints(corners).translate(center).union(foodBounds)
      for (const corner of corners) corner.add(center)
      for (const x of [foodBounds.min.x,foodBounds.max.x]) for (const y of [foodBounds.min.y,foodBounds.max.y]) {
        for (const z of [foodBounds.min.z,foodBounds.max.z]) corners.push(new T.Vector3(x,y,z))
      }
      combinedBounds.getCenter(center)
      for (const corner of corners) corner.sub(center)
    }
    specimenCorners=corners
    centerOffset.copy(center).sub(selected.slug.position)
  }
  function fitDistance(from:T.Vector3) {
    return observationDistance(specimenCorners,from,camera.fov,camera.aspect)
  }
  function specimenDistance(from:T.Vector3) {
    return viewZoom.distance(fitDistance(from),controls.minDistance,controls.maxDistance)
  }
  const viewName=document.getElementById('viewname')!
  const marker=document.getElementById('specimen-marker')!
  const markerBounds=new T.Box2(), screenPoint=new T.Vector2()
  let markerUntil=0
  function indicateSelection(selected:Specimen) {
    marker.textContent=selected.id
    markerUntil=performance.now()+2400
  }
  function updateMarker(time:number) {
    if (!markerUntil || !selected) return
    if (following || time>=markerUntil) {
      marker.hidden=true
      markerUntil=0
      return
    }
    markerBounds.makeEmpty()
    camera.updateMatrixWorld()
    const width=canvas.clientWidth, height=canvas.clientHeight
    for (const point of selected.viewSamples()) {
      point.project(camera)
      if (Math.abs(point.z)<=1) markerBounds.expandByPoint(screenPoint.set((1+point.x)*width/2,(1-point.y)*height/2))
    }
    const {min,max}=markerBounds
    marker.hidden=min.x>width || min.y>height || max.x<0 || max.y<0
    if (marker.hidden) return
    const anchorX=(Math.max(0,min.x)+Math.min(width,max.x))/2
    const labelWidth=marker.offsetWidth, labelHeight=marker.offsetHeight
    const left=T.MathUtils.clamp(anchorX-labelWidth/2,2,width-labelWidth-2)
    const below=min.y-labelHeight-6<2
    const top=below ? max.y+6 : min.y-labelHeight-6
    marker.classList.toggle('below',below)
    marker.style.left=left+'px'
    marker.style.top=T.MathUtils.clamp(top,2,height-labelHeight-2)+'px'
    marker.style.setProperty('--pointer-x',T.MathUtils.clamp(anchorX-left,1,labelWidth-3)+'px')
  }
  function framingDistance() {
    if (following) return fitDistance(camera.position.clone().sub(controls.target).normalize())
    if (waterlineView) return Math.max(3.6,1.6/(Math.tan(T.MathUtils.degToRad(camera.fov/2))*camera.aspect))
    return overview.distance(camera.fov,camera.aspect)
  }
  function stopOrbit() {
    controls.enableDamping=false
    controls.update()
    controls.enableDamping=true
  }
  function setWaterline(active:boolean) {
    waterlineView=active
    aquarium.setWaterlineView(active)
    waterlineButton.setAttribute('aria-pressed',String(active))
    controls.maxPolarAngle=active ? waterlinePolarLimit : defaultPolarLimit
  }
  function reset(atWaterline=false){
    stopOrbit()
    following=false
    search=undefined
    turnTo=undefined
    autoView=false
    viewZoom.reset()
    setWaterline(atWaterline)
    controls.minDistance=2.2
    if (atWaterline) controls.target.copy(surfaceSwimmer()?.slug.position ?? new T.Vector3(0,waterBounds.max.y,0))
    else controls.target.copy(overview.target)
    const distance=framingDistance()
    camera.position.copy(controls.target)
    if (atWaterline) {
      // Frame the swimmer against the bare stretch of back wall between the window and shelf.
      const direction=new T.Vector3(controls.target.x+.95,0,controls.target.z+8).normalize()
      direction.y=-.36
      camera.position.addScaledVector(direction.normalize(),distance)
    } else camera.position.addScaledVector(overview.direction,distance)
    controls.update()
    viewName.textContent=atWaterline ? '水面ビュー' : 'PERSPECTIVE'
  }
  function resize(){
    const {width,height}=canvas.getBoundingClientRect()
    if (!width || !height) return
    search=undefined
    turnTo=undefined
    checkViewIn=0
    if (interacting && Math.abs(controls.getDistance()-gestureDistance)>1e-7) {
      viewZoom.remember(controls.getDistance(),framingDistance())
    }
    renderer.setSize(width,height,false)
    camera.aspect=width/height
    camera.updateProjectionMatrix()
    controls.maxDistance=Math.max(24,overview.distance(camera.fov,camera.aspect))
    const offset = camera.position.clone().sub(controls.target)
    offset.setLength(viewZoom.distance(framingDistance(),controls.minDistance,controls.maxDistance))
    camera.position.copy(controls.target).add(offset)
    controls.update()
    if (interacting) gestureDistance=controls.getDistance()
    if (following && compactLayout.matches && !document.fullscreenElement && !document.documentElement.classList.contains('tank-expanded')) {
      viewer.scrollIntoView({block:'nearest'})
    }
  }
  resize()
  reset()
  new ResizeObserver(()=>{resize()}).observe(canvas.parentElement!)
  document.getElementById('reset')!.onclick=()=>reset()
  waterlineButton.onclick=()=>reset(!waterlineView)
  function startSearch(selected:Specimen,center:T.Vector3,from:T.Vector3,allowHidden:number) {
    const samples=selected.viewSamples()
    return startObservationSearch(center.clone(),specimenDistance,from.clone(),samples,
      sightLines(selected.slug),samples.length-allowHidden)
  }
  let gestureSpecimen:Specimen|undefined
  controls.addEventListener('start',()=>{
    // OrbitControls emits another start when a finger joins or leaves a pinch.
    if (interacting) return
    interacting=true
    manualGesture=false
    gestureDistance=controls.getDistance()
    gestureSpecimen=selected
    search=undefined
    turnTo=undefined
  })
  controls.addEventListener('end',()=>{
    if (!interacting) return
    interacting=false
    // A tap can refocus on a different animal before OrbitControls ends the gesture.
    if (gestureSpecimen!==selected) return
    const distance=controls.getDistance()
    if (Math.abs(distance-gestureDistance)>1e-7 || (following && manualGesture)) {
      viewZoom.remember(distance,framingDistance())
    }
    checkViewIn=0
  })
  function focus(){
    if (!selected) return
    stopOrbit()
    setWaterline(false)
    following=true
    previouslyObscured=false
    viewZoom.reset()
    controls.minDistance=1.1
    measureSpecimen(selected)
    controls.target.copy(selected.slug.position).add(centerOffset)
    tank.updateWorldMatrix(true,true)
    // Look across the head and tail, with enough elevation to separate paired folds and cerata.
    const elevation = selected.drift ? 2.3 : selected.kind==='leaf' ? 1.5 : .85
    const preferred = new T.Vector3(.28,elevation,1).normalize()
      .applyAxisAngle(camera.up,selected.slug.rotation.y)
    search=startSearch(selected,controls.target,preferred,0)
    const complete=search.advance()
    const clear=search.direction
    camera.position.copy(controls.target).addScaledVector(clear,specimenDistance(clear))
    if (complete) search=undefined
    autoView=true
    turnTo=undefined
    checkViewIn=.8
    controls.update()
    viewName.textContent='SPECIMEN '+selected.id
  }
  document.getElementById('focus')!.onclick=()=>{
    focus()
    if (compactLayout.matches) viewer.scrollIntoView({block:'nearest'})
  }
  const wakeStatus=document.getElementById('wake-status')!
  let clearStatus=0
  function showPortrait() {
    if (!selected) return
    moonReflection.value=0
    selected.photo ||= takePortrait(selected.slug,selected.kind)
    if (selected.photo) specimenImage.src=selected.photo
    else specimenImage.removeAttribute('src')
  }
  function renderView(time:number) {
    inspectionLight.intensity=2.4*T.MathUtils.clamp((lightUntil-time)/1000,0,1)
    moonReflection.value=lighting.value==='night' ? 1 : 0
    updateMarker(time)
    room.updateView(camera)
    renderer.render(scene,camera)
    if (onFirstFrame && !renderer.getContext().isContextLost()) {
      document.querySelector('.online')!.textContent='● SYSTEM ONLINE'
      onFirstFrame()
      onFirstFrame=undefined
    }
  }
  function select(specimen:Specimen|undefined){
    selected=specimen
    selector.disabled=!selected
    document.querySelector<HTMLButtonElement>('#focus')!.disabled=!selected
    document.querySelector<HTMLButtonElement>('#wake')!.disabled=!selected
    const plate=document.querySelector<HTMLElement>('.spec .plate')!
    const swatch=document.querySelector<HTMLElement>('.swatch')!
    plate.hidden=swatch.hidden=!selected
    wakeStatus.textContent=''
    if (!selected) {
      if (following) reset()
      selectionCaption.textContent='個体なし'
      marker.hidden=true
      markerUntil=0
      specimenImage.removeAttribute('src')
      document.querySelector('.spec h2')!.textContent='ウミウシはいません'
      document.querySelector('.spec .latin')!.textContent=''
      document.getElementById('body-color')!.textContent='—'
      return
    }
    selector.value=selected.id
    selectionCaption.replaceChildren(selected.id+'　')
    selected.info.name.split('・').forEach((part,i)=>{
      if (i) selectionCaption.append('・',document.createElement('wbr'))
      selectionCaption.append(part)
    })
    showPortrait()
    specimenImage.alt=selected.info.name+'の模型'
    document.querySelector('.spec h2')!.textContent=selected.info.name
    document.querySelector('.spec .latin')!.textContent=selected.info.latin
    document.getElementById('body-color')!.textContent=selected.info.colors
    const [first,second]=selected.info.swatch
    swatch.style.background=
      `linear-gradient(90deg,${first} 55%,${second} 55%)`
    if(following) focus()
    else indicateSelection(selected)
    // Present the live view in the same turn as the offscreen portrait.
    if (!renderer.getContext().isContextLost()) renderView(performance.now())
  }
  select(specimens[0])
  function placeSponge(points:T.Vector3[]) {
    if (sponge && !sponge.meal.waiting) return
    const eaters=specimens.filter(specimen=>specimen.kind==='blue')
    sponge?.meal.dispose()
    sponge=undefined
    for (const point of points) {
      const distance=(s:Specimen)=>Math.hypot(s.slug.position.x-point.x,s.slug.position.z-point.z)
      for (const eater of eaters.sort((a,b)=>distance(a)-distance(b))) {
        const meal=createSpongeMeal(eater.slug,point,heightAt,groundResidents,aquarium.seaweed.canopies)
        if (!sponge || !meal.waiting) {
          sponge?.meal.dispose()
          sponge={eater,meal}
          if (!meal.waiting) break
        } else meal.dispose()
      }
      if (sponge && !sponge.meal.waiting) break
    }
    if (!sponge) return
    const {eater,meal}=sponge
    tank.add(meal.food)
    feedMenu.open=false
    refreshFood()
    select(eater)
    spongeStatus.textContent=eater.id+(meal.waiting ? ' はカイメンへの通り道が空くのを待っています。' : ' アオウミウシがカイメンに向かっています。')
  }
  for (const button of rockButtons) {
    const rock=aquarium[button.dataset.rock as 'leftRock'|'centerRock'|'rightRock']
    button.onclick=()=>{
      // The button selects a whole rock. A tap on the tank always selects the exact point.
      const spots=[rock.position]
      const probe=new T.Raycaster(undefined,new T.Vector3(0,-1,0))
      for (let i=0;i<8;i++) {
        const a=i*Math.PI/4
        const point=rock.localToWorld(new T.Vector3(.55*Math.cos(a),0,.55*Math.sin(a)))
        probe.ray.origin.set(point.x,4,point.z)
        const hit=probe.intersectObjects(aquarium.surfaces)[0]
        if (hit?.object===rock) spots.push(hit.point)
      }
      placeSponge(spots)
    }
  }
  floatPrey.onclick=()=>{
    const eater=surfaceSwimmer()
    if (!eater?.drift || jelly) return
    const meal=createSurfaceMeal(eater.slug,eater.drift.progress,surfaceSwimmers)
    if (!meal) {
      preyStatus.textContent='水面が混み合っています。少し待ってから餌を浮かべてください。'
      return
    }
    jelly={eater,meal}
    tank.add(meal.food)
    feedMenu.open=false
    refreshFood()
    select(eater)
    preyStatus.textContent=eater.id+' アオミノウミウシの先にクラゲを浮かべました。'
  }
  selector.onchange=()=>select(specimens[selector.selectedIndex])
  let pendingRoster:Resident[]|undefined
  let spacing:{saved:Resident[], added:Specimen[], advance:(seconds:number)=>boolean, finish:()=>void}|undefined
  const sameRoster=(a:Resident[],b:Resident[])=>a.length===b.length && a.every(({number,kind},i)=>b[i].number===number && b[i].kind===kind)
  function replaceRoster(next:Specimen[]) {
    for (const specimen of specimens) if (!next.includes(specimen)) specimen.dispose()
    specimens.splice(0,specimens.length,...next)
    updateRoster()
    search=undefined
    turnTo=undefined
    checkViewIn=0
    if (selected && specimens.includes(selected)) selector.value=selected.id
    else select(specimens[0])
  }
  function reconcile(saved:Resident[],returningCrawler?:Crawl) {
    pendingRoster=undefined
    if (spacing && sameRoster(saved,spacing.saved)) return
    const interrupted=!!spacing
    if (spacing) {
      for (const specimen of spacing.added) specimen.dispose()
      spacing=undefined
    }
    if (!interrupted && sameRoster(saved,specimens)) return
    const nextScale=residentCrawlScale(saved.filter(resident=>resident.kind!=='dragon').length)
    const next=specimens.filter(specimen=>saved.some(({number,kind})=>number===specimen.number && kind===specimen.kind))
    const added:Specimen[]=[]
    for (const {kind,number} of saved) {
      if (next.some(specimen=>specimen.number===number)) continue
      const position=kind==='dragon'
        ? freeSurfaceOffset(start,next.flatMap(({drift})=>drift ? [drift.offset] : []),populationLimit,surfaceTime,jelly?.meal.food.position)
        : openPosition(next.flatMap(({crawl})=>crawl ? [crawl.progress] : []))
      const specimen=createSpecimen(kind,number,position)
      added.push(specimen)
      next.push(specimen)
    }
    const ground=next.flatMap(({crawl})=>crawl ? [crawl] : [])
    const addedCrawler=added.find(specimen=>specimen.crawl)?.crawl
    const reflow=ground.length>0 && (!!addedCrawler || nextScale!==groundScale)
    const finish=()=>{
      groundScale=nextScale
      for (const crawl of ground) crawl.slug.scale.setScalar(nextScale)
      for (const specimen of added) scene.add(specimen.slug)
      replaceRoster(next)
    }
    if ((!reflow && !interrupted) || !ground.length) { finish(); return }
    const feeding=sponge && next.includes(sponge.eater) ? sponge : undefined
    const anchor=feeding?.eater.crawl ?? returningCrawler ??
      (selected?.crawl && ground.includes(selected.crawl) ? selected.crawl : addedCrawler ?? ground[0])
    const initialScales=new Map(ground.map(crawl=>[crawl,crawl.slug.scale.x]))
    for (const crawl of ground) crawl.slug.scale.setScalar(nextScale)
    let plan=planCrawlerSpacing(ground,anchor,feeding?.meal.canPlace)
    const isNew=new Set(added.map(specimen=>specimen.crawl))
    const needsSpace=plan?.some(({crawl,delta})=>!isNew.has(crawl) && Math.abs(delta)>1e-9)
    if (feeding && !feeding.meal.onPatrol && (!plan || needsSpace)) {
      for (const [crawl,scale] of initialScales) crawl.slug.scale.setScalar(scale)
      for (const specimen of added) specimen.dispose()
      pendingRoster=saved
      if (!plan) feeding.meal.returnToPatrol()
      spongeStatus.textContent=feeding.eater.id+' が巡回路に戻ってから、新しい構成を水槽に反映します。'
      return
    }
    if (!plan) {
      feeding?.meal.dispose()
      sponge=undefined
      spongeStatus.textContent='カイメンの周りに個体を配置する場所がないため、給餌を終了しました。'
      plan=planCrawlerSpacing(ground,anchor)!
    }
    for (const {crawl,target} of plan) if (isNew.has(crawl)) crawl.setProgress(target)
    for (const specimen of added) if (specimen.crawl) updatePose(specimen,0)
    const retained=plan.filter(({crawl})=>!isNew.has(crawl))
    const duration=Math.max(0,...retained.map(({crawl,delta})=>1.5*Math.abs(delta)*crawl.pathLength/crawlSpeed))
    if (duration<.001) { finish(); return }
    for (const [crawl,scale] of initialScales) crawl.slug.scale.setScalar(scale)
    replaceRoster(next.filter(specimen=>!added.includes(specimen)))
    let elapsed=0
    spacing={saved,added,finish,advance(seconds) {
      elapsed=Math.min(duration,elapsed+seconds)
      for (const specimen of added) if (specimen.drift) updatePose(specimen,seconds)
      const fraction=T.MathUtils.smoothstep(elapsed,0,duration)
      for (const {crawl,from,delta} of retained) {
        crawl.setProgress(T.MathUtils.euclideanModulo(from+delta*fraction,1))
        crawl.slug.scale.setScalar(T.MathUtils.lerp(initialScales.get(crawl)!,nextScale,fraction))
      }
      return elapsed===duration
    }}
  }
  const refreshPopulation=setupPopulationEditor(specimens,()=>selected?.number,reconcile,()=>!!spacing)
  function zoom(factor:number){
    const offset=camera.position.clone().sub(controls.target)
    offset.setLength(T.MathUtils.clamp(offset.length()*factor,controls.minDistance,controls.maxDistance))
    if (Math.abs(offset.length()-controls.getDistance())<1e-7) return
    viewZoom.remember(offset.length(),framingDistance())
    if (following && autoView) {
      search=undefined
      turnTo=undefined
      checkViewIn=0
    }
    camera.position.copy(controls.target).add(offset)
    controls.update()
  }
  document.getElementById('zoomin')!.onclick=()=>zoom(.8)
  document.getElementById('zoomout')!.onclick=()=>zoom(1.25)
  viewport.addEventListener('keydown',event=>{
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key!=='+' && event.key!=='=' && event.key!=='-') return
    event.preventDefault()
    zoom(event.key==='-' ? 1.25 : .8)
  })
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
    if (!selected) return
    const feedingStatus=sponge?.eater===selected ? spongeStatus : jelly?.eater===selected ? preyStatus : undefined
    let started=false
    if (!feedingStatus) {
      const {crawl,drift,slug}=selected
      const meal=sponge?.meal
      started=drift?.wake() ?? crawl?.wake(leaders.get(crawl)?.progress,leaders.size,
        meal ? (from,to)=>meal.canPass(from,to,slug) : undefined) ?? false
      if (started && crawl) timeSinceStart=0
    }
    if (feedingStatus || reduced.matches) {
      wakeStatus.textContent=feedingStatus?.textContent ?? selected.id+(started ? ' が反応しました' : ' は活動中です')
      window.clearTimeout(clearStatus)
      clearStatus=window.setTimeout(()=>{wakeStatus.textContent=''},3000)
    }
  }
  document.getElementById('wake')!.onclick=wakeSelected
  const scenery = [...aquarium.surfaces,aquarium.seaweed.group,snail.group]
  onTankTap(canvas,(x,y)=>{
    const rect=canvas.getBoundingClientRect()
    picker.setFromCamera(new T.Vector2((x-rect.left)/rect.width*2-1,1-(y-rect.top)/rect.height*2),camera)
    const hit=pickVisible(picker,[...roots,...scenery])
    if (feedMenu.open && !rockButtons[0].disabled) {
      if (hit && feedingRocks.some(rock=>rock===hit.object)) placeSponge([hit.point])
      else spongeStatus.textContent='カイメンを置くには、水槽内の大きな岩か岩のボタンを選んでください。'
      return
    }
    if (lighting.value==='night') {
      const point=hit?.point ?? picker.ray.intersectBox(waterBounds,new T.Vector3())
      if (point) {
        // Aim from the viewer's side so a tap on a rock lights its visible face.
        inspectionLight.position.copy(point).addScaledVector(picker.ray.direction,hit ? -.5 : .5)
        lightUntil=performance.now()+5000
      }
    }
    if(hit){
      let root:T.Object3D|null=hit.object
      while(root && root.parent!==scene) root=root.parent
      const index=roots.findIndex(slug=>slug===root)
      if(index>=0 && specimens[index]!==selected) select(specimens[index])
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
  function followView(selected:Specimen,seconds:number) {
    const distance=viewOffset.subVectors(camera.position,controls.target).length()
    viewOffset.normalize()
    checkViewIn-=seconds
    if (!search && !turnTo && checkViewIn<=0) {
      measureSpecimen(selected)
      targetCenter.copy(selected.slug.position).add(centerOffset)
      search=startSearch(selected,targetCenter,viewOffset,1)
    }
    if (search && search.advance()) {
      const clear=search.direction
      const obscured=clear.dot(viewOffset)<.999
      if (obscured && (!reduced.matches || previouslyObscured)) turnTo=clear
      previouslyObscured=obscured
      search=undefined
      checkViewIn=.8
    }
    const blend=-Math.expm1(-(reduced.matches ? 2 : 5)*seconds)
    if (turnTo) {
      orbit.setFromVector3(viewOffset)
      goalOrbit.setFromVector3(turnTo)
      const angle=goalOrbit.theta-orbit.theta
      const yaw=Math.atan2(Math.sin(angle),Math.cos(angle)), pitch=goalOrbit.phi-orbit.phi
      const step=reduced.matches ? Math.min(blend,.28*seconds/Math.max(.001,Math.hypot(yaw,pitch))) : blend
      orbit.theta+=yaw*step
      orbit.phi+=pitch*step
      viewOffset.setFromSpherical(orbit)
      if (viewOffset.dot(turnTo)>.9999) turnTo=undefined
    }
    controls.target.lerp(targetCenter.copy(selected.slug.position).add(centerOffset),blend)
    camera.position.copy(controls.target).addScaledVector(viewOffset,T.MathUtils.lerp(distance,specimenDistance(viewOffset),blend))
  }
  function updatePose(specimen:Specimen,seconds:number) {
    const {x:previousX,z:previousZ}=specimen.slug.position
    let activity=0, swim=0, stroke=0, grasp=0
    const grazing=sponge?.eater===specimen ? sponge.meal : undefined
    const priorGround=grazing?.stage
    const wasWaiting=grazing?.waiting
    if(specimen.drift){
      const meal=jelly?.eater===specimen ? jelly.meal : undefined
      const prior=meal?.stage
      activity=specimen.drift.advance(seconds,reduced.matches,!!meal,prior==='approaching' ? meal?.food.position : undefined)
      if (meal) {
        grasp=meal.advance(seconds,specimen.drift.progress,reduced.matches)
        if (prior!==meal.stage && meal.stage==='eating') preyStatus.textContent=specimen.id+' が突起でクラゲを抱えて食べています。'
        if (meal.stage==='finished') {
          meal.dispose()
          jelly=undefined
          refreshFood()
          preyStatus.textContent=specimen.id+' がクラゲを食べ終えました。'
        }
      }
    }else if(specimen.crawl){
      if (spacing) {
        // The layout sets patrol progress. Let an existing swim or stretch wind down.
        const effort=specimen.crawl.advance(seconds,specimen.crawl.progress,()=>false,leaders.size)
        const distance=Math.hypot(specimen.slug.position.x-previousX,specimen.slug.position.z-previousZ)
        activity=Math.max(effort,seconds>0 ? Math.min(1,distance/(seconds*crawlSpeed)) : 0)
        swim=specimen.crawl.swim
        stroke=specimen.crawl.stroke
      } else if (grazing) {
        const patrolEffort=specimen.crawl.advance(grazing.waiting ? seconds : 0,leaders.get(specimen.crawl)?.progress,allowAutomaticStart,leaders.size)
        activity=grazing.advance(seconds,specimen.slug.position,specimen.slug.rotation.y,patrolEffort)
        if (grazing.stage==='finished' || (grazing.waiting && !wasWaiting)) specimen.crawl.resumeCrawl(activity)
        if (wasWaiting!==grazing.waiting) {
          refreshFood()
          spongeStatus.textContent=specimen.id+(grazing.waiting ? ' は通り道が空くのを待っています。' : ' がカイメンに向かっています。')
        }
      } else {
        const leader=leaders.get(specimen.crawl)
        const meal=sponge?.meal
        activity=specimen.crawl.advance(seconds,leader?.progress,allowAutomaticStart,leaders.size,
          meal ? (from,to)=>meal.canPass(from,to,specimen.slug) : undefined)
        swim=specimen.crawl.swim
        stroke=specimen.crawl.stroke
      }
    }
    if(!reduced.matches) specimen.phase=(specimen.phase+seconds*(.28+.52*activity+1.35*stroke))%(2*Math.PI)
    specimen.poseBody(specimen.phase,reduced.matches ? .08 : .08+.92*Math.max(activity,stroke),specimen.drift?.crossflow,grasp,reduced.matches ? 0 : grazing?.steering)
    if (specimen.crawl) {
      specimen.settleOnGround(heightAt,swim)
      const {x,z}=specimen.slug.position
      if (seconds>0 && swim===0 && (x!==previousX || z!==previousZ)) {
        specimen.footPosition(foot)
        const contact=heightAt.contactAt(foot.x,foot.z)
        // The foot can bridge exposed sand while the mantle is clearing a ledge.
        if (contact.mesh===aquarium.floor && foot.y-contact.height<.025) {
          sandTrails.press(foot.x,foot.z,specimen.footRadius*specimen.slug.scale.x)
        }
      }
    }
    specimen.poseBite()
    if (grazing && !spacing) {
      grazing.graze(seconds,specimen.mouthPosition,specimen.poseBite)
      if (priorGround!==grazing.stage) {
        if (grazing.stage==='eating') spongeStatus.textContent=specimen.id+' がカイメンを食べています。'
        if (grazing.stage==='retrying') spongeStatus.textContent=specimen.id+' はいったん元の道に戻り、カイメンに近づける場所を探します。'
        if (grazing.stage==='returning') spongeStatus.textContent=specimen.id+' が食べ終えて、元の道に戻っています。'
        if (grazing.stage==='finished') {
          grazing.dispose()
          sponge=undefined
          refreshFood()
          spongeStatus.textContent=specimen.id+' がいつもの道に戻りました。'
        }
      }
    }
  }
  let previous=0
  function frame(time:number){
    if(time-previous < (mobile.matches?32:15))return
    updatePixelRatio()
    const seconds=previous===0?0:Math.min((time-previous)/1000,.1)
    previous=time
    timeSinceStart+=seconds
    surfaceTime+=seconds
    if (following && selected) movement.copy(selected.slug.position)
    const returningCrawler=pendingRoster ? sponge?.eater.crawl : undefined
    const admitted=spacing?.advance(seconds)
    for(const specimen of specimens) updatePose(specimen,seconds)
    if (spacing && admitted) {
      const {finish}=spacing
      spacing=undefined
      finish()
      refreshPopulation()
    }
    sandTrails.advance(seconds)
    if(following && selected){
      movement.subVectors(selected.slug.position,movement)
      camera.position.add(movement)
      controls.target.add(movement)
      if (autoView && !interacting) followView(selected,seconds)
    }
    if (pendingRoster && (!sponge || sponge.meal.onPatrol)) {
      reconcile(pendingRoster,returningCrawler)
      refreshPopulation()
    }
    if (!reduced.matches) {
      snail.advance(seconds)
      aquarium.seaweed.advance(seconds)
      bedCaustics.advance(seconds)
      aquarium.waterSurface.material.uniforms.phase.value+=seconds*.54
      particles.position.y=.065*Math.sin(time*.0005)
    }
    controls.update()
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
    marker.hidden=true
    markerUntil=0
    live.textContent='描画を一時停止'
    online.textContent='RENDERER OFFLINE'
  })
  canvas.addEventListener('webglcontextrestored',()=>{
    live.textContent=liveLabel
    online.textContent='● SYSTEM ONLINE'
    showPortrait()
    visibility()
  })
  visibility()
  lighting.addEventListener('change', applyLighting)
  lighting.disabled = false
  return ()=>{
    if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost')
    renderView(performance.now())
    return {
      view:following ? 'specimen' : waterlineView ? 'waterline' : 'overview',
      specimen:selected ? selected.id+' '+selected.info.name : 'なし',lighting:lighting.selectedOptions[0].text,time:Date.now(),
    }
  }
}
