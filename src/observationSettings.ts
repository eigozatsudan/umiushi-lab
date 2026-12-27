import type {ViewQuality} from './observationView'

export function setupObservationSettings(viewport:HTMLElement) {
  const pause=viewport.querySelector<HTMLButtonElement>('#pause')!
  const icon=pause.querySelector('use')!
  const live=viewport.querySelector<HTMLElement>('.hud strong')!
  const speeds=viewport.querySelectorAll<HTMLButtonElement>('[data-speed]')
  const qualities=viewport.querySelectorAll<HTMLButtonElement>('[data-quality]')
  const qualityKey='umiushi-quality'
  let quality:ViewQuality='auto'
  let speed=1, paused=false, offline=false

  try {
    const saved=localStorage.getItem(qualityKey)
    if (saved==='high' || saved==='eco') quality=saved
  } catch { /* Storage is optional. */ }

  function updatePlayback() {
    const action=paused ? '水槽を再開' : '水槽を一時停止'
    pause.title=action
    pause.setAttribute('aria-label',action)
    pause.classList.toggle('paused',paused)
    icon.setAttribute('href',paused ? '/icons.svg#play' : '/icons.svg#pause')
    live.textContent=offline ? '描画を一時停止' : paused ? '停止中' : speed===1 ? 'LIVE' : speed+'×'
    live.classList.toggle('paused',offline || paused)
    speeds.forEach(button=>button.setAttribute('aria-pressed',String(Number(button.dataset.speed)===speed)))
  }
  pause.onclick=()=>{
    paused=!paused
    updatePlayback()
  }
  speeds.forEach(button=>{
    button.onclick=()=>{
      speed=Number(button.dataset.speed)
      updatePlayback()
    }
  })
  updatePlayback()

  function updateQuality() {
    qualities.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.quality===quality)))
  }
  qualities.forEach(button=>{
    button.onclick=()=>{
      const mode=button.dataset.quality
      if (mode!=='auto' && mode!=='high' && mode!=='eco') return
      quality=mode
      updateQuality()
      try { localStorage.setItem(qualityKey,quality) } catch { /* Keep the choice for this visit. */ }
    }
  })
  updateQuality()
  return {
    get quality(){return quality},
    get paused(){return paused},
    get speed(){return speed},
    setOffline(value:boolean) {
      offline=value
      updatePlayback()
    },
  }
}
