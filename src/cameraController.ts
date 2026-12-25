import * as T from 'three'
import {createOverviewFraming, createViewZoom, keepCameraAboveGround, startObservationSearch, observationDistance} from './observationView'
import {createSightLines} from './sightLines'
import {createControls, waterlinePolarLimit} from './controls'
import type {createAquarium} from './aquarium'
import type {createGroundHeight} from './ground'
import type {createSpecimenManager, Specimen} from './specimenManager'

export function createCameraController(renderer:T.WebGLRenderer,aquarium:ReturnType<typeof createAquarium>,
  heightAt:ReturnType<typeof createGroundHeight>,snail:T.Group,manager:ReturnType<typeof createSpecimenManager>,
  reduced:MediaQueryList,compactLayout:MediaQueryList) {
  const canvas=renderer.domElement
  const viewport=canvas.parentElement!
  const viewer=viewport.parentElement!
  const {tank}=aquarium
  const {roots,surfaceSwimmer}=manager
  let following=false
  let tracked:Specimen|undefined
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
  const overview=createOverviewFraming(tank)
  const sightLines=createSightLines([...aquarium.surfaces,...aquarium.seaweed.group.children,snail],roots)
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
    const {jelly,sponge}=manager.feeding
    foodBounds.makeEmpty()
    if (jelly?.eater===selected) foodBounds.setFromObject(jelly.meal.food)
    if (sponge?.eater===selected && sponge.meal.stage==='eating') {
      for (const lobe of sponge.meal.food.children) if (lobe.visible) foodBounds.expandByObject(lobe)
    }
    if (!foodBounds.isEmpty()) {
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
  const focusButton=document.getElementById('focus')!
  const focusLabel=focusButton.querySelector('span')!
  const marker=document.getElementById('specimen-marker')!
  const markerToggle=document.querySelector<HTMLButtonElement>('#marker-toggle')!
  const markerBounds=new T.Box2(), screenPoint=new T.Vector2()
  let showMarker=true
  markerToggle.onclick=()=>{
    showMarker=!showMarker
    markerToggle.setAttribute('aria-pressed',String(showMarker))
    updateMarker()
  }
  function updateMarker() {
    const {selected}=manager
    if (!selected || following || !showMarker) return clearMarker()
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
    // Leave room for the live indicator and fullscreen button in the corners.
    const nearTools=left<148 || left+labelWidth>width-64
    const below=min.y-labelHeight-9<(nearTools ? 60 : 2)
    const top=below ? max.y+9 : min.y-labelHeight-9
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
  function updateActions() {
    const {selected,feeding}=manager
    const {sponge,jelly}=feeding
    const dining=selected && (jelly?.eater===selected || (sponge?.eater===selected &&
      !sponge.meal.waiting && (sponge.meal.stage==='approaching' || sponge.meal.stage==='eating')))
    const label=following ? '追跡を終了' : dining ? '食事を追跡' : '拡大して追跡'
    if (focusLabel.textContent!==label) focusLabel.textContent=label
    const disabled=following || !selected
    if (markerToggle.disabled!==disabled) markerToggle.disabled=disabled
  }
  function reset(atWaterline=false){
    stopOrbit()
    following=false
    tracked=undefined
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
    viewName.textContent=atWaterline ? '水面ビュー' : ''
    focusButton.setAttribute('aria-pressed','false')
    updateActions()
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
    if (!foodBounds.isEmpty()) samples.push(foodBounds.getCenter(new T.Vector3()))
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
    gestureSpecimen=manager.selected
    search=undefined
    turnTo=undefined
  })
  controls.addEventListener('end',()=>{
    if (!interacting) return
    interacting=false
    // A tap can refocus on a different animal before OrbitControls ends the gesture.
    if (gestureSpecimen!==manager.selected) return
    const distance=controls.getDistance()
    if (Math.abs(distance-gestureDistance)>1e-7 || (following && manualGesture)) {
      viewZoom.remember(distance,framingDistance())
    }
    checkViewIn=0
  })
  // The jelly is held underneath the head. Look across the open side of
  // the front fans so the body doesn't hide the bell from above.
  function mealDirection(selected:Specimen) {
    return new T.Vector3(.48,.12,1).normalize().applyAxisAngle(camera.up,selected.slug.rotation.y)
  }
  function focus(){
    const {selected}=manager
    if (!selected) return
    stopOrbit()
    setWaterline(false)
    following=true
    tracked=selected
    previouslyObscured=false
    viewZoom.reset()
    controls.minDistance=1.1
    measureSpecimen(selected)
    movement.copy(selected.slug.position)
    controls.target.copy(selected.slug.position).add(centerOffset)
    tank.updateWorldMatrix(true,true)
    // Look across the head and tail, with enough elevation to separate paired folds and cerata.
    const elevation = selected.drift ? 2.3 : selected.kind==='leaf' ? 1.5 : .85
    const preferred = manager.feeding.jelly?.eater===selected ? mealDirection(selected)
      : new T.Vector3(.28,elevation,1).normalize().applyAxisAngle(camera.up,selected.slug.rotation.y)
    search=startSearch(selected,controls.target,preferred,0)
    const complete=search.advance()
    const clear=search.direction
    camera.position.copy(controls.target).addScaledVector(clear,specimenDistance(clear))
    if (complete) search=undefined
    autoView=true
    turnTo=undefined
    checkViewIn=.8
    controls.update()
    viewName.textContent=selected.id+' を追跡中'
    focusButton.setAttribute('aria-pressed','true')
    updateActions()
    clearMarker()
  }
  focusButton.onclick=()=>{
    if (following) reset()
    else focus()
    if (compactLayout.matches) viewer.scrollIntoView({block:'nearest'})
  }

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

  const viewOffset = new T.Vector3()
  const orbit = new T.Spherical(), goalOrbit = new T.Spherical()
  function followView(selected:Specimen,seconds:number) {
    const distance=viewOffset.subVectors(camera.position,controls.target).length()
    viewOffset.normalize()
    checkViewIn-=seconds
    if (!search && !turnTo && checkViewIn<=0) {
      measureSpecimen(selected)
      targetCenter.copy(selected.slug.position).add(centerOffset)
      const direction=!reduced.matches && manager.feeding.jelly?.eater===selected ? mealDirection(selected) : viewOffset
      search=startSearch(selected,targetCenter,direction,1)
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

  function clearMarker() {
    if (!marker.hidden) marker.hidden=true
  }
  function selectionChanged() {
    updateActions()
    marker.textContent=manager.selected?.id ?? ''
    if (!manager.selected) {
      if (following) reset()
      clearMarker()
    } else if (following && (tracked!==manager.selected || autoView)) focus()
  }
  function rosterChanged() {
    search=undefined
    turnTo=undefined
    checkViewIn=0
  }
  function advance(seconds:number) {
    updateActions()
    const {selected}=manager
    if(following && selected){
      movement.subVectors(selected.slug.position,movement)
      camera.position.add(movement)
      controls.target.add(movement)
      if (autoView && !interacting) followView(selected,seconds)
      movement.copy(selected.slug.position)
    }
    controls.update()
  }
  return {camera,waterBounds,advance,selectionChanged,rosterChanged,clearMarker,updateMarker,
    get mode(): 'specimen'|'waterline'|'overview' {
      return following ? 'specimen' : waterlineView ? 'waterline' : 'overview'
    }}
}
