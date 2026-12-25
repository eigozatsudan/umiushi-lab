import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>localStorage.setItem('umiushi-population-v1',JSON.stringify([
    {kind:'blue',number:1},{kind:'dragon',number:6},
  ])))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  const ready=()=>page.locator('#tank-status').waitFor({state:'detached',timeout:90000})
  const button=name=>page.getByRole('button',{name,exact:true})
  const fish=button('小魚')
  await ready()
  assert.equal(await fish.getAttribute('aria-pressed'),'true')
  await button('昼').tap()
  await button('次の個体').tap()
  await button('拡大して追跡').tap()
  await page.locator('#fish-toggle:disabled').waitFor()
  await button('追跡を終了').tap()
  await page.locator('#fish-toggle:enabled').waitFor()
  assert.equal(await fish.getAttribute('aria-pressed'),'true')
  await fish.tap()
  assert.equal(await fish.getAttribute('aria-pressed'),'false')
  assert.equal(await page.locator('#specimen-select').inputValue(),'#006')
  assert.equal(await page.locator('#population-count').textContent(),'2')
  await page.reload()
  await ready()
  assert.equal(await fish.getAttribute('aria-pressed'),'false')
  await button('夜').tap()
  await fish.tap()
  assert.equal(await fish.getAttribute('aria-pressed'),'true')
  assert.equal(await button('夜').getAttribute('aria-pressed'),'true')
  assert.equal(await page.locator('#specimen-select option').count(),2)
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
