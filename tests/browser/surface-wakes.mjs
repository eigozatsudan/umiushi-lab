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
    const {WebGLRenderer,OrthographicCamera,Scene,Group,Color}=await import('/@id/three')
    const swimmers=[]
    const {waterSurface}=createAquarium(swimmers)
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
    renderer.dispose()
    return {leftChanges,rightChanges}
  })
  assert(result.leftChanges>0 && result.rightChanges>0,'Both animals must produce visible waves')
} finally {
  await browser?.close()
  await server.close()
}
