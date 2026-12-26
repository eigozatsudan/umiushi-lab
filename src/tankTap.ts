// OrbitControls owns pointer capture. Observe the gesture without consuming it.
export function onTankTap(canvas: HTMLCanvasElement, tap: (x:number, y:number, pointerType:string)=>void) {
  let candidate: {id:number, x:number, y:number, start:number} | undefined
  const tolerance = 6
  canvas.addEventListener('pointerdown', event => {
    candidate = event.isPrimary && event.button === 0 && event.buttons === 1 &&
      !event.shiftKey && !event.ctrlKey && !event.metaKey
      ? {id:event.pointerId, x:event.clientX, y:event.clientY, start:event.timeStamp}
      : undefined
  })
  function moved(event: PointerEvent) {
    return candidate && Math.hypot(event.clientX-candidate.x, event.clientY-candidate.y)>tolerance
  }
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId===candidate?.id && (event.buttons!==1 || moved(event))) candidate=undefined
  })
  canvas.addEventListener('pointerup', event => {
    if (candidate?.id!==event.pointerId) return
    const valid=event.button===0 && !moved(event) && event.timeStamp-candidate.start<=450
    candidate=undefined
    if (!valid) return
    // Pointer capture delivers the release here even if it is outside the tank.
    const {left,right,top,bottom}=canvas.getBoundingClientRect()
    const {clientX:x,clientY:y}=event
    if (x>=left && x<right && y>=top && y<bottom) tap(x,y,event.pointerType)
  })
  canvas.addEventListener('pointercancel', ()=>{candidate=undefined})
  canvas.addEventListener('lostpointercapture', ()=>{candidate=undefined})
}
