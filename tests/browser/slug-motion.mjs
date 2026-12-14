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
  for (const reduced of [false,true]) {
    await page.emulateMedia({reducedMotion:reduced ? 'reduce' : 'no-preference'})
    await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
    const result=await page.evaluate(async()=>{
      const T=await import('/@id/three')
      const {createAquarium}=await import('/src/aquarium.ts')
      const {createGroundHeight}=await import('/src/ground.ts')
      const {createSpecimenManager}=await import('/src/specimenManager.ts')
      const residents=[{kind:'blue',number:1},{kind:'blue',number:2}]
      localStorage.setItem('umiushi-population-v1',JSON.stringify(residents))
      const swimmers=[],tank=createAquarium(swimmers)
      const manager=createSpecimenManager(new T.Scene(),tank,createGroundHeight(tank.surfaces),swimmers,
        residents,new T.Uniform(0),()=>'',matchMedia('(prefers-reduced-motion: reduce)'))
      manager.connect(()=>{},()=>{})
      const selector=document.querySelector('#specimen-select')
      selector.selectedIndex=1
      selector.onchange()
      const horn=manager.selected.slug.children[1]
      const gill=manager.selected.slug.children[3]
      const startFlex=gill.children[0].morphTargetInfluences[0]
      const rim=()=>manager.selected.slug.children[0].morphTargetInfluences.slice(4)
      const startRim=rim()
      const start=horn.rotation.z
      document.querySelector('#wake').click()
      for (let i=0;i<7;i++) manager.advance(.05)
      const lengths=manager.roots.map(root=>root.children[1].scale.y)
      const folded=gill.scale.y<.7
      const flexed=gill.children[0].morphTargetInfluences[0]!==startFlex
      const rippled=rim().some((value,i)=>value!==startRim[i])
      const curled=horn.children[0].morphTargetInfluences[2]>.9
      for (let i=0;i<27;i++) manager.advance(.05)
      const lifted=manager.selected.probe>.4
      for (let i=0;i<33;i++) manager.advance(.05)
      // Follow the first animal out of a bend, independently of the random
      // wake response chosen for the selected animal.
      manager.selected.crawl.setProgress(.72)
      selector.selectedIndex=0
      selector.onchange()
      const first=manager.selected
      first.crawl.setProgress(.27)
      first.crawl.resumeCrawl(1)
      manager.advance(.1)
      const leads=Math.abs(first.turn)>Math.abs(first.tailTurn)
      const follows=Math.abs(first.tailTurn)>0
      return {lengths,folded,flexed,rippled,curled,lifted,opened:horn.scale.y===1,still:horn.rotation.z===start,leads,follows}
    })
    assert.deepEqual(result,{lengths:[1,reduced ? 1 : .54],folded:!reduced,flexed:!reduced,
      rippled:!reduced,curled:!reduced,lifted:!reduced,opened:true,still:reduced,leads:!reduced,follows:!reduced})
  }
} finally {
  await browser?.close()
  await server.close()
}
