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
    const {createCameraController}=await import('/src/cameraController.ts')
    const {createSeaSlug}=await import('/src/seaSlug.ts')
    // Isolate tracking from occlusion turns while keeping the real posed
    // mesh, projection, buttons and OrbitControls.
    const tank=new T.Mesh(new T.BoxGeometry(9,3.37,5.5))
    const aquarium={tank,surfaces:[],seaweed:{group:new T.Group()},waterSurface:{position:{y:3.37}},setWaterlineView(){}}
    const selected={...createSeaSlug(0,'blue'),kind:'blue',id:'#001'}
    const {slug}=selected
    slug.position.set(0,1,0)
    slug.scale.setScalar(.62)
    selected.poseBody(0,.08)
    const manager={selected,roots:[slug],feeding:{},surfaceSwimmer:()=>undefined}
    const canvas=document.querySelector('#tank')
    const view=createCameraController({domElement:canvas,setSize(){}},aquarium,()=>0,new T.Group(),manager,
      matchMedia('(prefers-reduced-motion: reduce)'),matchMedia('(max-width: 780px)'))
    const click=id=>document.getElementById(id).click()
    const anchor=selected.viewBounds().center.sub(slug.position)
    const offset=()=>view.camera.position.clone().sub(slug.position).sub(anchor)
    function follow() {
      const start=offset()
      let error=0
      for (let i=1;i<=160;i++) {
        slug.position.x=Math.sin(i*.04)
        selected.poseBody(i*.08,.08)
        view.advance(.05)
        error=Math.max(error,start.distanceTo(offset()))
      }
      return error
    }
    click('focus')
    const initial=offset().length(), automatic=follow()
    click('zoomin')
    const zoom=offset().length(), manual=follow()
    click('zoomout')

    // Force an excursion beyond the framing margin, then retract. Check
    // the distance only after the transition has had time to settle.
    const settle=()=>{
      for (let i=0;i<100;i++) view.advance(.05)
      return view.camera.position.distanceTo(selected.viewBounds().center)
    }
    selected.poseBody(0,.08)
    slug.scale.setScalar(1)
    const expanded=settle()
    slug.scale.setScalar(.62)
    const retained=settle()
    click('focus')
    click('focus')
    const refocused=offset().length()
    // Turn around the tracked animal and let the tracker advance between steps.
    const start=offset()
    const press=value=>{
      document.querySelector('#orbit [value="'+value+'"]').click()
      view.advance(.05)
      return offset()
    }
    const left=press('left'), right=press('right'), up=press('up'), down=press('down')
    const turns={left:left.angleTo(start),right:right.distanceTo(start),up:up.y-start.y,down:down.distanceTo(start)}
    const mode=view.mode
    const preset=name=>document.querySelector('[data-preset="'+name+'"]').click()
    const direction=()=>view.camera.getWorldDirection(new T.Vector3())
    preset('top')
    const trackedTop=view.mode==='specimen' && direction().y<-.9999
    click('focus')
    const directions=['top','front','left','right'].map(name=>{
      preset(name)
      return direction().toArray()
    })
    function roundTrip() {
      click('zoomin')
      press('left')
      canvas.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',shiftKey:true}))
      const position=view.camera.position.clone(), before=direction()
      click('focus')
      manager.selected={...selected,id:'#002'}
      view.selectionChanged()
      preset('front')
      click('zoomout')
      click('focus')
      return {error:position.distanceTo(view.camera.position)+before.distanceTo(direction()),mode:view.mode}
    }
    const overview=roundTrip()
    click('waterline')
    const waterline=roundTrip()
    return {automatic,manual,initial,zoom,expanded,retained,refocused,turns,mode,trackedTop,directions,overview,waterline}
  })
  assert(result.automatic<1e-6,'Small body movements shifted the tracking camera')
  assert(Math.abs(result.zoom/result.initial-.8)<1e-6,'The zoom button stopped working')
  assert(result.manual<1e-6,'Automatic framing changed a manually chosen zoom')
  assert(result.expanded>1.4*result.initial,'The camera did not leave room for a larger pose')
  assert(Math.abs(result.retained-result.expanded)<1e-5,'The camera zoomed back during the return stroke')
  assert(Math.abs(result.refocused-result.initial)<1e-6,'New tracking inherited the previous distance')

  const {turns}=result
  assert.equal(result.mode,'specimen')
  assert(turns.left>.1 && turns.up>.05 && turns.right<1e-6 && turns.down<1e-6,JSON.stringify(turns))
  assert(result.trackedTop,'Choosing a preset should keep tracking the specimen')
  const [top,front,left,right]=result.directions
  assert(top[1]<-.9999 && front[2]<-.99 && left[0]>.99 && right[0]<-.99)
  for (const mode of ['overview','waterline']) {
    assert.equal(result[mode].mode,mode)
    assert(result[mode].error<1e-6,'Tracking lost the previous '+mode+' framing')
  }
} finally {
  await browser?.close()
  await server.close()
}
