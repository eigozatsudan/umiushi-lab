import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const page=await browser.newPage({viewport:{width:320,height:568},hasTouch:true,deviceScaleFactor:2})
  await page.route('**/src/main.ts*',route=>route.fulfill({contentType:'text/javascript',body:''}))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  const result=await page.evaluate(async()=>{
    const T=await import('/@id/three')
    const {startScene}=await import('/src/scene.ts')
    const canvas=document.querySelector('#tank')
    localStorage.setItem('umiushi-population-v1',JSON.stringify([{kind:'blue',number:1}]))
    localStorage.setItem('umiushi-quality','eco')
    // Step the actual animation loop with deterministic timestamps. Observe the
    // water clock in the main pass, excluding portraits and reflection passes.
    let time=1000, draws=0, phase, eye
    const pending=[]
    window.requestAnimationFrame=callback=>pending.push(callback)
    T.Scene.prototype.onBeforeRender=function(renderer,scene,camera) {
      if (renderer.domElement!==canvas || renderer.getRenderTarget()) return
      draws++
      eye=camera.position.clone()
      phase=scene.getObjectByProperty('isPoints',true).material.uniforms.phase.value
    }
    const capture=await startScene(canvas,matchMedia('(max-width: 780px)'))
    const step=(ms=50)=>{
      time+=ms
      for (const callback of pending.splice(0)) callback(time)
      return phase
    }
    const click=selector=>document.querySelector(selector).click()
    step()
    const restored=canvas.width===Math.floor(canvas.clientWidth*.85)
    const before=draws
    step(34)
    const limited=draws===before
    const start=step(16)
    const normal=step()-start
    click('[data-speed="0.25"]')
    const slow=step()-start-normal
    click('#pause')
    const frozen=step()
    const pausedDraws=draws
    step()
    step()
    const idle=draws===pausedDraws
    const original=eye
    click('#zoomin')
    step()
    const moved=original.distanceTo(eye)>.1
    click('[data-preset="top"]')
    click('[data-speed="0.5"]')
    step()
    const sameTime=frozen===phase
    const photo=capture()
    const photoWidth=canvas.width
    step()
    const liveWidth=canvas.width
    click('[data-quality="high"]')
    step()
    const sharpWidth=canvas.width
    click('[data-quality="auto"]')
    step()
    const autoWidth=canvas.width
    click('#pause')
    const half=step()-frozen
    return {normal,slow,half,sameTime,idle,moved,restored,limited,photo:photo.view,
      photoWidth,liveWidth,sharpWidth,autoWidth,width:canvas.clientWidth,saved:localStorage.getItem('umiushi-quality')}
  })
  assert(result.restored && result.limited,'Eco mode should survive reload and skip frames')
  assert(result.normal>0 && Math.abs(result.slow/result.normal-.25)<1e-6)
  assert(result.sameTime && result.idle && result.moved,'Pause should stop time and idle draws, while preserving the camera')
  assert(Math.abs(result.half/result.normal-.5)<1e-6,'Resume at the newly selected speed without catching up')
  assert.equal(result.photo,'overview')
  assert.equal(result.photoWidth,Math.floor(result.width*1.5))
  assert.equal(result.liveWidth,Math.floor(result.width*.85))
  assert.equal(result.sharpWidth,result.photoWidth)
  assert.equal(result.autoWidth,result.width)
  assert.equal(result.saved,'auto')
} finally {
  await browser?.close()
  await server.close()
}
