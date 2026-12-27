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
    const {createAquarium}=await import('/src/aquarium.ts')
    const {createControls,waterlinePolarLimit}=await import('/src/controls.ts')
    const {WebGLRenderer,OrthographicCamera,PerspectiveCamera,Scene,Group,Color,Mesh,PlaneGeometry,MeshBasicMaterial}=await import('/@id/three')
    const swimmers=[]
    const {waterSurface,setWaterlineView,reuseReflection}=createAquarium(swimmers)
    const renderer=new WebGLRenderer()
    const width=256,height=128
    renderer.setSize(width,height)
    const scene=new Scene()
    scene.background=new Color(0x123338)
    scene.add(waterSurface)
    const camera=new OrthographicCamera(-4.5,4.5,2.75,-2.75,.1,20)
    camera.position.set(0,10,0)
    camera.up.set(0,0,-1)
    camera.lookAt(0,0,0)
    function photo(...visible) {
      swimmers.splice(0,swimmers.length,...visible)
      renderer.render(scene,camera)
      const gl=renderer.getContext()
      const pixels=new Uint8Array(width*height*4)
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      return pixels
    }
    const left=new Group(),right=new Group()
    left.position.set(-2,3.31,0)
    right.position.set(2,3.31,0)
    right.rotation.y=.6
    const empty=photo(), leftOnly=photo(left), rightOnly=photo(right)
    const both=photo(left,right), reversed=photo(right,left)
    right.position.y-=1
    const submerged=photo(left,right)
    let leftChanges=0,rightChanges=0
    for (let i=0;i<both.length;i++) {
      const isLeft=Math.floor(i/4)%width<width/2
      if (both[i]!==reversed[i] || both[i]!== (isLeft ? leftOnly[i] : rightOnly[i]) || submerged[i]!==leftOnly[i]) {
        throw new Error('Wakes must remain local to each animal and disappear when it dives')
      }
      if (both[i]!==empty[i]) {
        if (isLeft) leftChanges++
        else rightChanges++
      }
    }
    // Only the mirrored camera can see this green floor when looking up from the water.
    const floor=new Mesh(new PlaneGeometry(120,120),new MeshBasicMaterial())
    floor.rotation.x=-Math.PI/2
    scene.add(floor)
    swimmers.length=0
    setWaterlineView(true)
    const eye=new PerspectiveCamera(35,width/height,.1,80)
    const controls=createControls(eye,renderer.domElement,()=>{})
    controls.target.copy(waterSurface.position)
    controls.maxPolarAngle=waterlinePolarLimit
    eye.position.copy(controls.target)
    eye.position.z+=3.6
    controls.update()
    function centerGreen(floorColor) {
      floor.material.color.setHex(floorColor)
      renderer.render(scene,eye)
      const pixel=new Uint8Array(4), gl=renderer.getContext()
      gl.readPixels(width/2,height/2,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      return pixel[1]
    }
    // Step from level through the actual keyboard handler until the waterline orbit stops.
    function reflectedGreenAfterStep() {
      renderer.domElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown'}))
      return centerGreen(0x00ff00)-centerGreen(0x000000)
    }
    const grazing=reflectedGreenAfterStep(), middle=reflectedGreenAfterStep(), steep=reflectedGreenAfterStep()
    renderer.domElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}))
    renderer.domElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}))
    const fresh=centerGreen(0x00ff00)
    reuseReflection(true)
    const cached=centerGreen(0)
    eye.position.x+=.3
    const moved=centerGreen(0)
    controls.dispose()
    renderer.dispose()
    return {leftChanges,rightChanges,grazing,middle,steep,fresh,cached,moved}
  })
  assert(result.leftChanges>0 && result.rightChanges>0,'Both animals must produce visible waves')
  assert(result.cached===result.fresh && result.moved<result.cached-20,
    'Reflection reuse must stop as soon as the camera moves: '+JSON.stringify(result))
  assert(result.grazing>result.middle+20 && result.middle>result.steep+10 && result.steep<5,
    'Tank reflection must fade to a clear view within the waterline controls: '+JSON.stringify(result))
} finally {
  await browser?.close()
  await server.close()
}
