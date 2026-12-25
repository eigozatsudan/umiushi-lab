import {setupObservationJournal, type CaptureObservation} from './observationJournal'
import {setupFullscreen} from './fullscreen'

function setupObservationControls() {
  const viewer=document.querySelector<HTMLElement>('.viewer')!
  const compactLayout=matchMedia('(max-width: 780px), (orientation: landscape) and (max-width: 1024px) and (max-height: 520px)')
  const observationControls=document.querySelector<HTMLElement>('.observation-controls')!
  const feedingControls=document.querySelector<HTMLElement>('.feeding-controls')!
  const feedback=document.querySelector<HTMLElement>('.feed-feedback')!
  const capture=document.getElementById('capture')!
  function placeObservationControls() {
    if (compactLayout.matches) {
      viewer.append(observationControls)
      observationControls.append(feedingControls,feedback)
    } else {
      capture.before(feedingControls)
      viewer.append(feedback)
      document.querySelector('aside .spec')!.prepend(observationControls)
    }
  }
  placeObservationControls()
  compactLayout.addEventListener('change',placeObservationControls)
  return compactLayout
}

function setupMenus() {
  const feed=document.querySelector<HTMLDetailsElement>('#feed-menu')!
  document.querySelectorAll<HTMLButtonElement>('nav button[aria-controls]').forEach(button=>{
    const dialog=document.getElementById(button.getAttribute('aria-controls')!) as HTMLDialogElement
    button.onclick=()=>{
      dialog.showModal()
      dialog.querySelector('.dialog-body')!.scrollTop=0
    }
    dialog.addEventListener('click',event=>{
      if (event.target===dialog) dialog.close()
    })
  })
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && feed.open && !document.querySelector('dialog[open], :fullscreen, .tank-expanded')) {
      feed.open=false
      feed.querySelector('summary')!.focus()
    }
  })
}

async function openAquarium() {
  const canvas = document.querySelector<HTMLCanvasElement>('#tank')!
  const status = document.getElementById('tank-status')!
  const message = document.getElementById('loading-message')!
  const controls = document.querySelectorAll<HTMLElement>('.viewer [inert]')
  const compactLayout=setupObservationControls()
  setupMenus()
  setupFullscreen(document.getElementById('viewport')!,canvas,document.querySelector<HTMLButtonElement>('#fullscreen')!)
  let capture: CaptureObservation | undefined
  let errorMessage = '水槽を読み込めませんでした。通信環境を確認して、ページを再読み込みしてください。'
  try {
    const {startScene} = await import('./scene')
    message.textContent = '水槽を準備しています…'
    // Let the browser paint the status before generating the models on the main thread.
    await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
    errorMessage = '3D 表示を開始できませんでした。WebGL 2 対応ブラウザで開いてください。'
    capture = await startScene(canvas,compactLayout,()=>{
      status.remove()
      controls.forEach(control=>control.inert=false)
    })
  } catch(error) {
    console.error(error)
    status.classList.add('failed')
    message.textContent = errorMessage
    document.querySelectorAll('.layout button, .layout select').forEach(control=>control.setAttribute('disabled',''))
    document.querySelector('.online')!.textContent='RENDERER OFFLINE'
  }
  setupObservationJournal(canvas,capture)
}

void openAquarium()
