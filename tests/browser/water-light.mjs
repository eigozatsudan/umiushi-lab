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
    // Use identical pigments and lighting to isolate the scattering on the reef.
    const subject=new T.Mesh(panel.geometry,panel.material.clone())
    water.immerse(subject)
    scene.add(subject)
    function compare(z) {
      subject.position.set(0,1,z)
      panel.position.z=z
      subject.visible=false
      const rock=sample(12)
      panel.visible=false
      subject.visible=true
      const animal=sample(12)
      panel.visible=true
      subject.visible=false
      return {rock,animal}
    }
    const front=compare(3),back=compare(-3)
    panel.position.z=0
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
    const touching=shadowAt(0),version=shade.map.version
    shade.update([crawler],snail,()=>1)
    const unchanged=shade.map.version===version
    const lifted=shadowAt(.6)
    shade.update([],snail,()=>1)
    const cleared=sample(12)
    renderer.dispose()
    return {portrait,near,tank,far,touching,lifted,cleared,front,back,unchanged}
  })
  const {portrait,near,tank,far,touching,lifted,cleared}=result
  assert(portrait[0]>near[0] && near[0]>tank[0],JSON.stringify(result))
  assert(near[0]-tank[0]>near[2]-tank[2],'Red should attenuate faster than blue')
  assert.deepEqual(tank,far,'Air outside the tank must not add haze')
  assert.deepEqual(result.front.rock,result.front.animal,'Keep the foreground clear')
  assert(result.back.rock[0]<result.back.animal[0]-10,'Distant rock should recede behind the subject')
  assert(touching<lifted && lifted<tank[0],JSON.stringify(result))
  assert(result.unchanged,'A stationary footprint should not trigger a texture upload')
  assert.deepEqual(tank,cleared,'Removing a specimen must clear its shadow')

  // Isolate the suspended particles against black so the moonlit glass and
  // the blue background cannot be mistaken for luminous plankton.
  const plankton=await page.evaluate(async()=>{
    const T=await import('/@id/three')
    const {createAquarium}=await import('/src/aquarium.ts')
    const aquarium=createAquarium()
    const {particles,setWaterColor,waterSurface}=aquarium
    const scene=new T.Scene()
    scene.add(particles)
    const camera=new T.OrthographicCamera(-6,6,2,-2,.1,30)
    camera.position.set(0,1.7,12)
    const renderer=new T.WebGLRenderer()
    renderer.setSize(384,128)
    const gl=renderer.getContext()
    function capture(mode,phase) {
      setWaterColor(mode)
      waterSurface.material.uniforms.phase.value=phase
      renderer.render(scene,camera)
      const pixels=new Uint8Array(384*128*4)
      gl.readPixels(0,0,384,128,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      // Count the cyan halos, excluding the white centres of the bubbles.
      return pixels.filter((v,i)=>i%4===2 && v>pixels[i-2]+24).length
    }
    const day=capture('day',0),night=capture('night',0),paused=capture('night',0)
    const dusk=capture('dusk',0),restored=capture('night',0)
    const {createLightingController}=await import('/src/lightingController.ts')
    const lighting=createLightingController(scene,renderer,aquarium,document.getElementById('viewport'),matchMedia('all'))
    const {shadow}=scene.children.find(child=>child.isSpotLight && child.castShadow)
    const snail=new T.Group(), food=new T.Group()
    function refresh(time,force=false) {
      lighting.prepareView(camera,time,[],snail,food,force)
      return shadow.needsUpdate
    }
    // The first frame has no map. Even a slow phone should reuse it on the next frame.
    const initial=refresh(0)
    shadow.map=new T.WebGLRenderTarget(1,1)
    const updates=[initial,refresh(67),refresh(134),refresh(201),refresh(268),refresh(269,true)]
    document.querySelector('.lighting-shortcuts [value=night]').click()
    updates.push(refresh(270))
    // Portraits use daylight. Return the tank to moonlight immediately, even
    // when the device loses the context before the readback can complete.
    let portraitMoon
    renderer.render=()=>{
      portraitMoon=lighting.moonReflection.value
      throw new Error('Lost context')
    }
    const model=new T.Group()
    model.add(new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial()))
    const job=lighting.takePortrait(model,'blue')
    const restoredMoon=lighting.moonReflection.value
    await job.catch(error=>{if (error.message!=='Lost context') throw error})
    document.querySelector('.lighting-shortcuts [value=day]').click()
    updates.push(refresh(271))
    shadow.map.dispose()
    renderer.dispose()
    return {day,night,paused,dusk,restored,updates,portraitMoon,restoredMoon}
  })
  assert(plankton.night>plankton.day && plankton.night>plankton.dusk,JSON.stringify(plankton))
  assert.equal(plankton.night,plankton.paused)
  assert.equal(plankton.night,plankton.restored)
  assert.deepEqual([plankton.portraitMoon,plankton.restoredMoon],[0,1])
  assert.deepEqual(plankton.updates.slice(0,6),[true,false,true,false,true,true])
  assert.equal(plankton.updates.at(-1),true,'Switching to daylight must refresh the shadow immediately')
} finally {
  await browser?.close()
  await server.close()
}
