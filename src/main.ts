import {setupObservationJournal, type CaptureObservation} from './observationJournal'
import {setupFullscreen} from './fullscreen'

async function openAquarium() {
  const canvas = document.querySelector<HTMLCanvasElement>('#tank')!
  const status = document.getElementById('tank-status')!
  const message = document.getElementById('loading-message')!
  const controls = document.querySelectorAll<HTMLElement>('.viewer [inert]')
  setupFullscreen(document.getElementById('viewport')!,canvas,document.querySelector<HTMLButtonElement>('#fullscreen')!)
  let capture: CaptureObservation | undefined
  let errorMessage = '水槽を読み込めませんでした。通信環境を確認して、ページを再読み込みしてください。'
  try {
    const {startScene} = await import('./scene')
    message.textContent = '水槽を準備しています…'
    // Let the browser paint the status before generating the models on the main thread.
    await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
    errorMessage = '3D 表示を開始できませんでした。WebGL 2 対応ブラウザで開いてください。'
    capture = await startScene(canvas,()=>{
      status.remove()
      controls.forEach(control=>control.inert=false)
    })
  } catch(error) {
    console.error(error)
    status.classList.add('failed')
    message.textContent = errorMessage
    document.querySelectorAll('.layout button, .environment select, .layout select').forEach(control=>control.setAttribute('disabled',''))
    document.querySelector('.online')!.textContent='RENDERER OFFLINE'
  }
  setupObservationJournal(canvas,capture)
}

void openAquarium()
