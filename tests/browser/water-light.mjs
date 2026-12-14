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
    const {createBedCaustics,createWaterLight}=await import('/src/waterLight.ts')
    const {createContactShade}=await import('/src/contactShade.ts')
    const panel=new T.Mesh(new T.PlaneGeometry(3,3),new T.MeshStandardMaterial({color:0xaaaaaa}))
    panel.position.y=1
    const scene=new T.Scene()
    scene.add(panel,new T.AmbientLight(0xffffff,Math.PI))
    const shade=createContactShade()
    const water=createBedCaustics([panel],createWaterLight(false).map,shade.map)
    water.tint.value.setHex(0x193552)
    water.density.value=.036
    const renderer=new T.WebGLRenderer()
    renderer.setSize(65,65)
    const camera=new T.PerspectiveCamera(35,1,.1,80)
    const gl=renderer.getContext(),pixel=new Uint8Array(4)
    function sample(z) {
      camera.position.set(0,1,z)
      renderer.render(scene,camera)
      gl.readPixels(32,32,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      return [...pixel]
    }
    water.active.value=false
    const portrait=sample(12)
    water.active.value=true
    const near=sample(.4),tank=sample(12),far=sample(39)
    const snail=new T.Group()
    snail.position.x=3
    const slug=new T.Group()
    slug.scale.setScalar(.3)
    const crawler={slug,crawl:true,footPosition:(p,t)=>p.set(t-.5,slug.position.y,0)}
    function shadowAt(gap) {
      slug.position.y=1+gap
      shade.update([crawler],snail,()=>1)
      return sample(12)[0]
    }
    const touching=shadowAt(0),lifted=shadowAt(.6)
    shade.update([],snail,()=>1)
    const cleared=sample(12)
    renderer.dispose()
    return {portrait,near,tank,far,touching,lifted,cleared}
  })
  const {portrait,near,tank,far,touching,lifted,cleared}=result
  assert(portrait[0]>near[0] && near[0]>tank[0],JSON.stringify(result))
  assert(near[0]-tank[0]>near[2]-tank[2],'Red should attenuate faster than blue')
  assert.deepEqual(tank,far,'Air outside the tank must not add haze')
  assert(touching<lifted && lifted<tank[0],JSON.stringify(result))
  assert.deepEqual(tank,cleared,'Removing a specimen must clear its shadow')
} finally {
  await browser?.close()
  await server.close()
}
