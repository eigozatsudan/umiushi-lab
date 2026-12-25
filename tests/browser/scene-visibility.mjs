import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const url='http://127.0.0.1:'+server.httpServer.address().port
  const context=await browser.newContext({viewport:{width:390,height:680},hasTouch:true})
  const other=await context.newPage()
  await other.route('**/src/main.ts*',route=>route.fulfill({contentType:'text/javascript',body:''}))
  await other.goto(url)
  await other.evaluate(async()=>{
    const open=(name,store,options)=>new Promise(resolve=>{
      const request=indexedDB.open(name,1)
      request.onupgradeneeded=()=>request.result.createObjectStore(store,options)
      request.onsuccess=()=>resolve(request.result)
    })
    const journal=await open('umiushi-observations','cards',{autoIncrement:true})
    const image=await new Promise(resolve=>document.querySelector('canvas').toBlob(resolve))
    const photos=journal.transaction('cards','readwrite')
    for (let i=0;i<8;i++) photos.objectStore('cards').add({specimen:'#001 アオウミウシ',lighting:'昼',image,time:i})
    await new Promise(resolve=>photos.oncomplete=resolve)
    journal.close()
    localStorage.setItem('umiushi-population-v1',JSON.stringify([{kind:'blue',number:1}]))
    const db=await open('umiushi-population','population')
    const tank=db.transaction('population','readwrite')
    tank.objectStore('population').put({residents:[{kind:'dragon',number:6}],lastNumber:6},'tank')
    await new Promise(resolve=>tank.oncomplete=resolve)
    // Queue the next tab's read behind a real, blocked upgrade.
    const upgrade=indexedDB.open('umiushi-population',2)
    upgrade.onupgradeneeded=()=>upgrade.transaction.abort()
    await new Promise(resolve=>upgrade.onblocked=resolve)
    window.release=()=>db.close()
  })
  const page=await context.newPage()
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const {promise,resolve}=Promise.withResolvers()
  await page.route('**/src/scene.ts*',async route=>{
    await promise
    await route.continue()
  })
  await page.addInitScript(()=>{
    window.clears=0
    const clear=WebGL2RenderingContext.prototype.clear
    WebGL2RenderingContext.prototype.clear=function(...args){
      if (this.canvas.id==='tank') window.clears++
      return clear.apply(this,args)
    }
  })
  await page.goto(url)
  await page.locator('.enlarge-photo').first().waitFor()
  assert.equal(await page.locator('.enlarge-photo').count(),8)
  assert(await page.locator('#capture').isDisabled())
  resolve()
  await page.locator('#tank-status').waitFor({state:'detached',timeout:90000})
  const selector=page.locator('#specimen-select')
  assert.equal(await selector.inputValue(),'#001')
  assert.equal(await page.locator('#population-editor button:enabled').count(),0)
  await page.locator('#capture').click()
  await page.waitForFunction(()=>document.querySelector('#observation-cards').textContent.includes('仮表示'))
  await other.evaluate(()=>release())
  await page.waitForFunction(()=>document.querySelector('#specimen-select').value==='#006')
  assert(await page.locator('#population-editor button:enabled').count()>0)

  // Let the browser deliver intersection changes, then count real GL work.
  const stopped=async()=>page.evaluate(async()=>{
    const frame=()=>new Promise(requestAnimationFrame)
    for (let i=0;i<6;i++) await frame()
    const before=window.clears
    for (let i=0;i<10;i++) await frame()
    return window.clears===before
  })
  await page.locator('#journal').evaluate(el=>el.scrollIntoView())
  assert(await page.locator('#tank').evaluate(el=>el.getBoundingClientRect().bottom<0))
  assert(await stopped(),'Rendering continued below the viewport')
  await page.locator('.enlarge-photo').first().click()
  await page.locator('#journal-photo[open]').waitFor()
  await page.evaluate(()=>window.scrollTo(0,0))
  assert(await page.locator('#tank').evaluate(el=>el.getBoundingClientRect().top<innerHeight))
  assert(await stopped(),'Rendering continued behind the photo viewer')
  await page.keyboard.press('Escape')
  await page.locator('#tank').evaluate(el=>el.scrollIntoView())
  await page.waitForFunction(n=>window.clears>n,await page.evaluate(()=>window.clears))
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
