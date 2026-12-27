import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  // Exercise the page and its fallback fullscreen controls independently of WebGL.
  await page.route('**/src/scene.ts*',route=>route.fulfill({
    contentType:'text/javascript',body:`
      export function startScene(canvas,layout,ready) {
        ready()
        return ()=>({view:'overview',specimen:'なし',lighting:'昼',time:Date.now()})
      }`,
  }))
  await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  await page.locator('#tank-status').waitFor({state:'detached'})
  const tank=page.locator('#tank')
  const touchHints=page.locator('#tank-controls .touch-hint')
  assert.match(await touchHints.innerText(),/2本指で上下左右に移動/)
  assert.equal((await tank.boundingBox()).width,390)
  assert((await tank.boundingBox()).height>300)
  const focused=locator=>locator.evaluate(el=>document.activeElement===el)
  for (const name of ['操作ガイド','更新履歴']) {
    const button=page.getByRole('button',{name,exact:true})
    const dialog=page.getByRole('dialog',{name})
    const before=await tank.boundingBox()
    await button.press('Enter')
    await dialog.waitFor()
    assert(await focused(dialog.getByRole('button',{name:'閉じる'})))
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'hidden'})
    assert(await focused(button))
    assert.deepEqual(await tank.boundingBox(),before)
  }
  await page.getByRole('link',{name:'観察スケッチ'}).tap()
  assert(await page.locator('#journal-title').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
  await page.getByRole('link',{name:'水槽に戻る'}).tap()
  const menu=page.locator('#feed-menu summary')
  await menu.tap()
  await page.keyboard.press('Escape')
  assert(await focused(menu))
  assert(await page.locator('#float-prey').isHidden())

  await menu.tap()
  await page.getByRole('button',{name:'全画面',exact:true}).tap()
  assert.equal(await menu.evaluate(el=>el.parentElement.open),false)
  assert(await focused(tank))
  const glass=await tank.boundingBox()
  const screen=page.viewportSize()
  assert(glass.x>0 && glass.x===glass.y,'The fullscreen rim should surround the canvas evenly')
  assert.equal(glass.width+2*glass.x,screen.width)
  assert.equal(glass.height+2*glass.y,screen.height)
  assert(await tank.evaluate(canvas=>{
    const {left,top,height}=canvas.getBoundingClientRect()
    return document.elementFromPoint(left+1,top+height/2)===canvas
  }),'The inner edge must not intercept tank gestures')
  await page.keyboard.press('Shift+Tab')
  assert(await focused(page.locator('#zoomin')))
  await page.keyboard.press('Tab')
  assert(await focused(tank))
  await page.keyboard.press('Escape')
  assert(await focused(page.locator('#fullscreen')))
  assert.equal((await tank.boundingBox()).width,screen.width,'The rim should disappear after exiting fullscreen')

  const rotate=page.locator('#rotate-screen')
  await rotate.tap()
  assert.equal(await rotate.getAttribute('aria-pressed'),'true')
  assert(await tank.evaluate(el=>el.clientWidth>el.clientHeight))
  assert.deepEqual(await tank.boundingBox(),glass)
  assert(await touchHints.isVisible())
  // In the clockwise view, moving down the phone is a horizontal drag.
  await tank.evaluate(async canvas=>{
    const {PerspectiveCamera}=await import('/@id/three')
    const {createControls}=await import('/src/controls.ts')
    const camera=new PerspectiveCamera(35,canvas.clientWidth/canvas.clientHeight,.1,80)
    camera.position.set(0,2,5)
    window.orbitControls=createControls(camera,canvas,()=>{})
    orbitControls.enableDamping=false
  })
  const touch=await page.context().newCDPSession(page)
  const drag=async(points,dx,dy,spread=0)=>{
    const send=(type,touchPoints)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints})
    await send('touchStart',points)
    await send('touchMove',points.map(({x,y,id},i)=>({x:x+dx,y:y+dy+(i ? spread : -spread),id})))
    await send('touchEnd',[])
  }
  const angles=()=>page.evaluate(()=>[orbitControls.getAzimuthalAngle(),orbitControls.getPolarAngle()])
  const [yaw,pitch]=await angles()
  const finger={x:170,y:330,id:1}
  await drag([finger],0,30)
  const [turned,level]=await angles()
  assert(turned<yaw-.2 && Math.abs(level-pitch)<1e-6,'Rotated horizontal swipe')
  await drag([finger],30,0)
  const [same,tilted]=await angles()
  assert(Math.abs(same-turned)<1e-6 && tilted>level+.05,'Rotated vertical swipe')
  const pair=[finger,{x:170,y:460,id:2}]
  await drag(pair,0,25)
  assert(await page.evaluate(()=>orbitControls.target.x<-.1 && Math.abs(orbitControls.target.y-1)<1e-6),
    'Parallel fingers should pan horizontally in the rotated view')
  await drag(pair,20,0)
  assert(await page.evaluate(()=>orbitControls.target.y<.9),'Vertical pan in the rotated view')
  const distance=await page.evaluate(()=>orbitControls.getDistance())
  await drag(pair,0,0,25)
  assert(await page.evaluate(before=>orbitControls.getDistance()<before && visualViewport.scale===1,distance))
  await touch.detach()
  await page.evaluate(()=>orbitControls.dispose())
  const settings=page.locator('#observation-settings summary')
  await settings.tap()
  assert(await page.locator('.settings-panel').isVisible())
  await page.locator('#orbit summary').tap()
  assert(await page.locator('.settings-panel').isHidden())
  await page.keyboard.press('Escape')
  assert(await page.locator('#orbit button').first().isHidden())
  assert(await page.locator('#fullscreen.expanded').isVisible())
  await rotate.tap()
  assert(await tank.evaluate(el=>el.clientWidth<el.clientHeight))
  await rotate.tap()
  await page.locator('#fullscreen').tap()
  assert.equal(await rotate.getAttribute('aria-pressed'),'false')
  assert(await page.locator('.actions #tank-controls').isVisible())

  await page.locator('#capture').tap()
  await page.locator('#saved-link').tap()
  await page.waitForURL('**/#journal')
  await page.locator('.enlarge-photo').tap()
  const frame=page.locator('.photo-frame')
  await page.waitForFunction(()=>document.querySelector('#journal-photo img').clientWidth===390)
  const {x,y,width,height}=await frame.boundingBox()
  const cdp=await page.context().newCDPSession(page)
  const touches=distance=>[-1,1].map((sign,id)=>({x:x+width/2+sign*distance,y:y+height/2,id}))
  const send=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
  await send('touchStart',touches(45))
  for (let d=50;d<=90;d+=5) await send('touchMove',touches(d))
  await send('touchEnd',[])
  await cdp.detach()
  assert(await frame.evaluate(el=>el.scrollWidth>700 && el.scrollLeft>130 && visualViewport.scale===1),
    'A pinch should zoom the photograph around its centre without zooming the page')
  await page.keyboard.press('Escape')
  await page.reload()
  await page.locator('#tank-status').waitFor({state:'detached'})
  assert(await page.locator('#first-tip').evaluate(el=>el.hidden))

  for (const [width,height] of [[320,568],[568,320],[781,760],[961,750],[970,750],[1161,750],[1366,768]]) {
    await page.setViewportSize({width,height})
    await page.locator(width>780 ? '.bar #feed-menu' : '.observation-controls #feed-menu').waitFor()
    assert(await touchHints.isVisible(),'Touch controls at '+width)
    assert(await page.locator('.hud').evaluate(el=>el.getBoundingClientRect().right<=
      document.querySelector('.viewport-actions').getBoundingClientRect().left),'Live indicator overlaps buttons at '+width)
    await settings.tap()
    assert(await page.locator('.settings-panel').evaluate(panel=>{
      const tools=document.querySelector('.camera-tools')
      const actions=document.querySelector('.viewport-actions')
      return tools.offsetLeft>=0 && panel.getBoundingClientRect().left>=0 &&
        panel.scrollHeight<=panel.clientHeight && panel.getBoundingClientRect().top>=actions.getBoundingClientRect().bottom
    }),'Settings should fit between the tank controls at '+width)
    await page.keyboard.press('Escape')
    assert(await focused(settings))
    for (const name of ['全景に戻る','水面から見る','目印','小魚']) {
      assert(await page.getByRole('button',{name,exact:true}).isVisible(),name+' at '+width)
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(width))
    assert(await page.locator('.lighting-shortcuts').evaluate(el=>el.getBoundingClientRect().right<=innerWidth))
    assert(await page.locator('.view-tools button').evaluateAll(buttons=>buttons.every(button=>{
      const label=document.createRange()
      label.selectNodeContents(button)
      return label.getBoundingClientRect().height<1.5*parseFloat(getComputedStyle(button).lineHeight)
    })),'View buttons should stay on one line at '+width)
  }
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
