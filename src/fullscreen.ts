export function setupFullscreen(viewport:HTMLElement, canvas:HTMLCanvasElement, button:HTMLButtonElement) {
  const root=document.documentElement
  const placeholder=document.createElement('div')
  placeholder.className='viewport'
  let pending=false

  function updateButton() {
    const active=document.fullscreenElement===viewport || root.classList.contains('tank-expanded')
    button.textContent=active ? '全画面を終了' : '全画面'
    if (active) canvas.focus({preventScroll:true})
  }

  // Expand the original viewport in place when element fullscreen is unavailable.
  function setExpanded(active:boolean) {
    if (active) viewport.before(placeholder)
    else placeholder.remove()
    root.classList.toggle('tank-expanded',active)
    updateButton()
    if (!active) button.focus({preventScroll:true})
  }
  document.addEventListener('keydown',event=>{
    if (!root.classList.contains('tank-expanded')) return
    if (event.key==='Escape') {
      event.preventDefault()
      setExpanded(false)
    } else if (event.key==='Tab' && document.activeElement===(event.shiftKey ? canvas : button)) {
      event.preventDefault()
      const next=event.shiftKey ? button : canvas
      next.focus({preventScroll:true})
    }
  })
  document.addEventListener('fullscreenchange',updateButton)
  button.addEventListener('click',async ()=>{
    if (pending) return
    pending=true
    try {
      if (root.classList.contains('tank-expanded')) setExpanded(false)
      else if (document.fullscreenElement===viewport) {
        // The browser may already be processing an exit from Esc.
        await document.exitFullscreen().catch(updateButton)
      } else if (document.fullscreenEnabled && viewport.requestFullscreen) {
        try {
          await viewport.requestFullscreen()
        } catch {
          setExpanded(true)
        }
      } else setExpanded(true)
    } finally {
      pending=false
    }
  })
}
