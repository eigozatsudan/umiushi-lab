// OrbitControls owns pointer capture. Observe the gesture without consuming it.
export function onTankTap(canvas: HTMLCanvasElement, tap: (x:number, y:number)=>void) {
  let candidate: {id:number, x:number, y:number, start:number} | undefined
  const tolerance = 6
  canvas.addEventListener('pointerdown', event => {
    candidate = event.isPrimary && event.button === 0
      ? {id:event.pointerId, x:event.clientX, y:event.clientY, start:event.timeStamp}
      : undefined
  })
  function moved(event: PointerEvent) {
    return candidate && Math.hypot(event.clientX-candidate.x, event.clientY-candidate.y)>tolerance
  }
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId===candidate?.id && moved(event)) candidate=undefined
  })
  canvas.addEventListener('pointerup', event => {
    if (candidate?.id!==event.pointerId) return
    const valid=!moved(event) && event.timeStamp-candidate.start<=450
    candidate=undefined
    if (valid) tap(event.clientX,event.clientY)
  })
  canvas.addEventListener('pointercancel', ()=>{candidate=undefined})
  canvas.addEventListener('lostpointercapture', ()=>{candidate=undefined})
}
