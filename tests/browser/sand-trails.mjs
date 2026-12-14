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
  const result=await page.evaluate(async ()=>{
    const T=await import('/@id/three')
    const {createAquarium}=await import('/src/aquarium.ts')
    const {createBedCaustics,createWaterLight}=await import('/src/waterLight.ts')
    const {createSandTrails}=await import('/src/sandTrails.ts')
    const {shadeSand}=await import('/src/substrate.ts')
    const {floor,surfaces,centerRock,heightAt:ground}=createAquarium([])
    createBedCaustics(surfaces,createWaterLight(false).map).strength.value=.5
    const trails=createSandTrails(floor)
    shadeSand(floor,ground)
    const scene=new T.Scene()
    scene.add(...surfaces,new T.HemisphereLight(0xffffff,0x888888,2))
    const renderer=new T.WebGLRenderer()
    const width=360,height=220
    renderer.setSize(width,height)
    const camera=new T.OrthographicCamera(-4.5,4.5,2.75,-2.75,.1,20)
    camera.position.y=10
    camera.up.set(0,0,-1)
    camera.lookAt(0,0,0)
    function photo() {
      renderer.render(scene,camera)
      const gl=renderer.getContext(), pixels=new Uint8Array(width*height*4)
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      return pixels
    }
    const {x,z}=centerRock.position
    const original=photo()
    // Press across the entire row, even under the rock, to check material isolation.
    for (let px=-4;px<4;px+=.02) trails.press(px,z,.15)
    trails.advance(.1)
    const fresh=photo()
    trails.advance(64)
    const faded=photo()
    trails.advance(65)
    const cleared=photo()
    const changes={sand:0,rock:0,outside:0,remaining:0,faded:0,contrast:0}
    for (let row=0;row<height;row++) for (let col=0;col<width;col++) {
      const i=(row*width+col)*4
      const delta=Math.abs(original[i]-fresh[i])
      changes.remaining+=Math.abs(original[i]-cleared[i])
      changes.contrast+=delta
      changes.faded+=Math.abs(original[i]-faded[i])
      if (!delta) continue
      const px=(col+.5)/width*9-4.5, pz=2.75-(row+.5)/height*5.5
      if (Math.abs(pz-z)>.2) changes.outside++
      else if (ground.contactAt(px,pz).mesh===floor) changes.sand++
      else if (Math.hypot(px-x,pz-z)<.3) changes.rock++
    }
    renderer.dispose()
    return changes
  })
  assert(result.sand>200,JSON.stringify(result))
  assert.equal(result.rock,0)
  assert.equal(result.outside,0)
  assert(result.faded>0 && result.faded<result.contrast)
  assert.equal(result.remaining,0)
} finally {
  await browser?.close()
  await server.close()
}
