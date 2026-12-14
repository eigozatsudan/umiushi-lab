import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const context=await browser.newContext({viewport:{width:720,height:720},reducedMotion:'reduce'})
  const url='http://127.0.0.1:'+server.httpServer.address().port
  const editor=await context.newPage()
  await editor.route('**/src/main.ts',route=>route.fulfill({contentType:'text/javascript',body:''}))
  await editor.goto(url)
  const invalid={residents:[{kind:'unknown',number:31}],lastNumber:37}
  await editor.evaluate(async invalid=>{
    const {setupPopulationEditor}=await import('/src/population.ts')
    const store=await import('/src/populationStore.ts')
    await store.readPopulation()
    const req=indexedDB.open('umiushi-population')
    await new Promise(resolve=>req.onsuccess=resolve)
    const blue={kind:'blue',number:10}
    for (const value of [
      undefined, null, {}, {residents:[blue,blue],lastNumber:10},
      {residents:[blue],lastNumber:9}, {residents:[blue],lastNumber:10.5},
      {residents:[{kind:'blue',number:-1}],lastNumber:10},
      {residents:Array.from({length:13},(_,i)=>({kind:'blue',number:i+1})),lastNumber:13},
      invalid,
    ]) {
      const tx=req.result.transaction('population','readwrite')
      tx.objectStore('population').put(value,'tank')
      await new Promise(resolve=>tx.oncomplete=resolve)
      try {
        await store.readPopulation({kind:'blue',delta:1})
        throw new Error('Invalid population accepted')
      } catch (error) {
        if (!(error instanceof store.InvalidPopulationError)) throw error
      }
    }
    req.result.close()
    const residents=store.defaultResidents()
    setupPopulationEditor(residents,()=>undefined,saved=>residents.splice(0,residents.length,...saved))
  },invalid)
  const page=await context.newPage()
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  // A temporary population failure must not stop the journal or assign its
  // fallback animals' numbers to permanent cards.
  await page.addInitScript(()=>{
    const open=indexedDB.open.bind(indexedDB)
    indexedDB.open=(name,...args)=>{
      if (name==='umiushi-population') throw new DOMException('Read failed','UnknownError')
      return open(name,...args)
    }
  })
  await page.goto(url)
  await page.locator('#tank-status').waitFor({state:'detached',timeout:90000})
  await page.locator('.population summary').click()
  const retry=page.locator('#population-retry')
  await retry.waitFor()
  await page.locator('#capture').click()
  const cards=page.locator('#observation-cards figcaption')
  await cards.first().waitFor()
  assert.match(await cards.first().textContent(),/アオウミウシ（仮表示）/)
  assert.doesNotMatch(await cards.first().textContent(),/#\d+/)
  await page.evaluate(()=>{delete indexedDB.open})
  await retry.click()
  const recover=page.locator('#population-recover')
  await recover.waitFor()
  assert.equal(await page.locator('#population-count').textContent(),'9')
  assert.equal(await page.locator('#population-editor button:enabled').count(),0)
  const records=()=>editor.evaluate(async()=>{
    const req=indexedDB.open('umiushi-population')
    await new Promise(resolve=>req.onsuccess=resolve)
    const read=req.result.transaction('population').objectStore('population').getAll()
    await new Promise(resolve=>read.onsuccess=resolve)
    req.result.close()
    return read.result
  })
  assert.deepEqual(await records(),[invalid])
  // If the replacement fails, the original and backup writes must roll back together.
  await page.evaluate(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args) {
      IDBObjectStore.prototype.put=put
      const request=put.apply(this,args)
      this.transaction.abort()
      return request
    }
  })
  await recover.click()
  await page.waitForFunction(()=>document.querySelector('#population-notice').textContent.includes('保存できなかった'))
  assert.deepEqual(await records(),[invalid])
  await recover.click()
  await recover.waitFor({state:'hidden'})
  const [tank,backup]=await records()
  assert.deepEqual(backup,invalid)
  assert.equal(tank.lastNumber,46)
  assert.deepEqual(tank.residents.map(r=>r.number),[38,39,40,41,42,43,44,45,46])
  // A second tab's stale recovery request must reuse the committed result.
  assert.deepEqual(await editor.evaluate(async()=>(await import('/src/populationStore.ts')).readPopulation('recover')),tank.residents)
  assert.deepEqual(await records(),[tank,invalid])

  // Remove the animal being tracked from another tab.
  await page.locator('#specimen-select').selectOption('#041')
  await page.locator('#focus').click()
  assert.equal(await page.locator('#viewname').textContent(),'SPECIMEN #041')
  await editor.waitForFunction(()=>!document.querySelector('[aria-label="ミカドウミウシを1匹減らす"]').disabled)
  await editor.evaluate(()=>document.querySelector('[aria-label="ミカドウミウシを1匹減らす"]').click())
  await page.waitForFunction(()=>document.querySelector('#population-count').textContent==='8')
  assert.equal(await page.locator('#specimen-select').inputValue(),'#038')
  assert.equal(await page.locator('#viewname').textContent(),'SPECIMEN #038')
  await page.getByRole('button',{name:'夕暮れ',exact:true}).click()
  await page.locator('#fullscreen').click()
  await page.getByRole('button',{name:'全画面を終了'}).waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('=')
  await page.locator('#fullscreen').click()
  await page.getByRole('button',{name:'全画面',exact:true}).waitFor()

  // Exercise the renderer's actual context loss and restoration handlers.
  await page.evaluate(()=>{
    const gl=document.querySelector('#tank').getContext('webgl2')
    window.loss=gl.getExtension('WEBGL_lose_context')
    loss.loseContext()
  })
  await page.waitForFunction(()=>document.querySelector('.online').textContent==='RENDERER OFFLINE')
  await page.evaluate(()=>loss.restoreContext())
  await page.waitForFunction(()=>document.querySelector('.online').textContent.includes('ONLINE'))
  await page.locator('#capture').click()
  await cards.nth(1).waitFor()
  assert.match(await cards.first().textContent(),/#038.*夕暮れ/)
  assert.match(await cards.last().textContent(),/アオウミウシ（仮表示）/)
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
