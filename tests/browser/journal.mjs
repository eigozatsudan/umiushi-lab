import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  // Exercise the real journal and page markup without requiring a GPU.
  await page.route('**/src/main.ts',route=>route.fulfill({contentType:'text/javascript',body:''}))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  await page.evaluate(async ()=>{
    const {setupObservationJournal}=await import('/src/observationJournal.ts')
    const canvas=document.querySelector('#tank')
    const image=await new Promise(resolve=>canvas.toBlob(resolve))
    const db=await new Promise(resolve=>{
      const request=indexedDB.open('umiushi-observations',1)
      request.onupgradeneeded=()=>request.result.createObjectStore('cards',{autoIncrement:true})
      request.onsuccess=()=>resolve(request.result)
    })
    const tx=db.transaction('cards','readwrite')
    const cards=tx.objectStore('cards')
    for (let i=0;i<53;i++) {
      cards.add({image,view:'specimen',specimen:String(i),time:i===0 ? 200 : 100,lighting:'昼'})
    }
    cards.add({image})
    await new Promise(resolve=>{tx.oncomplete=resolve})

    // Hold the old database open so the first history query cannot finish.
    setupObservationJournal(canvas,()=>({view:'specimen',specimen:'撮影中の個体',time:300,lighting:'夜'}))
    const button=document.querySelector('#capture')
    if (button.disabled) throw new Error('History is blocking capture')
    button.click()
    if (button.textContent!=='保存中…') throw new Error('Capture did not start during migration')
    db.close()
  })
  const titles=page.locator('#observation-cards figcaption strong')
  await page.waitForFunction(()=>document.querySelector('#capture').classList.contains('saved') &&
    !document.querySelector('#journal-more').hidden)
  assert([24,25].includes(await titles.count()))
  assert.deepEqual((await titles.allTextContents()).slice(0,2),['撮影中の個体','0'])
  assert.match(await page.locator('#history-status').textContent(),/1件/)
  for (let i=0;i<2;i++) await page.click('#journal-more')
  await page.waitForSelector('#journal-more',{state:'hidden'})
  const all=await titles.allTextContents()
  assert.equal(all.length,54)
  assert.equal(new Set(all).size,54,'Paging across equal timestamps must preserve every card once')
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
