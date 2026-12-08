import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',port:5188},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const context=await browser.newContext()
  const errors=[]
  context.on('page',page=>page.on('pageerror',error=>errors.push(error.message)))
  // Exercise the real editor and storage in two tabs without running two renderers.
  await context.route('**/src/main.ts',route=>route.fulfill({contentType:'text/javascript',body:`
    import {readPopulation} from '/src/populationStore.ts'
    import {setupPopulationEditor} from '/src/population.ts'
    if (location.search==='?seed') {
      localStorage.setItem('umiushi-population-v1',JSON.stringify([{kind:'blue',number:10}]))
      const db=await new Promise(resolve=>{
        const open=indexedDB.open('umiushi-observations',1)
        open.onupgradeneeded=()=>open.result.createObjectStore('cards',{autoIncrement:true})
        open.onsuccess=()=>resolve(open.result)
      })
      const tx=db.transaction('cards','readwrite')
      tx.objectStore('cards').add({specimen:'#020 アオウミウシ'})
      await new Promise(resolve=>{tx.oncomplete=resolve})
      // Keep a journal writer active while both tabs restore the legacy roster.
      const writer=db.transaction('cards','readwrite')
      let holding=true
      window.releaseJournal=()=>{holding=false}
      function hold() {
        if (holding) writer.objectStore('cards').getKey(1).onsuccess=hold
      }
      hold()
      writer.oncomplete=()=>db.close()
    }
    const residents=await readPopulation()
    setupPopulationEditor(residents,()=>undefined,saved=>residents.splice(0,residents.length,...saved))
    document.querySelector('.population').open=true
  `}))
  const url='http://127.0.0.1:'+server.httpServer.address().port
  const a=await context.newPage(), b=await context.newPage()
  const waitCount=(page,count)=>page.waitForFunction(n=>document.querySelector('#population-count').textContent===String(n),count)
  const click=(page,name)=>page.getByRole('button',{name,exact:true}).click()
  const stored=page=>page.evaluate(async()=>(await import('/src/populationStore.ts')).readPopulation())
  await a.goto(url+'/?seed')
  await waitCount(a,1)
  await b.goto(url)
  await waitCount(b,1)
  await Promise.all([click(a,'アオウミウシを1匹増やす'),click(b,'ミカドウミウシを1匹増やす')])
  await a.evaluate(()=>window.releaseJournal())
  await Promise.all([waitCount(a,3),waitCount(b,3)])
  const added=await stored(a)
  assert.deepEqual(added.map(({number})=>number),[10,21,22])
  assert.deepEqual(added.map(({kind})=>kind).sort(),['blue','blue','dancer'])
  const highest=added.at(-1)
  const name=highest.kind==='blue' ? 'アオウミウシ' : 'ミカドウミウシ'
  await click(a,name+'を1匹減らす')
  await waitCount(b,2)
  await a.goto(url)
  await waitCount(a,2)
  await click(a,name+'を1匹増やす')
  await waitCount(b,3)
  assert.equal((await stored(a)).at(-1).number,23)

  // Abort one real write. The tank and the other tab keep the committed roster.
  await a.evaluate(()=>{
    const put=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(...args) {
      const result=put.apply(this,args)
      this.transaction.abort()
      IDBObjectStore.prototype.put=put
      return result
    }
  })
  await click(a,'アオウミウシを1匹増やす')
  await a.waitForFunction(()=>document.querySelector('#population-notice').textContent.includes('保存できなかった'))
  assert.equal((await stored(a)).length,3)
  assert.equal(await a.locator('#population-count').textContent(),'3')
  await click(a,'アオウミウシを1匹増やす')
  await waitCount(b,4)
  assert.equal(await a.locator('#population-notice').textContent(),'')
  assert.equal((await stored(a)).at(-1).number,24)

  // Competing additions to the last slot must commit exactly one animal.
  for (let n=5;n<=11;n++) {
    await click(a,'アンナウミウシを1匹増やす')
    await waitCount(a,n)
  }
  await waitCount(b,11)
  await Promise.all([a,b].map(page=>page.evaluate(()=>document.querySelector('#population-editor button[aria-label$="増やす"]').click())))
  await Promise.all([waitCount(a,12),waitCount(b,12)])
  await b.reload()
  await waitCount(b,12)
  const full=await stored(b)
  assert.equal(full.length,12)
  assert.equal(new Set(full.map(({number})=>number)).size,12)
  assert.deepEqual(errors,[])
  console.log('Migration, simultaneous edits, ID continuity, failed saves, retries and the population limit verified')
} finally {
  await browser?.close()
  await server.close()
}
