import * as T from 'three'
import type {Specimen} from './specimenManager'

export function createSpecimenMarker(canvas:HTMLCanvasElement,camera:T.Camera,current:()=>Specimen|undefined) {
  const marker=document.getElementById('specimen-marker')!
  const markerToggle=document.querySelector<HTMLButtonElement>('#marker-toggle')!
  const viewportActions=document.querySelector<HTMLElement>('.viewport-actions')!
  const markerBounds=new T.Box2(), screenPoint=new T.Vector2()
  let showMarker=true
  markerToggle.onclick=()=>{
    showMarker=!showMarker
    markerToggle.setAttribute('aria-pressed',String(showMarker))
    updateMarker()
  }
  function updateMarker() {
    const selected=current()
    if (!selected || markerToggle.disabled || !showMarker) return clearMarker()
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
    // Leave room for the live indicator, music and fullscreen controls.
    const nearTools=left<148 || left+labelWidth>viewportActions.offsetLeft-6
    const below=min.y-labelHeight-9<(nearTools ? 60 : 2)
    const top=below ? max.y+9 : min.y-labelHeight-9
    marker.classList.toggle('below',below)
    marker.style.left=left+'px'
    marker.style.top=T.MathUtils.clamp(top,2,height-labelHeight-2)+'px'
    marker.style.setProperty('--pointer-x',T.MathUtils.clamp(anchorX-left,1,labelWidth-3)+'px')
  }
  function clearMarker() {
    if (!marker.hidden) marker.hidden=true
  }
  function setSelection(selected:Specimen|undefined,following:boolean) {
    const disabled=following || !selected
    if (markerToggle.disabled!==disabled) markerToggle.disabled=disabled
    const id=selected?.id ?? ''
    if (marker.textContent!==id) marker.textContent=id
  }
  return {clearMarker,updateMarker,setSelection}
}
