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
      tx.objectStore('cards').add({specimen:'#9007199254740991 不正な番号'})
      tx.objectStore('cards').add({specimen:'#9007199254740990 採番の余地がない番号'})
      tx.objectStore('cards').add({specimen:['#099 配列']})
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
  // A temporary read failure must never turn a click on the fallback roster
  // into a deletion from the real tank when IndexedDB becomes available.
  const fallback=await browser.newPage()
  await fallback.route('**/src/main.ts',route=>route.fulfill({contentType:'text/javascript',body:''}))
  await fallback.goto(url)
  const saved=[{kind:'blue',number:88}]
  const locked=await fallback.evaluate(async saved=>{
    const {readPopulation,initialResidents}=await import('/src/populationStore.ts')
    const {setupPopulationEditor}=await import('/src/population.ts')
    await readPopulation()
    const open=indexedDB.open('umiushi-population')
    await new Promise(resolve=>open.onsuccess=resolve)
    const tx=open.result.transaction('population','readwrite')
    tx.objectStore('population').put({lastNumber:88,residents:saved},'tank')
    await new Promise(resolve=>tx.oncomplete=resolve)
    open.result.close()
    indexedDB.open=()=>{throw new DOMException('Temporary read failure','UnknownError')}
    const residents=await readPopulation().catch(()=>initialResidents())
    window.placements=0
    setupPopulationEditor(residents,()=>1,async next=>{
      window.placements++
      if (window.failPlacement) {
        window.failPlacement=false
        throw new Error('Model unavailable')
      }
      residents.splice(0,residents.length,...next)
    })
    document.querySelector('.population').open=true
    return !document.querySelector('#population-editor button:enabled')
  },saved)
  assert(locked)
  await fallback.locator('#population-retry').waitFor()
  await waitCount(fallback,9)
  assert.equal(await fallback.locator('#population-editor button:enabled').count(),0)
  assert(await fallback.locator('#population-recover').isHidden())
  await fallback.evaluate(()=>{
    delete indexedDB.open
    document.querySelector('[aria-label="アオウミウシを1匹減らす"]').click()
  })
  await click(fallback,'保存した構成を再読み込み')
  await waitCount(fallback,1)
  assert.deepEqual(await stored(fallback),saved)
  assert(await fallback.locator('#population-retry').isHidden())
  assert.equal(await fallback.locator('#population-notice').textContent(),'')
  await click(fallback,'アオウミウシを1匹増やす')
  await waitCount(fallback,2)
  assert.deepEqual((await stored(fallback)).map(({number})=>number),[88,89])
  // A failed model load after commit must notify other tabs. Retrying only
  // reloads the saved roster, without replaying the addition or allocating an ID.
  await fallback.evaluate(()=>{
    window.failPlacement=true
    window.peer=new BroadcastChannel('umiushi-population')
    peer.onmessage=()=>{window.notified=true}
  })
  await click(fallback,'アオウミウシを1匹増やす')
  await fallback.locator('#population-retry').waitFor({timeout:5000})
  await fallback.waitForFunction(()=>window.notified)
  assert.match(await fallback.locator('#population-notice').textContent(),/反映できませんでした/)
  assert.equal(await fallback.locator('#population-count').textContent(),'2')
  assert.deepEqual((await stored(fallback)).map(({number})=>number),[88,89,90])
  await click(fallback,'保存した構成を再読み込み')
  await waitCount(fallback,3)
  assert.deepEqual((await stored(fallback)).map(({number})=>number),[88,89,90])
  await click(fallback,'アオウミウシを1匹減らす')
  await waitCount(fallback,2)
  await fallback.evaluate(()=>{
    window.placements=0
    for (let i=0;i<8;i++) window.dispatchEvent(new Event('pageshow'))
  })
  await fallback.waitForFunction(()=>!!document.querySelector('#population-editor button:enabled'))
  assert.equal(await fallback.evaluate(()=>window.placements),2,'Queued notifications should share a fresh read')
  await fallback.close()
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

  // The journal contains both a higher real ID and unusable numbers. Race
  // recovery requests just as two open editors could after a failed read.
  await a.evaluate(async()=>{
    for (const [name,store] of [['umiushi-observations','cards'],['umiushi-population','population']]) {
      const request=indexedDB.open(name)
      await new Promise(resolve=>request.onsuccess=resolve)
      const tx=request.result.transaction(store,'readwrite')
      if (store==='cards') tx.objectStore(store).add({specimen:'#123 アオウミウシ'})
      else tx.objectStore(store).put({residents:[{kind:'unknown',number:71}],lastNumber:Number.MAX_SAFE_INTEGER},'tank')
      await new Promise(resolve=>tx.oncomplete=resolve)
      request.result.close()
    }
  })
  const [first,second]=await Promise.all([a,b].map(page=>page.evaluate(async()=>
    (await import('/src/populationStore.ts')).readPopulation('recover'))))
  assert.deepEqual(first,second)
  assert.deepEqual(first.map(({number})=>number),[124,125,126,127,128,129,130,131,132])
  const after=await a.evaluate(async()=>(await import('/src/populationStore.ts')).readPopulation({kind:'blue',delta:1}))
  assert.equal(after.at(-1).number,133)
  // A malformed legacy counter needs explicit recovery. Preserve the original
  // localStorage copy and use its other IDs even without a journal or tank key.
  const legacy=await browser.newPage()
  await legacy.route('**/src/main.ts',route=>route.fulfill({contentType:'text/javascript',body:''}))
  await legacy.goto(url)
  assert.deepEqual(await legacy.evaluate(async()=>{
    const {readPopulation,InvalidPopulationError}=await import('/src/populationStore.ts')
    const key='umiushi-population-v1'
    const original=JSON.stringify([{kind:'blue',number:67},{kind:'blue',number:Number.MAX_SAFE_INTEGER-1}])
    localStorage.setItem(key,original)
    try {
      await readPopulation({kind:'blue',delta:1})
      throw new Error('Unexpected migration')
    } catch (error) {
      if (!(error instanceof InvalidPopulationError)) throw error
    }
    const recovered=await readPopulation('recover')
    return [localStorage.getItem(key)===original,recovered[0].number,recovered.at(-1).number]
  }),[true,68,76])
  // Corrupt legacy data must not be silently replaced on first edit, even
  // when some of the IDs belong to unrecognised species.
  for (const [raw,firstNumber] of [
    [JSON.stringify([{kind:'dragon',number:10},{kind:'unknown',number:42}]),43],
    ['[{"kind":',10],
  ]) {
    const page=await browser.newPage()
    await page.route('**/src/main.ts',route=>route.fulfill({contentType:'text/javascript',body:''}))
    await page.goto(url)
    const result=await page.evaluate(async raw=>{
      const {readPopulation,InvalidPopulationError}=await import('/src/populationStore.ts')
      const key='umiushi-population-v1'
      localStorage.setItem(key,raw)
      for (const operation of [undefined,{kind:'blue',delta:1}]) {
        try {
          await readPopulation(operation)
          throw new Error('Corrupt roster accepted')
        } catch (error) {
          if (!(error instanceof InvalidPopulationError)) throw error
        }
      }
      const open=indexedDB.open('umiushi-population')
      await new Promise(resolve=>open.onsuccess=resolve)
      const records=async()=>{
        const read=open.result.transaction('population').objectStore('population').getAll()
        await new Promise(resolve=>read.onsuccess=resolve)
        return read.result
      }
      const before=await records()
      const recovered=await readPopulation('recover')
      const saved=await records()
      open.result.close()
      return [before.length,recovered[0].number,saved.includes(raw),localStorage.getItem(key)===raw]
    },raw)
    assert.deepEqual(result,[0,firstNumber,true,true])
    await page.close()
  }
  // A successful edit must survive reloading. Reject the following addition
  // before committing an exhausted counter and keep removals available.
  await a.evaluate(async()=>{
    const open=indexedDB.open('umiushi-population')
    await new Promise(resolve=>open.onsuccess=resolve)
    const tx=open.result.transaction('population','readwrite')
    tx.objectStore('population').put({lastNumber:Number.MAX_SAFE_INTEGER-3,residents:[{kind:'blue',number:145}]},'tank')
    await new Promise(resolve=>tx.oncomplete=resolve)
    open.result.close()
    window.dispatchEvent(new Event('pageshow'))
  })
  await waitCount(a,1)
  await click(a,'アオウミウシを1匹増やす')
  await waitCount(a,2)
  const lastValid=await stored(a)
  assert.equal(lastValid.at(-1).number,Number.MAX_SAFE_INTEGER-2)
  await click(a,'アオウミウシを1匹増やす')
  await a.waitForFunction(()=>document.querySelector('#population-notice').textContent.includes('個体番号が上限'))
  assert.deepEqual(await stored(a),lastValid)
  await click(a,'アオウミウシを1匹減らす')
  await waitCount(a,1)
  assert.deepEqual(await stored(a),lastValid.slice(0,1))
  // The last safe ID leaves no room for another addition. The editor must
  // recover an existing IndexedDB tank even if legacy storage is blocked.
  await a.evaluate(async()=>{
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError')}})
    const open=indexedDB.open('umiushi-population')
    await new Promise(resolve=>open.onsuccess=resolve)
    const tx=open.result.transaction('population','readwrite')
    tx.objectStore('population').put({lastNumber:Number.MAX_SAFE_INTEGER-1,residents:[{kind:'blue',number:145}]},'tank')
    await new Promise(resolve=>tx.oncomplete=resolve)
    open.result.close()
    window.dispatchEvent(new Event('pageshow'))
  })
  await a.locator('#population-recover').click()
  await a.locator('#population-recover').waitFor({state:'hidden'})
  assert.equal((await stored(a))[0].number,146)
  assert(await a.evaluate(async()=>{
    const open=indexedDB.open('umiushi-population')
    await new Promise(resolve=>open.onsuccess=resolve)
    const read=open.result.transaction('population').objectStore('population').getAll(IDBKeyRange.bound(['backup'],['backup',Infinity]))
    await new Promise(resolve=>read.onsuccess=resolve)
    open.result.close()
    return read.result.some(record=>record.lastNumber===Number.MAX_SAFE_INTEGER-1 && record.residents[0].number===145)
  }),'Recovery must preserve the damaged roster')
  await click(a,'アオウミウシを1匹増やす')
  await waitCount(a,10)
  assert.equal((await stored(a)).at(-1).number,155)
  assert.deepEqual(errors,[])
  console.log('Migration, simultaneous edits, ID continuity, failed saves, retries and the population limit verified')
} finally {
  await browser?.close()
  await server.close()
}
