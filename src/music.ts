export function setupMusic() {
  const track=document.querySelector<HTMLAudioElement>('#music')!
  const button=document.querySelector<HTMLButtonElement>('#music-toggle')!
  const state=button.querySelector('span')!
  const status=document.getElementById('music-status')!
  const picker=document.querySelector<HTMLDetailsElement>('#music-picker')!
  const summary=picker.querySelector('summary')!
  const songs=Array.from(picker.querySelectorAll('button'))
  const sequence=document.querySelector<HTMLInputElement>('#music-sequence')!
  let selected=songs[0]
  let attempt=0, messageTimer=0
  try {
    const saved=localStorage.getItem('umiushi-music')
    selected=songs.find(song=>song.value===saved) ?? selected
    sequence.checked=localStorage.getItem('umiushi-music-sequence')==='true'
  } catch { /* Storage is optional. */ }

  function title() { return selected.querySelector('span')!.textContent }
  function update() {
    const on=!track.paused && !track.error
    const loading=on && track.readyState<track.HAVE_FUTURE_DATA
    button.setAttribute('aria-pressed',String(on))
    button.setAttribute('aria-busy',String(loading))
    button.title='「'+title()+'」を'+(on ? '一時停止' : '再生')
    state.textContent=loading ? '…' : on ? 'ON' : 'OFF'
  }
  function updatePicker() {
    track.loop=!sequence.checked
    summary.title='曲を選ぶ（'+title()+'）'
    for (const song of songs) song.setAttribute('aria-pressed',String(song===selected))
    update()
  }
  function message(text:string) {
    status.textContent=text
    window.clearTimeout(messageTimer)
    messageTimer=window.setTimeout(()=>{status.textContent=''},3500)
  }
  function failed() {
    track.pause()
    update()
    message('音楽を再生できません。もう一度お試しください。')
  }
  async function play() {
    const current=++attempt
    status.textContent=''
    const src='/music/'+selected.value+'.mp3'
    if (track.getAttribute('src')!==src || track.error) track.src=src
    try {
      const playing=track.play()
      update()
      await playing
    } catch {
      // Pausing or changing songs can cancel an outstanding play request.
      if (current===attempt) failed()
    }
  }
  function choose(song:HTMLButtonElement,playNow:boolean) {
    selected=song
    updatePicker()
    if (playNow) void play()
    else {
      // Discard the paused track, but keep the new one unloaded until ON.
      if (track.hasAttribute('src')) {
        track.removeAttribute('src')
        track.load()
      }
      message('「'+title()+'」を選択しました')
    }
  }

  // Reflect interruptions and playback changes from the device's media controls.
  for (const event of ['playing','pause','waiting']) track.addEventListener(event,update)
  track.addEventListener('error',failed)
  track.addEventListener('ended',()=>{
    if (sequence.checked && track.ended) choose(songs[(songs.indexOf(selected)+1)%songs.length],true)
  })
  button.onclick=()=>{
    if (track.paused) void play()
    else {
      attempt++
      track.pause()
      update()
    }
  }
  sequence.onchange=()=>{
    track.loop=!sequence.checked
    try { localStorage.setItem('umiushi-music-sequence',String(sequence.checked)) } catch { /* This visit only. */ }
  }
  for (const song of songs) song.onclick=()=>{
    picker.open=false
    summary.focus({preventScroll:true})
    if (song!==selected) choose(song,!track.paused)
    // Remember the user's starting track, not each automatic transition.
    try { localStorage.setItem('umiushi-music',song.value) } catch { /* This visit only. */ }
  }
  function closeOutside(event:Event) {
    if (picker.open && !picker.contains(event.target as Node)) picker.open=false
  }
  document.addEventListener('click',closeOutside)
  document.addEventListener('focusin',closeOutside)
  document.addEventListener('keydown',event=>{
    if (!picker.open || event.key!=='Escape') return
    event.preventDefault()
    event.stopPropagation()
    picker.open=false
    summary.focus({preventScroll:true})
  },true)
  updatePicker()
}
