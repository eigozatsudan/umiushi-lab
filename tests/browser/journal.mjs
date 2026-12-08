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
    const shared={image,specimen:'#006 アオミノウミウシ',time:-1000,lighting:'夜'}
    cards.add({...shared,view:'overview'})
    cards.add({...shared,view:'overview'})
    cards.add({...shared,view:'waterline'})
    cards.add({...shared,specimen:'#008 コリフェリナ'})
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
  assert.equal(all.length,58)
  assert.equal(new Set(all.slice(0,54)).size,54,'Paging across equal timestamps must preserve every card once')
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
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
