export function isTankExpanded() {
  return document.fullscreenElement?.id==='viewport' || document.documentElement.classList.contains('tank-expanded')
}

export function setupFullscreen(viewport:HTMLElement,canvas:HTMLCanvasElement) {
  const root=document.documentElement
  const placeholder=document.createElement('div')
  const button=viewport.querySelector<HTMLButtonElement>('#fullscreen')!
  const lastControl=viewport.querySelector<HTMLButtonElement>('#zoomin')!
  const rotate=viewport.querySelector<HTMLButtonElement>('#rotate-screen')!
  const feed=document.querySelector<HTMLDetailsElement>('#feed-menu')!
  const hints=document.getElementById('tank-controls')!
  const actions=hints.parentElement!
  placeholder.className='viewport'
  let pending=false

  function setRotation(rotated:boolean) {
    viewport.classList.toggle('rotated',rotated)
    rotate.setAttribute('aria-pressed',String(rotated))
  }

  function syncView() {
    const active=isTankExpanded()
    button.title=active ? '全画面を終了' : '全画面'
    button.querySelector('span')!.textContent=button.title
    button.classList.toggle('expanded',active)
    if (active) {
      canvas.parentElement!.append(hints)
      canvas.focus({preventScroll:true})
    } else {
      setRotation(false)
      actions.append(hints)
    }
  }

  // Expand the original viewport in place when element fullscreen is unavailable.
  function setExpanded(active:boolean) {
    if (active) viewport.before(placeholder)
    else placeholder.remove()
    root.classList.toggle('tank-expanded',active)
    syncView()
    if (!active) button.focus({preventScroll:true})
  }
  document.addEventListener('keydown',event=>{
    if (!root.classList.contains('tank-expanded')) return
    if (event.key==='Escape') {
      event.preventDefault()
      setExpanded(false)
    } else if (event.key==='Tab' && document.activeElement===(event.shiftKey ? canvas : lastControl)) {
      event.preventDefault()
      const next=event.shiftKey ? lastControl : canvas
      next.focus({preventScroll:true})
    }
  })
  document.addEventListener('fullscreenchange',syncView)
  async function enterFullscreen() {
    // Leave placement mode before the feed controls disappear.
    feed.open=false
    if (document.fullscreenEnabled && viewport.requestFullscreen) {
      try {
        await viewport.requestFullscreen()
        return
      } catch { /* Fall back to filling the page. */ }
    }
    setExpanded(true)
  }
  async function toggleFullscreen(turn:boolean) {
    if (pending) return
    pending=true
    try {
      if (!isTankExpanded()) {
        await enterFullscreen()
        setRotation(turn && isTankExpanded())
      } else if (turn) {
        setRotation(!viewport.classList.contains('rotated'))
      } else if (root.classList.contains('tank-expanded')) {
        setExpanded(false)
      } else {
        // The browser may already be processing an exit from Esc.
        await document.exitFullscreen().catch(syncView)
      }
    } finally {
      pending=false
    }
  }
  button.onclick=()=>toggleFullscreen(false)
  rotate.onclick=()=>toggleFullscreen(true)
}
