import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'vite'

const server=await createServer({server:{host:'127.0.0.1',strictPort:false},logLevel:'error'})
let browser
try {
  await server.listen()
  browser=await chromium.launch()
  const url='http://127.0.0.1:'+server.httpServer.address().port
  const desktop=await browser.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'})
  await desktop.goto(url)
  await desktop.locator('#tank-status').waitFor({state:'detached',timeout:90000})
  const desktopMenu=desktop.locator('.viewer #feed-menu summary')
  const trigger=await desktopMenu.boundingBox(), tank=await desktop.locator('#tank').boundingBox()
  assert(trigger && trigger.y>=0 && trigger.y+trigger.height<=tank.y)
  await desktopMenu.click()
  await desktop.getByRole('button',{name:'中央の岩'}).click()
  assert.match(await desktop.locator('#sponge-status').textContent(),/カイメン/)
  await desktop.close()
  const page=await browser.newPage({viewport:{width:900,height:780},hasTouch:true,reducedMotion:'reduce'})
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>localStorage.setItem('umiushi-population-v1',JSON.stringify([
    {kind:'blue',number:1},{kind:'dragon',number:6},
  ])))
  await page.goto(url)
  await page.locator('#tank-status').waitFor({state:'detached',timeout:90000})
  const menu=page.locator('#feed-menu summary')
  const status=page.locator('#sponge-status')
  await page.getByRole('button',{name:'昼',exact:true}).tap()
  await menu.click()
  const canvas=page.locator('#tank')
  await canvas.tap({position:{x:10,y:10}})
  assert.match(await status.textContent(),/岩のボタン/)
  // Search a small patch of the central rock, allowing for a resident in front of it.
  const bounds=await canvas.boundingBox()
  for (const y of [.55,.60,.64,.68]) {
    for (const x of [.50,.54,.48]) {
      await canvas.tap({position:{x:Math.round(bounds.width*x),y:Math.round(bounds.height*y)}})
      if (!(await page.locator('#feed-menu').evaluate(menu=>menu.open))) break
    }
    if (!(await page.locator('#feed-menu').evaluate(menu=>menu.open))) break
  }
  assert.match(await status.textContent(),/#001.*カイメン/)
  await page.locator('#wake').click()
  assert.equal(await page.locator('#wake-status').textContent(),await status.textContent())
  await menu.click()
  assert(await page.getByRole('button',{name:'中央の岩'}).isDisabled())
  await page.setViewportSize({width:667,height:375})
  const panel=page.locator('.viewer .observation-controls')
  await panel.waitFor()
  await page.locator('.viewer').evaluate(viewer=>viewer.scrollIntoView({block:'start'}))
  const viewportBefore=await canvas.boundingBox()
  assert((await page.locator('.viewer').boundingBox()).height<=375)
  assert(await page.locator('#capture').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight))
  assert(await panel.evaluate(el=>el.scrollWidth===el.clientWidth))
  assert(await panel.evaluate(el=>el.scrollHeight>el.clientHeight))
  await page.locator('#float-prey').scrollIntoViewIfNeeded()
  const viewportAfter=await canvas.boundingBox()
  assert(Math.abs(viewportAfter.y-viewportBefore.y)<1)
  assert(await panel.evaluate(el=>el.scrollTop>0))
  await page.setViewportSize({width:390,height:844})
  await page.locator('.viewer .observation-controls #feed-menu[open]').waitFor()
  await page.getByRole('button',{name:'夜',exact:true}).tap()
  await page.getByRole('button',{name:'水面にクラゲを浮かべる'}).tap()
  assert.equal(await page.locator('#specimen-select').inputValue(),'#006')
  await page.getByRole('button',{name:'食事を追跡',exact:true}).tap()
  await page.waitForFunction(()=>document.querySelector('#prey-status').textContent.includes('突起で'),undefined,{timeout:90000})
  await page.waitForFunction(()=>document.querySelector('#prey-status').textContent.includes('クラゲを食べ終え'),undefined,{timeout:90000})
  await menu.tap()
  assert(await page.locator('#float-prey').isEnabled())
  await page.locator('.population summary').tap()
  await page.getByRole('button',{name:'アオウミウシを1匹減らす'}).tap()
  await page.waitForFunction(()=>document.querySelector('#sponge-hint').textContent.includes('いません'))
  assert(await page.getByRole('button',{name:'左の岩'}).isDisabled())
  await page.getByRole('button',{name:'アオミノウミウシを1匹減らす'}).tap()
  await page.waitForFunction(()=>document.querySelector('#float-prey').disabled)
  await page.getByRole('button',{name:'アオウミウシを1匹増やす'}).tap()
  await page.getByRole('button',{name:'右の岩'}).tap()
  assert.match(await status.textContent(),/アオウミウシがカイメンに向かっています/)
  assert.equal(await page.locator('#feed-menu').evaluate(element=>element.open),false)
  assert.deepEqual(errors,[])
  console.log('Rock taps, surface feeding, touch controls and roster updates verified')
} finally {
  await browser?.close()
  await server.close()
}
