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
      const {createSpecimenManager}=await import('/src/specimenManager.ts')
      const {createCameraController}=await import('/src/cameraController.ts')
      const swimmers=[], tank=createAquarium(swimmers)
      const residents=[{kind:'dragon',number:6}]
      localStorage.setItem('umiushi-population-v1',JSON.stringify(residents))
      // Start on the left bend, just as the fans start their return stroke.
      const random=Math.random
      Math.random=()=>.5
      const manager=createSpecimenManager(new T.Scene(),tank,tank.heightAt,swimmers,
        residents,new T.Uniform(0),()=>'',matchMedia('(prefers-reduced-motion: reduce)'))
      Math.random=random
      const canvas=document.querySelector('#tank')
      const view=createCameraController({domElement:canvas,setSize(){}},tank,tank.heightAt,new T.Group(),
        manager,matchMedia('(prefers-reduced-motion: reduce)'),matchMedia('(max-width: 780px)'))
      manager.connect(view.selectionChanged,view.rosterChanged)
      const {slug,drift}=manager.selected
      const body=slug.children[0], fan=slug.children[6], trailing=slug.children[10]
      const point=new T.Vector3(), prior=new T.Vector3()
      const frames=[]
      for (let i=0;i<60;i++) {
        prior.copy(slug.position)
        const sweep=fan.rotation.y, rear=trailing.rotation.y
        manager.advance(.05)
        // Sample the actual local mesh. Rotation or translation of an
        // otherwise rigid animal must never count as a body wave.
        const [head,middle,tail]=[30,20,10].map(ring=>body.getVertexPosition(41*ring,point).z)
        const lift=body.getVertexPosition(41*20,point).y
        const step=Math.hypot(prior.x-slug.position.x,prior.z-slug.position.z)
        frames.push({head,middle,tail,lift,step,sweep:fan.rotation.y-sweep,rear:trailing.rotation.y-rear})
      }
      const values=key=>frames.map(frame=>frame[key])
      const range=key=>Math.max(...values(key))-Math.min(...values(key))
      const peak=key=>values(key).indexOf(Math.max(...values(key)))
      const speed=direction=>{
        const strokes=frames.filter(frame=>direction*frame.sweep>.035)
        return strokes.reduce((sum,f)=>sum+f.step,0)/Math.max(1,strokes.length)
      }
      manager.tap(slug)
      const pulses=[[],[],[]]
      for (let i=0;i<36;i++) {
        manager.advance(.05)
        drift.fanPulse.forEach((value,row)=>pulses[row].push(value))
      }
      // Check the real feeding controls against the camera, without waiting for GPU frames.
      const click=id=>document.getElementById(id).click()
      const direction=()=>view.camera.getWorldDirection(new T.Vector3())
      click('float-prey')
      click('focus')
      const elevation=Math.abs(direction().y)
      function step() {
        manager.advance(.05)
        view.advance(.05)
      }
      for (let i=0;i<300 && manager.feeding.jelly?.meal.stage==='approaching';i++) step()
      for (let i=0;i<90;i++) step()
      click('wake')
      const during=document.getElementById('wake-status').textContent
      for (let i=0;i<15;i++) step()
      const after=document.getElementById('wake-status').textContent
      canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}))
      const chosen=direction()
      click('float-prey')
      for (let i=0;i<30;i++) step()
      const retained=chosen.distanceTo(direction())
      return {elevation,during,after,retained,
        sway:range('middle'),lift:range('lift'),peaks:['head','middle','tail'].map(peak),
        sweep:range('sweep'),rear:range('rear'),push:speed(-1),glide:speed(1),
        response:pulses.map(row=>row.indexOf(Math.max(...row)))}
    })
    assert(result.elevation<.35,'Watch feeding from the side, with the jelly visible under the head')
    assert.match(result.during,/抱えて/)
    assert.match(result.after,/食べ終え/)
    assert(result.retained<.001,'A second serving must respect a manually chosen viewing angle')
    if (reduced) {
      assert.equal(result.sway+result.lift+result.sweep,0)
      assert.deepEqual(result.response,[0,0,0])
    } else {
      const [head,middle,tail]=result.peaks
      assert(result.sway>.18 && result.lift>.12,'The trunk must flex both sideways and vertically')
      assert(head+5<middle && middle+5<tail,'The bend should travel from head to tail')
      assert(result.glide>0 && result.push>1.6*result.glide,'The backwards stroke must propel the animal')
      assert(result.sweep>2*result.rear,'The front cerata should row more than the trailing pair')
      const [front,center,rear]=result.response
      assert(front>0 && front<center && center<rear,'Wake impulses should travel along the fans')
    }
  }
} finally {
  await browser?.close()
  await server.close()
}
