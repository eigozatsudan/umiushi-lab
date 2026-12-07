import './style.css'
import {startScene} from './scene'
try {
  startScene(document.querySelector<HTMLCanvasElement>('#tank')!)
} catch(error) {
  console.error(error)
  document.getElementById('viewport')!.textContent='3D 表示を開始できませんでした。WebGL 2 対応ブラウザで開いてください。'
  document.querySelectorAll('button').forEach(button=>button.disabled=true)
  document.querySelector('.online')!.textContent='RENDERER OFFLINE'
}
