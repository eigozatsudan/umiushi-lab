export function setupPhotoViewer() {
  const dialog=document.querySelector<HTMLDialogElement>('#journal-photo')!
  const image=dialog.querySelector('img')!
  const frame=dialog.querySelector<HTMLElement>('.photo-frame')!
  const original=dialog.querySelector<HTMLButtonElement>('#photo-scale')!
  const fit=dialog.querySelector<HTMLButtonElement>('#photo-fit')!
  const zoomIn=dialog.querySelector<HTMLButtonElement>('#photo-in')!
  const zoomOut=dialog.querySelector<HTMLButtonElement>('#photo-out')!
  const download=dialog.querySelector<HTMLAnchorElement>('#photo-download')!
  let fitWidth=0, scale=1, nativeScale=1
  // Keep the point under the fingers (or at the centre for buttons) stationary.
  function zoom(value:number,x=frame.clientWidth/2,y=frame.clientHeight/2) {
    if (!fitWidth) return
    const limit=Math.max(4,nativeScale)
    const next=Math.max(1,Math.min(limit,value))
    const ratio=next/scale
    const left=frame.scrollLeft+x-Math.max(0,(frame.clientWidth-image.clientWidth)/2)
    const top=frame.scrollTop+y
    scale=next
    image.style.width=fitWidth*scale+'px'
    frame.scrollLeft=left*ratio-x+Math.max(0,(frame.clientWidth-fitWidth*scale)/2)
    frame.scrollTop=top*ratio-y
    fit.textContent=Math.round(scale*100)+'%'
    original.setAttribute('aria-pressed',String(Math.abs(scale-nativeScale)<.001))
    zoomOut.disabled=scale===1
    zoomIn.disabled=scale===limit
  }
  function resize() {
    if (!dialog.open || !image.naturalWidth) return
    const maxHeight=Math.max(100,window.innerHeight-188)
    const aspect=image.naturalWidth/image.naturalHeight
    fitWidth=Math.min(frame.clientWidth,aspect*maxHeight)
    nativeScale=image.naturalWidth/fitWidth
    original.hidden=nativeScale<=1.001
    frame.style.height=fitWidth/aspect+'px'
    scale=1
    zoom(1)
  }
  zoomIn.onclick=()=>zoom(scale*1.5)
  zoomOut.onclick=()=>zoom(scale/1.5)
  fit.onclick=()=>zoom(1)
  original.onclick=()=>zoom(original.getAttribute('aria-pressed')==='true' ? 1 : nativeScale)
  dialog.addEventListener('keydown',event=>{
    if (event.ctrlKey || event.metaKey || event.altKey || !['+','=','-'].includes(event.key)) return
    event.preventDefault()
    zoom(event.key==='-' ? scale/1.5 : scale*1.5)
  })
  let pinch=0
  const distance=(a:Touch,b:Touch)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)
  frame.addEventListener('touchstart',event=>{
    if (event.touches.length===2) pinch=distance(event.touches[0],event.touches[1])/scale
  })
  frame.addEventListener('touchmove',event=>{
    if (event.touches.length!==2 || !pinch) return
    event.preventDefault()
    const a=event.touches[0], b=event.touches[1], rect=frame.getBoundingClientRect()
    zoom(distance(a,b)/pinch,(a.clientX+b.clientX)/2-rect.left,(a.clientY+b.clientY)/2-rect.top)
  },{passive:false})
  image.addEventListener('load',resize)
  window.addEventListener('resize',resize)
  dialog.addEventListener('close',()=>{
    if (dialog.open) return
    image.removeAttribute('src')
    download.removeAttribute('href')
  })
  return (src:string,title:string,description:string,time:number,type:string)=>{
    fitWidth=0
    image.alt=title+'の写真'
    image.src=src
    download.href=src
    download.download='umiushi-'+time+(type==='image/jpeg' ? '.jpg' : type==='image/png' ? '.png' : '')
    document.getElementById('photo-title')!.textContent=title
    document.getElementById('photo-details')!.textContent=description
    dialog.showModal()
    if (image.complete) resize()
  }
}
