import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const page=await browser.newPage()
  await page.route('**/src/main.ts*',route=>route.fulfill({contentType:'text/javascript',body:''}))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  const result=await page.evaluate(async()=>{
    const T=await import('/@id/three')
    const {createAquarium}=await import('/src/aquarium.ts')
    const {createSpecimenManager}=await import('/src/specimenManager.ts')
    const residents=[{kind:'blue',number:1},{kind:'dancer',number:2}]
    localStorage.setItem('umiushi-population-v1',JSON.stringify(residents))
    const swimmers=[], tank=createAquarium(swimmers)
    const pending=[]
    const portrait=()=>new Promise(resolve=>pending.push(resolve))
    const manager=createSpecimenManager(new T.Scene(),tank,tank.heightAt,swimmers,
      residents,new T.Uniform(0),portrait,matchMedia('(prefers-reduced-motion: reduce)'))
    const photo=document.querySelector('#specimen')
    const snapshot=document.createElement('canvas')
    async function finish(i,width) {
      snapshot.width=width
      pending[i](await new Promise(resolve=>snapshot.toBlob(resolve)))
      await Promise.resolve()
      await photo.decode()
      return photo.naturalWidth
    }
    manager.connect(()=>{},()=>{})
    const next=document.querySelector('#next'), previous=document.querySelector('#previous')
    next.click()
    previous.click()
    next.click()
    const inFlight=pending.length
    // A late readback must not replace the newest photo.
    const current=await finish(1,200)
    const afterLate=await finish(0,100)
    previous.click()
    await photo.decode()
    const first=photo.naturalWidth
    next.click()
    await photo.decode()
    return {current,afterLate,inFlight,first,cached:photo.naturalWidth,requests:pending.length}
  })
  assert.deepEqual(result,{current:200,afterLate:200,inFlight:2,first:100,cached:200,requests:2})
} finally {
  await browser?.close()
  await server.close()
}
