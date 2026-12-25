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
