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
  // Drive the scene clock explicitly so the test exercises the entire spacing transition.
  await page.evaluate(async()=>{
    const T=await import('/@id/three')
    const {createAquarium}=await import('/src/aquarium.ts')
    const {pickVisible}=await import('/src/sightLines.ts')
    const {createSpecimenManager}=await import('/src/specimenManager.ts')
    const {defaultResidents}=await import('/src/populationStore.ts')
    const swimmers=[], tank=createAquarium(swimmers)
    const ground=tank.heightAt
    const random=Math.random
    Math.random=()=>.04
    const manager=createSpecimenManager(new T.Scene(),tank,ground,swimmers,defaultResidents(),new T.Uniform(0),
      ()=>'',matchMedia('(prefers-reduced-motion: reduce)'),true)
    Math.random=random
    manager.connect(()=>{},()=>{})
    window.manager=manager
    window.initialLabel=manager.observationLabel
    // The scene registers this group once, before either kind of food exists.
    const targets=[...tank.surfaces,manager.feeding.food]
    window.picksMeal=meal=>{
      tank.tank.updateMatrixWorld(true)
      // Aim off-centre to avoid the open pore in each sponge lobe.
      const point=meal.food.children[0].localToWorld(new T.Vector3(.05,0,0))
      const ray=new T.Raycaster(point.setY(5),new T.Vector3(0,-1,0))
      return pickVisible(ray,targets)?.object.parent===meal.food
    }
    manager.selected.crawl.resumeCrawl(1)
    for (let i=0;i<6;i++) manager.advance(.1)
    manager.selected.phase=2.65
    manager.advance(0)
    window.pose=()=>{
      const {slug,mouthPosition,footPosition}=manager.selected
      return {gait:Math.hypot(...slug.children[0].morphTargetInfluences.slice(0,2)),
        mouth:mouthPosition(new T.Vector3()),foot:footPosition(new T.Vector3())}
    }
    window.before=pose()
    window.rock={object:tank.centerRock,point:tank.centerRock.position}
    document.querySelector('#feed-menu').open=true
  })
  await page.waitForFunction(()=>!document.querySelector('[aria-label="アオウミウシを1匹増やす"]').disabled)
  // A matching roster still confirms the numbers, without replacing any models.
  assert.deepEqual(await page.evaluate(()=>[initialLabel,manager.observationLabel]),['アオウミウシ（仮表示）','#001 アオウミウシ'])
  await page.evaluate(()=>document.querySelector('[aria-label="アオウミウシを1匹増やす"]').click())
  await page.waitForFunction(()=>document.querySelector('#population-notice').textContent.includes('間隔'))
  const motion=await page.evaluate(()=>{
    manager.advance(1/60)
    const after=pose()
    return {start:before.gait,end:after.gait,mouth:before.mouth.distanceTo(after.mouth),foot:before.foot.distanceTo(after.foot)}
  })
  assert(motion.start>.99 && motion.end>.95)
  assert(motion.mouth<.01 && motion.foot<.01,'The selected animal snapped into its resting pose')
  assert.equal(await page.locator('[data-rock]:disabled').count(),3)
  assert.match(await page.locator('#sponge-hint').textContent(),/間隔/)
  assert.equal(await page.evaluate(()=>{
    document.querySelector('[data-rock=centerRock]').click()
    manager.feeding.handleTap(rock)
    return !!manager.feeding.sponge
  }),false)
  assert.equal(await page.evaluate(()=>{
    document.querySelector('#float-prey').click()
    return picksMeal(manager.feeding.jelly.meal)
  }),true)
  await page.evaluate(()=>{
    for (let i=0;i<600 && manager.roots.length<10;i++) manager.advance(.1)
  })
  assert(await page.evaluate(()=>{
    const stopped=pose()
    manager.advance(1/60)
    return Math.abs(pose().gait-stopped.gait)<.05
  }),'The gait jumped on return to patrol')
  assert.equal(await page.locator('#population-count').textContent(),'10')
  assert.equal(await page.locator('[data-rock]:enabled').count(),3)
  // Another tab saves a different order. Keep the same models and selection.
  const order=await page.evaluate(async()=>{
    window.priorSelection=manager.selected
    window.priorRoots=manager.roots.slice()
    const req=indexedDB.open('umiushi-population')
    await new Promise(resolve=>req.onsuccess=resolve)
    const tx=req.result.transaction('population','readwrite')
    const store=tx.objectStore('population')
    const read=store.get('tank')
    read.onsuccess=()=>{
      read.result.residents.reverse()
      store.put(read.result,'tank')
    }
    await new Promise(resolve=>tx.oncomplete=resolve)
    req.result.close()
    const channel=new BroadcastChannel('umiushi-population')
    channel.postMessage('changed')
    channel.close()
    return read.result.residents.map(({number})=>'#'+String(number).padStart(3,'0'))
  })
  await page.waitForFunction(first=>document.querySelector('#specimen-select option').value===first,order[0])
  assert.deepEqual(await page.locator('#specimen-select option').evaluateAll(options=>options.map(o=>o.value)),order)
  assert.equal(await page.evaluate(()=>manager.selected===priorSelection &&
    manager.roots.every((root,i)=>root===priorRoots.at(-1-i))),true)
  assert.equal(await page.locator('#population-notice').textContent(),'')
  assert.equal(await page.evaluate(()=>{
    document.querySelector('#feed-menu').open=true
    manager.feeding.handleTap(rock)
    const {meal}=manager.feeding.sponge
    const placed=picksMeal(meal)
    manager.feeding.cancelSponge()
    return placed && !picksMeal(meal)
  }),true)

  // Interrupt the reflow with another addition. #011 must keep its texture
  // while the second worker paints only #012.
  await page.evaluate(()=>{
    window.paints=[]
    window.Worker=class extends Worker {
      postMessage(batch) {
        this.addEventListener('message',({data})=>{
          if (data) for (const [i,item] of data.entries()) paints.push([batch[i].number,item.pixels])
        })
        super.postMessage(batch)
      }
    }
  })
  for (const count of [11,12]) {
    await page.evaluate(()=>document.querySelector('[aria-label="アオウミウシを1匹増やす"]').click())
    await page.waitForFunction(n=>document.querySelector('#population-total').textContent.includes(n+' / '),count)
    assert.equal(await page.locator('#population-count').textContent(),'10')
  }
  assert.deepEqual(await page.evaluate(()=>{
    for (let i=0;i<1200 && manager.roots.length<12;i++) manager.advance(.1)
    return paints.map(([number,pixels])=>{
      const resident=manager.specimens.find(specimen=>specimen.number===number)
      return [number,resident.slug.children[0].material.map.image.data===pixels]
    })
  }),[[11,true],[12,true]])
} finally {
  await browser?.close()
  await server.close()
}
