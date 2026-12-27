import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const context=await browser.newContext()
  const page=await context.newPage()
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  // Exercise the real journal and page markup without requiring a GPU.
  await context.route('**/src/main.ts',route=>route.fulfill({contentType:'text/javascript',body:''}))
  const url='http://127.0.0.1:'+server.httpServer.address().port
  const legacy=await context.newPage()
  await legacy.goto(url)
  await legacy.evaluate(async ()=>{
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
    const shared={image,specimen:'#006 アオミノウミウシ',time:-1000,lighting:'夜'}
    cards.add({...shared,view:'overview'})
    cards.add({...shared,view:'overview'})
    cards.add({...shared,view:'waterline'})
    cards.add({...shared,specimen:'#008 コリフェリナ'})
    for (const key of ['1','old','new',new Date(1),[1]]) {
      cards.add({...shared,view:'overview',time:-2000},key)
    }
    cards.add({image})
    await new Promise(resolve=>{tx.oncomplete=resolve})
    window.legacyJournal=db
  })
  await page.goto(url)
  await page.evaluate(async ()=>{
    const {setupObservationJournal}=await import('/src/observationJournal.ts')
    const canvas=document.querySelector('#tank')
    let shot=0
    const connectCamera=setupObservationJournal(canvas)
    connectCamera(()=>({view:'specimen',specimen:'撮影した個体'+(++shot),time:300+shot,lighting:'夜'}))
    const button=document.querySelector('#capture')
    if (button.disabled) throw new Error('History is blocking capture')
    button.click()
    if (button.textContent!=='保存中…') throw new Error('Capture did not start during migration')
  })
  await page.waitForFunction(()=>document.querySelector('#history-status').textContent.includes('他のタブを閉じて'))
  await page.evaluate(async ()=>{
    const {setupPopulationEditor}=await import('/src/population.ts')
    localStorage.setItem('umiushi-population-v1','[]')
    const residents=[]
    setupPopulationEditor(residents,()=>undefined,saved=>residents.splice(0,residents.length,...saved))
    document.querySelector('.population').open=true
  })
  await page.waitForFunction(()=>document.querySelector('#population-editor button:enabled'))
  await page.evaluate(()=>{
    const plus=document.querySelector('#population-editor button[aria-label$="増やす"]')
    plus.click()
    plus.click()
  })
  await page.waitForFunction(()=>document.querySelector('#population-notice').textContent.includes('タブを閉じて'))
  assert.equal(await page.locator('#population-editor button:enabled').count(),0)
  assert.equal(await page.locator('#population-count').textContent(),'0')
  const capture=page.locator('#capture')
  await capture.click()
  await page.waitForFunction(()=>!document.querySelector('#capture').disabled)
  await legacy.close()
  await page.waitForFunction(()=>document.querySelector('#population-count').textContent==='1')
  assert.equal(await page.locator('#population-notice').textContent(),'')
  assert(await page.getByRole('button',{name:'アオウミウシを1匹増やす',exact:true}).isEnabled())
  const titles=page.locator('#observation-cards figcaption strong')
  await page.waitForFunction(()=>document.querySelector('#capture').classList.contains('saved') &&
    !document.querySelector('#journal-more').hidden)
  assert([24,25,26].includes(await titles.count()))
  assert.deepEqual((await titles.allTextContents()).slice(0,3),['撮影した個体2','撮影した個体1','0'])
  assert.match(await page.locator('#history-status').textContent(),/1件/)
  for (let i=0;i<2;i++) await page.click('#journal-more')
  await page.waitForSelector('#journal-more',{state:'hidden'})
  const all=await titles.allTextContents()
  assert.equal(all.length,64)
  const imported=page.locator('#observation-cards figure[data-time="-2000"] button')
  assert.equal(await imported.count(),5)
  assert.equal(new Set(await imported.evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-label')))).size,5)
  assert.equal(new Set(all.slice(2,55)).size,53,'Paging across equal timestamps must preserve every card once')
  // Open the next card before the browser delivers the first dialog's close event.
  const reopened=await page.evaluate(async ()=>{
    const dialog=document.querySelector('#journal-photo')
    const [first,second]=document.querySelectorAll('.enlarge-photo')
    const closed=()=>new Promise(resolve=>dialog.addEventListener('close',resolve,{once:true}))
    first.click()
    const firstClose=closed()
    dialog.close()
    second.click()
    await firstClose
    const source=dialog.querySelector('img').getAttribute('src')
    const secondClose=closed()
    dialog.close()
    await secondClose
    return {source,expected:second.querySelector('img').src,closed:dialog.querySelector('img').hasAttribute('src')}
  })
  assert.equal(reopened.source,reopened.expected)
  assert.equal(reopened.closed,false)
  // Same-second photos remain distinguishable in a screen reader's button list.
  const saved=page.locator('#observation-cards figure[data-time="-1000"]')
  const time=await saved.first().locator('time').textContent()
  for (const card of await saved.all()) {
    const title=await card.locator('strong').textContent()
    const selection=await card.locator('figcaption span').first().textContent()
    const description=time+' · 夜、'+selection
    const button=card.getByRole('button')
    const name=await button.getAttribute('aria-label')
    assert(name.startsWith(title+'の写真を拡大、'+description+'、記録'))
    assert.equal(await page.getByRole('button',{name,exact:true}).count(),1)
    await button.click()
    const dialog=page.getByRole('dialog',{name:title,exact:true})
    assert.equal(await dialog.locator('#photo-details').textContent(),description)
    assert.equal(await dialog.getAttribute('aria-describedby'),'photo-details')
    await page.keyboard.press('Escape')
  }
  // A card from the old store uses the saved image and returns focus to its own thumbnail.
  const thumbnail=page.locator('.enlarge-photo').last()
  await thumbnail.focus()
  await page.keyboard.press('Enter')
  const dialog=page.getByRole('dialog')
  await dialog.waitFor()
  assert.equal(await dialog.locator('img').getAttribute('src'),await thumbnail.locator('img').getAttribute('src'))
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  assert(await thumbnail.evaluate(button=>document.activeElement===button))
  await page.setViewportSize({width:280,height:500})
  await thumbnail.click()
  await dialog.getByRole('button',{name:'原寸表示'}).click()
  assert(await dialog.locator('.photo-frame').evaluate(frame=>frame.scrollWidth>frame.clientWidth))
  await dialog.getByRole('button',{name:'閉じる'}).click()
  await dialog.waitFor({state:'hidden'})
  // A phone-sized preview must offer real magnification even for a small capture.
  await page.setViewportSize({width:390,height:844})
  const cardWidth=await thumbnail.locator('img').evaluate(img=>img.clientWidth)
  await thumbnail.click()
  const photo=dialog.locator('img')
  await photo.waitFor()
  const width=()=>photo.evaluate(img=>img.clientWidth)
  assert(await width()>=cardWidth)
  await dialog.locator('#photo-in').click()
  assert(await width()>cardWidth*1.4)
  await dialog.locator('#photo-fit').click()
  assert.equal(await width(),390)
  const file=page.waitForEvent('download')
  await dialog.getByRole('link',{name:'画像を保存'}).click()
  assert.match((await file).suggestedFilename(),/\.png$/)
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})

  // A later successful capture must not hide a previous failure. Retry the original blob once.
  const failNextSave=(target=page)=>target.evaluate(()=>{
    const add=IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add=function(...args) {
      IDBObjectStore.prototype.add=add
      const request=add.apply(this,args)
      this.transaction.abort()
      return request
    }
  })
  await failNextSave()
  await capture.click()
  const failed=page.locator('figure').filter({hasText:'撮影した個体3'})
  const retry=failed.getByRole('button',{name:'再保存',exact:true})
  await retry.waitFor()
  const image=await failed.locator('img').getAttribute('src')
  await capture.click()
  await page.waitForFunction(()=>document.querySelector('#capture').classList.contains('saved'))
  assert.match(await failed.textContent(),/未保存/)
  await failNextSave()
  await retry.click()
  await page.waitForFunction(()=>document.querySelector('.unsaved')?.textContent.includes('再保存できません'))
  await retry.evaluate(button=>{button.click();button.click()})
  await retry.waitFor({state:'detached'})
  assert.equal(await failed.count(),1)
  assert.equal(await failed.locator('img').getAttribute('src'),image)
  assert.doesNotMatch(await failed.textContent(),/未保存/)
  await page.reload()
  await page.evaluate(async()=>{
    const {setupObservationJournal}=await import('/src/observationJournal.ts')
    setupObservationJournal(document.querySelector('#tank'))
  })
  await failed.waitFor()
  assert.equal(await failed.count(),1)
  assert.deepEqual((await titles.allTextContents()).slice(0,2),['撮影した個体4','撮影した個体3'])
  assert.deepEqual(errors,[])

  // Two captures can share a clock tick. Live insertion and a retry must use
  // the same tie-breaker as the descending IndexedDB cursor after reload.
  const fresh=await browser.newPage()
  await fresh.route('**/src/main.ts*',route=>route.fulfill({contentType:'text/javascript',body:''}))
  const openFresh=async()=>{
    await fresh.goto(url)
    await fresh.evaluate(async()=>{
      const {setupObservationJournal}=await import('/src/observationJournal.ts')
      let shot=0
      const connect=setupObservationJournal(document.querySelector('#tank'))
      connect(()=>({view:'specimen',specimen:'同時刻'+(++shot),time:100,lighting:'昼'}))
    })
  }
  await openFresh()
  const shots=fresh.locator('#observation-cards figcaption strong')
  for (let i=1;i<=2;i++) {
    await fresh.locator('#capture').click()
    await shots.nth(i-1).waitFor()
  }
  assert.deepEqual(await shots.allTextContents(),['同時刻2','同時刻1'])
  await failNextSave(fresh)
  await fresh.locator('#capture').click()
  const retryThird=fresh.getByRole('button',{name:'再保存',exact:true})
  await retryThird.waitFor()
  await fresh.locator('#capture').click()
  await shots.nth(3).waitFor()
  await retryThird.click()
  await retryThird.waitFor({state:'detached'})
  const liveOrder=await shots.allTextContents()
  await openFresh()
  await shots.nth(3).waitFor()
  assert.deepEqual(liveOrder,await shots.allTextContents())
  assert.deepEqual(liveOrder,['同時刻3','同時刻4','同時刻2','同時刻1'])
} finally {
  await browser?.close()
  await server.close()
}
