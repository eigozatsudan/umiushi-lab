import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const page=await browser.newPage({viewport:{width:320,height:568},hasTouch:true})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  // Keep the real audio decoder and input controls, without requiring a GPU.
  await page.route('**/src/scene.ts*',route=>route.fulfill({
    contentType:'text/javascript',body:'export function startScene(canvas,layout,ready) { ready() }',
  }))
  await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}))
  const song='**/music/*.mp3'
  let loads=0
  page.on('request',r=>{if (r.resourceType()==='media') loads++})
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  const button=page.getByRole('button',{name:'音楽',exact:true})
  const audio=page.locator('#music')
  const picker=page.locator('#music-picker summary')
  const choose=async title=>{
    await picker.tap()
    await page.getByText(title,{exact:true}).tap()
    await page.locator('#music-list').waitFor({state:'hidden'})
  }
  const ready=()=>page.locator('#tank-status').waitFor({state:'detached'})
  const playing=()=>page.waitForFunction(()=>{
    const track=document.querySelector('#music')
    return !track.paused && track.currentTime>.05 && document.querySelector('#music-toggle span').textContent==='ON'
  })
  await ready()
  assert.equal(loads,0,'The aquarium should start without downloading music')
  assert.equal(await button.getAttribute('aria-pressed'),'false')
  await button.tap()
  await playing()
  const duration=await audio.evaluate(track=>track.duration)
  assert(Math.abs(duration-96)<.1)
  assert.equal(await button.getAttribute('aria-pressed'),'true')
  await audio.evaluate(track=>{track.currentTime=track.duration-.25})
  await page.waitForFunction(()=>document.querySelector('#music').currentTime<2)
  await playing()
  await page.locator('#fullscreen').tap()
  await button.tap()
  assert(await audio.evaluate(track=>track.paused))
  assert.equal(await button.getAttribute('aria-pressed'),'false')
  await audio.evaluate(track=>{track.currentTime=21})
  await button.press('Enter')
  await playing()
  assert(await audio.evaluate(track=>track.currentTime>=21),'ON should resume the paused track')
  await audio.evaluate(track=>track.pause())
  await page.locator('#music-toggle[aria-pressed=false]').waitFor()

  // Choosing a new song while OFF in fullscreen must not start a download.
  const before=loads
  await choose('珊瑚の木陰')
  assert.equal(loads,before)
  assert(await audio.evaluate(track=>track.paused && !track.hasAttribute('src')))
  await button.tap()
  await playing()
  assert(await audio.evaluate(track=>track.currentSrc.endsWith('/sango-no-kokage.mp3')))
  await choose('月あかりの海')
  await playing()
  assert(await audio.evaluate(track=>track.currentSrc.endsWith('/tsukiakari-no-umi.mp3')))
  await picker.tap()
  await page.getByLabel('3曲を順番に再生').check()
  await page.keyboard.press('Escape')
  assert(await page.locator('#fullscreen.expanded').isVisible(),'Closing the song list must keep fullscreen active')
  for (const next of ['mizu-no-yurikago','sango-no-kokage','tsukiakari-no-umi']) {
    await audio.evaluate(track=>{track.currentTime=track.duration-.2})
    await page.waitForFunction(next=>document.querySelector('#music').currentSrc.endsWith('/'+next+'.mp3'),next)
    await playing()
    assert.equal(await page.locator('#music-list [aria-pressed=true]').getAttribute('value'),next)
  }
  await button.tap()

  // A cancelled start must not resume or show an error when bytes arrive.
  await page.reload()
  await ready()
  assert(await audio.evaluate(track=>track.paused && !track.currentSrc))
  assert.equal(await page.locator('#music-list [aria-pressed=true]').getAttribute('value'),'tsukiakari-no-umi')
  assert(await page.locator('#music-sequence').isChecked())
  await picker.tap()
  await page.locator('#music-sequence').uncheck()
  await page.locator('#tank').tap({position:{x:24,y:100}})
  assert(await page.locator('#music-list').isHidden())
  assert(await audio.evaluate(track=>track.loop))
  const pending=Promise.withResolvers()
  await page.route(song,route=>pending.resolve(route),{times:1})
  await button.tap()
  const request=await pending.promise
  await button.tap()
  await request.continue()
  await page.waitForFunction(()=>document.querySelector('#music').readyState>=1)
  assert(await audio.evaluate(track=>track.paused))
  assert.equal(await page.locator('#music-status').textContent(),'')

  await page.reload()
  await ready()
  await page.route(song,route=>route.abort(),{times:1})
  await button.tap()
  await page.locator('#music-status').waitFor()
  assert.equal(await button.getAttribute('aria-pressed'),'false')
  await button.tap()
  await playing()
  assert.equal(await page.locator('#music-status').textContent(),'')

  // Confirming the current song after an automatic transition should keep
  // playback at its current position and make it the next starting track.
  await picker.tap()
  await page.locator('#music-sequence').check()
  await page.keyboard.press('Escape')
  await audio.evaluate(track=>{track.currentTime=track.duration-.2})
  await page.waitForFunction(()=>document.querySelector('#music').currentSrc.endsWith('/mizu-no-yurikago.mp3'))
  await playing()
  await audio.evaluate(track=>{track.currentTime=12})
  await choose('水のゆりかご')
  assert(await audio.evaluate(track=>!track.paused && track.currentTime>=12))
  await page.reload()
  await ready()
  assert.equal(await page.locator('#music-list [aria-pressed=true]').getAttribute('value'),'mizu-no-yurikago')
  assert(await audio.evaluate(track=>track.paused && !track.currentSrc))
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
