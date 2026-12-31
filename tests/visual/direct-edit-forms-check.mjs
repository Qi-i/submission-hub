
import assert from 'node:assert/strict'
import {launchBrowser,baseUrl} from './local-browser.mjs'
const browser=await launchBrowser()
const origin=new URL(baseUrl).origin
try{
 for(const width of [1440,768,375]){
  for(const theme of ['light','dark']){
   const page=await browser.newPage({viewport:{width,height:900}})
   await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort())
   await page.addInitScript(({theme})=>{document.documentElement.dataset.ui='luminous-x';document.documentElement.dataset.theme=theme},{theme})
   await page.goto(new URL('./paper-form-consistency.html',baseUrl).href)
   const paper=page.getByRole('dialog',{name:'编辑投稿记录'})
   await paper.waitFor()
   const paperMetrics=await paper.evaluate(el=>{const body=el.querySelector('.compact-form-body'),foot=el.querySelector('.compact-form-footer'),head=el.querySelector('.compact-form-header'),r=el.getBoundingClientRect();return {x:r.x,right:r.right,bottom:r.bottom,scroll:body.scrollWidth,width:body.clientWidth,head:head.getBoundingClientRect().height,footer:foot.getBoundingClientRect().bottom,rails:getComputedStyle(el.querySelector('.compact-section'),'::before').display}})
   assert.ok(paperMetrics.x>=-1&&paperMetrics.right<=width+1&&paperMetrics.footer<=900+1&&paperMetrics.scroll<=paperMetrics.width+2,JSON.stringify({width,theme,paperMetrics}))
   assert.equal(paperMetrics.rails,'none')
   const title=paper.getByLabel('论文标题');await title.focus();assert.ok(await title.evaluate(el=>document.activeElement===el))
   assert.ok(await paper.getByRole('button',{name:'关闭投稿编辑'}).isVisible())
   assert.ok(await paper.locator('.timeline-editor').count())
   assert.ok(await paper.getByRole('button',{name:'预览 original.pdf'}).count())
   const journalUrl=new URL('./other-workspace-density.html',baseUrl)
   journalUrl.searchParams.set('view','journals');journalUrl.searchParams.set('theme',theme);journalUrl.searchParams.set('ui','luminous-x')
   await page.goto(journalUrl.href)
   await page.getByRole('button',{name:'新增期刊'}).click()
   const journal=page.getByRole('dialog',{name:'新增期刊档案'})
   await journal.waitFor()
   const journalMetrics=await journal.evaluate(el=>{const body=el.querySelector('.prep-modal-body'),f=el.querySelector('.prep-modal-footer'),r=el.getBoundingClientRect();return {x:r.x,right:r.right,scroll:body.scrollWidth,width:body.clientWidth,footer:f.getBoundingClientRect().bottom}})
   assert.ok(journalMetrics.x>=-1&&journalMetrics.right<=width+1&&journalMetrics.footer<=901&&journalMetrics.scroll<=journalMetrics.width+2,JSON.stringify({width,theme,journalMetrics}))
   assert.equal(await journal.locator('.journal-modal-kicker').count(),0)
   assert.ok(await journal.getByLabel('DOI、ISSN 或官网').isVisible())
   const name=journal.getByLabel('期刊原名（中文或英文）')
   await name.fill('Synthetic Journal '+width+' '+theme)
   await journal.getByRole('button',{name:'保存期刊'}).click()
   await journal.waitFor({state:'detached'})
   await page.getByText('Synthetic Journal '+width+' '+theme,{exact:true}).first().waitFor()
   console.log('direct forms',width,theme,JSON.stringify({paperMetrics,journalMetrics}))
   await page.close()
  }
 }
 console.log('Direct edit forms: 12 responsive renders, keyboard/attachments/timeline and guest journal save passed')
}finally{await browser.close()}
