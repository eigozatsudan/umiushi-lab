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
    contentType:'text/javascript',body:'export function startScene(canvas,layout,ready) { ready() }',
  }))
  await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  await page.locator('#tank-status').waitFor({state:'detached'})
  const tank=page.locator('#tank')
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

  await page.getByRole('button',{name:'全画面',exact:true}).tap()
  assert(await focused(tank))
  await page.keyboard.press('Shift+Tab')
  assert(await focused(page.locator('#zoomin')))
  await page.keyboard.press('Tab')
  assert(await focused(tank))
  await page.keyboard.press('Escape')
  assert(await focused(page.locator('#fullscreen')))

  for (const [width,height] of [[320,568],[568,320],[781,760],[1366,768]]) {
    await page.setViewportSize({width,height})
    await page.locator(width>780 ? '.bar #feed-menu' : '.observation-controls #feed-menu').waitFor()
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),String(width))
    assert(await page.locator('.lighting-shortcuts').evaluate(el=>el.getBoundingClientRect().right<=innerWidth))
  }
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
