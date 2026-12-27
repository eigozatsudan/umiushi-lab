// A clockwise quarter-turn puts the canvas origin at the top right.
export function tankPoint(clientX:number,clientY:number,rect:DOMRect,rotated:boolean) {
  return rotated
    ? {x:clientY-rect.top,y:rect.right-clientX,width:rect.height,height:rect.width}
    : {x:clientX-rect.left,y:clientY-rect.top,width:rect.width,height:rect.height}
}

export const dragThreshold=6

// OrbitControls owns pointer capture. Observe the gesture without consuming it.
export function onTankTap(canvas:HTMLCanvasElement,tap:(x:number,y:number,pointerType:string,rect:DOMRect)=>void) {
  let candidate: {id:number, x:number, y:number, start:number} | undefined
  canvas.addEventListener('pointerdown', event => {
    candidate = event.isPrimary && event.button === 0 && event.buttons === 1 &&
      !event.shiftKey && !event.ctrlKey && !event.metaKey
      ? {id:event.pointerId, x:event.clientX, y:event.clientY, start:event.timeStamp}
      : undefined
  })
  function moved(event: PointerEvent) {
    return candidate && Math.hypot(event.clientX-candidate.x, event.clientY-candidate.y)>dragThreshold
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
    const rect=canvas.getBoundingClientRect()
    const {clientX:x,clientY:y}=event
    if (x>=rect.left && x<rect.right && y>=rect.top && y<rect.bottom) tap(x,y,event.pointerType,rect)
  })
  canvas.addEventListener('pointercancel', ()=>{candidate=undefined})
  canvas.addEventListener('lostpointercapture', ()=>{candidate=undefined})
}
