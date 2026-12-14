import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const page=await browser.newPage()
  await page.route('**/src/main.ts',route=>route.fulfill({contentType:'text/javascript',body:''}))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  await page.evaluate(async()=>{
    const T=await import('/@id/three')
    const {createAquarium}=await import('/src/aquarium.ts')
    const {createSpecimenManager}=await import('/src/specimenManager.ts')
    const residents=Array.from({length:10},(_,i)=>({kind:'blue',number:i+1}))
    localStorage.setItem('umiushi-population-v1',JSON.stringify(residents))
    const swimmers=[], tank=createAquarium(swimmers)
    window.manager=createSpecimenManager(new T.Scene(),tank,tank.heightAt,swimmers,
      residents,new T.Uniform(0),()=>'',matchMedia('(prefers-reduced-motion: reduce)'))
    manager.connect(()=>{},()=>{})
    window.rock={object:tank.centerRock,point:tank.centerRock.position}
    const selector=document.querySelector('#specimen-select')
    window.crawls=residents.map((_,i)=>{
      selector.selectedIndex=i
      selector.onchange()
      return manager.selected.crawl
    })
  })
  for (const manual of [false,true]) {
    assert.equal(await page.evaluate(()=>{
      if (manager.feeding.sponge) manager.feeding.cancelSponge()
      crawls.forEach((crawl,i)=>crawl.setProgress(.04+i/10))
      manager.advance(0)
      document.querySelector('#feed-menu').open=true
      manager.feeding.handleTap(rock)
      const {meal}=manager.feeding.sponge
      window.food=meal.food
      return meal.waiting
    }),true)
    assert.equal(await page.locator('#specimen-select').inputValue(),'#001')
    if (manual) await page.locator('#specimen-select').selectOption('#003')
    // Snapshot of the same circuit 104 seconds later. Only #010 can approach.
    const result=await page.evaluate(()=>{
      const positions=[.064006,.15842,.249429,.34,.46829,.558956,.66959,.769142,.875981,.967093]
      crawls.forEach((crawl,i)=>crawl.setProgress(positions[i]))
      manager.advance(0)
      for (let i=0;i<10;i++) manager.advance(.1)
      const {eater,meal}=manager.feeding.sponge
      return [eater.id,meal.onPatrol,meal.food===food,meal.tryEater(crawls[0].slug)]
    })
    assert.deepEqual(result,['#010',false,true,false])
    assert.equal(await page.locator('#specimen-select').inputValue(),manual ? '#003' : '#010')
    assert.match(await page.locator('#sponge-status').textContent(),/#010.*向かっています/)
    assert.equal(await page.locator('[data-rock]:disabled').count(),3)
  }
  assert.equal(await page.evaluate(()=>{
    for (let i=0;i<1000 && manager.feeding.sponge;i++) manager.advance(.1)
    return !manager.feeding.sponge && food.children.every(lobe=>!lobe.visible)
  }),true)
  assert.match(await page.locator('#sponge-status').textContent(),/#010.*戻りました/)
  assert.equal(await page.locator('#specimen-select').inputValue(),'#003')
  // The full tank needs several candidate spots. Only the chosen sponge
  // should sample the rock triangles, even if every route is blocked.
  await page.reload()
  const placed=await page.evaluate(async()=>{
    const T=await import('/@id/three')
    const {createAquarium}=await import('/src/aquarium.ts')
    const {createSpecimenManager}=await import('/src/specimenManager.ts')
    const residents=Array.from({length:12},(_,i)=>({kind:'blue',number:i+1}))
    localStorage.setItem('umiushi-population-v1',JSON.stringify(residents))
    const swimmers=[],tank=createAquarium(swimmers),ground=tank.heightAt
    const random=Math.random
    Math.random=()=>.04
    const manager=createSpecimenManager(new T.Scene(),tank,ground,swimmers,residents,new T.Uniform(0),
      ()=>'',matchMedia('(prefers-reduced-motion: reduce)'))
    Math.random=random
    manager.connect(()=>{},()=>{})
    let samples=0
    const surface=ground.surfaceAt
    ground.surfaceAt=(x,z)=>{samples++;return surface(x,z)}
    document.querySelector('[data-rock=rightRock]').click()
    const {meal}=manager.feeding.sponge
    const vertices=meal.food.children.reduce((sum,lobe)=>sum+lobe.geometry.attributes.position.count,0)
    return {waiting:meal.waiting,samples,vertices}
  })
  assert(placed.waiting)
  assert(placed.samples>0 && placed.samples<=placed.vertices,'Discarded placements generated detailed meshes')

  // Undo a pending addition while the eater is still away from the patrol.
  await page.reload()
  await page.evaluate(async()=>{
    const T=await import('/@id/three')
    const {createAquarium}=await import('/src/aquarium.ts')
    const {createSpecimenManager}=await import('/src/specimenManager.ts')
    const {defaultResidents}=await import('/src/populationStore.ts')
    const residents=defaultResidents()
    localStorage.setItem('umiushi-population-v1',JSON.stringify(residents))
    const swimmers=[],tank=createAquarium(swimmers)
    const random=Math.random
    Math.random=()=>.04
    window.manager=createSpecimenManager(new T.Scene(),tank,tank.heightAt,swimmers,residents,new T.Uniform(0),
      ()=>'',matchMedia('(prefers-reduced-motion: reduce)'))
    Math.random=random
    manager.connect(()=>{},()=>{})
    document.querySelector('[data-rock=centerRock]').click()
    manager.advance(.1)
  })
  const add='[aria-label="アンナウミウシを1匹増やす"]'
  const remove='[aria-label="アンナウミウシを1匹減らす"]'
  await page.waitForFunction(selector=>!document.querySelector(selector).disabled,add)
  assert.equal(await page.evaluate(()=>manager.feeding.sponge.meal.onPatrol),false)
  await page.evaluate(selector=>document.querySelector(selector).click(),add)
  await page.waitForFunction(()=>document.querySelector('#population-notice').textContent.includes('巡回路'))
  await page.evaluate(()=>document.querySelector('#wake').click())
  assert.match(await page.locator('#wake-status').textContent(),/新しい構成/)
  await page.evaluate(selector=>document.querySelector(selector).click(),remove)
  await page.waitForFunction(()=>document.querySelector('#population-notice').textContent==='')
  const resumed=await page.locator('#sponge-status').textContent()
  assert.match(resumed,/#001.*向かっています/)
  assert.equal(await page.locator('#wake-status').textContent(),resumed)
  await page.evaluate(()=>document.querySelector('#wake').click())
  assert.equal(await page.locator('#wake-status').textContent(),resumed)
} finally {
  await browser?.close()
  await server.close()
}
