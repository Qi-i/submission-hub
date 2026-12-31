
import assert from 'node:assert/strict'
import {launchBrowser,baseUrl} from './local-browser.mjs'
const browser=await launchBrowser()
const base=new URL('./other-workspace-density.html',baseUrl)
const layouts=[]
try{
 for(const [width,height] of [[1440,900],[1024,768],[600,850],[375,812]]) {
  for(const theme of ['light','dark']) {
   const page=await browser.newPage({viewport:{width,height}})
   await page.route('**/*',route=>{const u=new URL(route.request().url());return u.origin===base.origin?route.continue():route.abort()})
   for(const [view,selector] of Object.entries({dashboard:'.lx-status-business-compact',stats:'.stats-direct-workspace',journals:'.journal-center-toolbar',admin:'.admin-direct-workspace',account:'.account-settings-shell[open]'})){
    console.log('checking',view,width,theme);const u=new URL(base);u.searchParams.set('view',view);u.searchParams.set('theme',theme);u.searchParams.set('ui','luminous-x')
    await page.goto(u.href);await page.locator(selector).waitFor({timeout:15000})
    const measured=await page.evaluate(sel=>{const el=document.querySelector(sel);const bounds=el.getBoundingClientRect();return {width:Math.round(bounds.width),height:Math.round(bounds.height),viewport:innerWidth,scroll:document.documentElement.scrollWidth}},selector)
    assert.ok(measured.scroll<=width+2,JSON.stringify({view,width,theme,measured}))
    if(view==='dashboard'){
      assert.equal(await page.locator('.lx-status-beacon,.lx-status-count').count(),0)
      assert.equal(await page.locator('.metric-helper').count(),0)
      await page.getByRole('button',{name:'看板视图'}).click()
      assert.equal(await page.getByRole('button',{name:'看板视图'}).getAttribute('aria-pressed'),'true')
    }
    if(view==='stats'){
      if(width===1440) assert.ok(measured.height<=860,JSON.stringify({view,width,theme,measured}))
      assert.equal(await page.locator('.stats-summary-card').count(),9)
      assert.equal(await page.locator('.unified-insight-card').count(),5)
      assert.equal(await page.locator('.stats-distribution-card').count(),3)
      assert.equal(await page.locator('.stats-module-controls').count(),0)
      await page.getByRole('button',{name:'年',exact:true}).click()
      assert.equal(await page.getByRole('button',{name:'年',exact:true}).getAttribute('aria-pressed'),'true')
    }
    if(view==='journals'){
      await page.getByRole('searchbox').count() // actual label is keyboard-accessible
      await page.getByRole('textbox',{name:'搜索期刊'}).fill('synthetic-no-match')
      const fav=page.getByRole('button',{name:'收藏',exact:true})
      await fav.click();assert.equal(await fav.getAttribute('aria-pressed'),'true')
      assert.equal(await page.locator('.lx-status-bar').count(),0)
    }
    if(view==='admin'){
      const edit=page.getByRole('button',{name:'编辑用户 模拟用户 0',exact:true})
      await edit.click();await page.locator('dialog[open]').waitFor()
      assert.equal(await page.locator('dialog[open]').count(),1)
      await page.keyboard.press('Escape');assert.equal(await page.locator('dialog[open]').count(),0)
      await page.getByRole('button',{name:'重置密码 模拟用户 0',exact:true}).click()
      await page.locator('dialog[open]').waitFor();assert.ok(await page.getByLabel('新密码').isVisible())
      assert.ok(await page.getByRole('button',{name:'确认重置'}).isDisabled())
      await page.keyboard.press('Escape')
    }
    if(view==='account'){
      await page.getByRole('button',{name:'登录与安全'}).click()
      assert.equal(await page.locator('dialog[open]').count(),1)
      assert.ok(await page.getByRole('button',{name:'设置密码',exact:true}).isVisible())
      await page.keyboard.press('Escape')
    }
    layouts.push({view,width,theme,...measured})
   }
   await page.close()
  }
 }
 console.log(JSON.stringify(layouts));console.log('Other-workspace responsive fixtures: '+layouts.length+' renders and direct interactions passed')
}finally{await browser.close()}
