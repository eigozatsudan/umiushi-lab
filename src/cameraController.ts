import {limitX,limitZ} from './tankDimensions.ts'
import * as T from 'three'
import {createOverviewFraming, createViewZoom, keepCameraAboveGround, startObservationSearch, observationDistance} from './observationView'
import {createSpecimenMarker} from './specimenMarker'
import {createSightLines} from './sightLines'
import {createControls, waterlinePolarLimit} from './controls'
import {isTankExpanded} from './fullscreen'
import type {createAquarium} from './aquarium'
import type {createGroundHeight} from './ground'
import type {createSpecimenManager} from './specimenManager'
import type {Specimen} from './specimen'

export function createCameraController(renderer:T.WebGLRenderer,aquarium:ReturnType<typeof createAquarium>,
  heightAt:ReturnType<typeof createGroundHeight>,snail:T.Group,manager:ReturnType<typeof createSpecimenManager>,
  reduced:MediaQueryList,compactLayout:MediaQueryList) {
  const canvas=renderer.domElement
  const tankView=canvas.parentElement!
  const viewer=canvas.closest<HTMLElement>('.viewer')!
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
  },tankView.querySelector<HTMLElement>('#orbit')!)
  const defaultPolarLimit=controls.maxPolarAngle
  const waterlineButton=document.querySelector<HTMLButtonElement>('#waterline')!
  let waterlineView=false
  const waterBounds = new T.Box3(new T.Vector3(-limitX,0,-limitZ),new T.Vector3(limitX,aquarium.waterSurface.position.y,limitZ))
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
  let heldFit=0
  const centerOffset=new T.Vector3()
  const targetCenter=new T.Vector3()
  const foodBounds=new T.Box3(), combinedBounds=new T.Box3()
  function measureSpecimen(selected:Specimen) {
    const {center,corners}=selected.viewBounds()
    const {jelly,sponge}=manager.feeding
    const hadFood=!foodBounds.isEmpty()
    foodBounds.makeEmpty()
    if (jelly?.eater===selected) foodBounds.setFromObject(jelly.meal.food)
    if (sponge?.eater===selected && sponge.meal.stage==='eating') {
      for (const lobe of sponge.meal.food.children) if (lobe.visible) foodBounds.expandByObject(lobe)
    }
    const hasFood=!foodBounds.isEmpty()
    if (hasFood!==hadFood) heldFit=0
    if (hasFood) {
      combinedBounds.setFromPoints(corners).translate(center).union(foodBounds)
      for (const corner of corners) corner.add(center)
      for (const x of [foodBounds.min.x,foodBounds.max.x]) for (const y of [foodBounds.min.y,foodBounds.max.y]) {
        for (const z of [foodBounds.min.z,foodBounds.max.z]) corners.push(new T.Vector3(x,y,z))
      }
      combinedBounds.getCenter(center)
      for (const corner of corners) corner.sub(center)
    }
    // A waving gill can shift the bounds along the viewing axis even at
    // constant orbit radius. Keep small pose changes relative to one anchor.
    center.sub(selected.slug.position)
    if (center.distanceTo(centerOffset)<heldFit*.02) {
      center.sub(centerOffset)
      for (const corner of corners) corner.add(center)
    } else centerOffset.copy(center)
    specimenCorners=corners
  }
  function fitDistance(from:T.Vector3,fraction?:number) {
    return observationDistance(specimenCorners,from,camera.fov,camera.aspect,fraction)
  }
  // Keep the initial 76% framing until the animal reaches 90% of the frame.
  // Restore the margin once and hold it through the return stroke. A sightline
  // search may try many angles, so only commit distances for the actual view.
  function trackingFit(from:T.Vector3) {
    return heldFit && fitDistance(from,.9)<=heldFit ? heldFit : fitDistance(from)
  }
  function zoomed(fitted:number) {
    return viewZoom.distance(fitted,controls.minDistance,controls.maxDistance)
  }
  const viewName=document.getElementById('viewname')!
  const focusButton=document.getElementById('focus')!
  const focusLabel=focusButton.querySelector('span')!
  const {clearMarker,updateMarker,setSelection}=createSpecimenMarker(canvas,camera,()=>manager.selected)
  function framingDistance() {
    if (following && autoView) return heldFit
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
    setSelection(selected,following)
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
    // The screen toggle turns the whole view. Render in its local axes.
    const width=canvas.clientWidth, height=canvas.clientHeight
    if (!width || !height) return
    search=undefined
    turnTo=undefined
    checkViewIn=0
    if (interacting && Math.abs(controls.getDistance()-gestureDistance)>1e-7) {
      viewZoom.remember(controls.getDistance(),framingDistance())
    }
    renderer.setSize(width,height,false)
    const aspectChanged=camera.aspect!==width/height
    camera.aspect=width/height
    camera.updateProjectionMatrix()
    controls.maxDistance=Math.max(24,overview.distance(camera.fov,camera.aspect))
    const offset = camera.position.clone().sub(controls.target)
    if (following && autoView && aspectChanged) heldFit=fitDistance(offset.normalize())
    offset.setLength(zoomed(framingDistance()))
    camera.position.copy(controls.target).add(offset)
    controls.update()
    if (interacting) gestureDistance=controls.getDistance()
    if (following && compactLayout.matches && !isTankExpanded()) {
      viewer.scrollIntoView({block:'nearest'})
    }
  }
  resize()
  reset()
  new ResizeObserver(()=>{resize()}).observe(canvas)
  document.getElementById('reset')!.onclick=()=>reset()
  waterlineButton.onclick=()=>reset(!waterlineView)
  function startSearch(selected:Specimen,center:T.Vector3,from:T.Vector3,allowHidden:number) {
    const samples=selected.viewSamples()
    if (!foodBounds.isEmpty()) samples.push(foodBounds.getCenter(new T.Vector3()))
    return startObservationSearch(center.clone(),direction=>zoomed(trackingFit(direction)),from.clone(),samples,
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
    heldFit=0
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
    heldFit=fitDistance(clear)
    camera.position.copy(controls.target).addScaledVector(clear,zoomed(heldFit))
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
  tankView.addEventListener('keydown',event=>{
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
      heldFit=trackingFit(viewOffset)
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
      heldFit=trackingFit(viewOffset)
      if (viewOffset.dot(turnTo)>.9999) turnTo=undefined
    }
    controls.target.lerp(targetCenter.copy(selected.slug.position).add(centerOffset),blend)
    camera.position.copy(controls.target).addScaledVector(viewOffset,T.MathUtils.lerp(distance,zoomed(heldFit),blend))
  }

  function selectionChanged() {
    updateActions()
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
