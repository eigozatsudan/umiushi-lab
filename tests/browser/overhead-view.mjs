import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const page=await browser.newPage({
    viewport:{width:320,height:568},deviceScaleFactor:2,hasTouch:true,reducedMotion:'reduce',
  })
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>{
    // Isolate the angle threshold from the adaptive limit. The software GPU
    // can take hundreds of ms to draw a frame even with a stationary camera.
    const request=window.requestAnimationFrame.bind(window)
    let time=0, previous=-1
    window.requestAnimationFrame=callback=>request(stamp=>{
      if (stamp!==previous) {
        previous=stamp
        time+=34
      }
      callback(time)
    })
    window.Worker=class extends Worker {
      constructor(url,options) {
        super(url,options)
        this.addEventListener('message',event=>{
          if (event.data?.[0]?.pixels instanceof Uint8Array) window.painted=event.data.length
        })
      }
    }
  })
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  await page.locator('#tank-status').waitFor({state:'detached',timeout:90000})
  const tank=page.locator('#tank')
  assert.equal(await page.evaluate(()=>window.painted),9,'The worker should prepare the starting roster')
  assert.equal(await tank.evaluate(el=>el.getContext('webgl2').getContextAttributes().antialias),false)
  const resolution=ratio=>page.waitForFunction(ratio=>{
    const canvas=document.querySelector('#tank')
    return canvas.width===Math.floor(canvas.clientWidth*ratio) && canvas.height===Math.floor(canvas.clientHeight*ratio)
  },ratio)
  await resolution(1.5)
  await page.locator('#rotate-screen').tap()
  await page.locator('#fullscreen.expanded').waitFor()
  await resolution(1.5)
  assert(await tank.evaluate(canvas=>canvas.width>canvas.height))

  // Taps and the selection ripple should still line up away from the centre.
  const bounds=await tank.boundingBox()
  const x=Math.round(bounds.x+bounds.width*.38), y=Math.round(bounds.y+bounds.height*.67)
  await page.touchscreen.tap(x,y)
  // The animation can already have ended on a slow software renderer.
  const ripple=await page.locator('.tap-ripple').evaluate(el=>[el.offsetLeft,el.offsetTop])
  assert.deepEqual(ripple,[y-bounds.y,bounds.x+bounds.width-x])

  await page.locator('#orbit summary').tap()
  await page.locator('#orbit [value=up]').evaluate(button=>{
    for (let i=0;i<2;i++) button.click()
  })
  await resolution(1)
  await page.locator('#orbit [value=up]').evaluate(button=>{
    for (let i=0;i<3;i++) button.click()
  })
  await resolution(1)
  assert.deepEqual(await tank.boundingBox(),bounds,'Reducing the buffer must not resize the tank')
  await page.locator('#fullscreen').tap()
  await page.locator('#fullscreen.expanded').waitFor({state:'hidden'})
  await resolution(1)
  await page.locator('#capture').tap()
  await page.waitForFunction(()=>document.querySelector('.enlarge-photo img')?.naturalWidth===480)
  await page.locator('#reset').tap()
  await resolution(1.5)
  await page.waitForFunction(()=>document.querySelector('#specimen').naturalWidth>0)
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
