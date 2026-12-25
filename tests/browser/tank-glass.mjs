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
  const result=await page.evaluate(async()=>{
    const T=await import('/@id/three')
    const {createGlass}=await import('/src/tankGlass.ts')
    const {front,back,uniforms,setWaterColor}=createGlass()
    const scene=new T.Scene()
    scene.add(front,back)
    const renderer=new T.WebGLRenderer()
    const width=256,height=128
    renderer.setSize(width,height)
    const gl=renderer.getContext()
    // Frame just the viewer's side against black. Rows 0..127 cover y=3.20..3.60.
    const camera=new T.OrthographicCamera(-3,3,.2,-.2,.1,2)
    camera.position.set(0,3.4,4)
    function photo(phase) {
      uniforms.phase.value=phase
      renderer.render(scene,camera)
      const pixels=new Uint8Array(width*height*4)
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
      return pixels
    }
    const first=photo(0), still=photo(0), wave=photo(2)
    setWaterColor('night')
    const moon=photo(2)
    // Compare the positions of the brightest highlights, independent of device colour depth.
    function peak(pixels,x,from,to) {
      const green=y=>pixels[4*(y*width+x)+1]
      let row=from
      for (let y=from+1;y<to;y++) if (green(y)>green(row)) row=y
      return {row,value:green(row)}
    }
    let moving=0, fixed=0, dimmed=0
    for (let x=0;x<width;x++) {
      const a=peak(first,x,38,71), b=peak(wave,x,38,71)
      if (Math.abs(a.row-b.row)>=2) moving++
      const rim=peak(first,x,82,110)
      if (rim.value>50 && peak(wave,x,82,110).row===rim.row) fixed++
      if (peak(moon,x,38,71).value<b.value) dimmed++
    }
    renderer.dispose()
    return {width,moving,fixed,dimmed,stable:first.every((v,i)=>still[i]===v)}
  })
  assert(result.stable,'The glass must stay still when the wave clock is paused')
  assert(result.moving>result.width/2,'The contact line must rise and fall along the glass')
  assert.equal(result.fixed,result.width,'The top of the glass must stay still above the wave')
  assert.equal(result.dimmed,result.width,'Night lighting must dim the contact line')
} finally {
  await browser?.close()
  await server.close()
}
