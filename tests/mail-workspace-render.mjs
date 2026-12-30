// Headless synthetic component/geometry regression; uses Playwright's installed
// Chromium or MAIL_TEST_CHROMIUM. No actual mailbox, browser session or network.
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
const out=process.env.MAIL_FIXTURE_OUT||join(tmpdir(),'mail-desk-synthetic-output')
await mkdir(out,{recursive:true})
await build({entryPoints:['tests/fixtures/mail-desk-render.tsx'],outfile:join(out,'fixture.js'),bundle:true,jsx:'automatic',logLevel:'silent',target:'es2020',define:{'import.meta.env.VITE_SUPABASE_URL':'"fixture:"','import.meta.env.BASE_URL':'"/"','process.env.NODE_ENV':'"production"'},loader:{'.woff':'dataurl','.woff2':'dataurl','.png':'dataurl','.svg':'dataurl'},plugins:[{name:'no-services',setup(b){b.onResolve({filter:/lib\/supabase$/},()=>({path:resolve('tests/fixtures/mail-workspace-service.mjs')}))}}]})
const css=await readFile(join(out,'fixture.css'),'utf8'),js=await readFile(join(out,'fixture.js'),'utf8')
const launch={headless:true,args:['--disable-dev-shm-usage','--disable-background-networking','--no-sandbox']}
if(process.env.MAIL_TEST_CHROMIUM)launch.executablePath=process.env.MAIL_TEST_CHROMIUM
if(process.env.MAIL_CHROMIUM_ARGS)launch.args.push(...JSON.parse(process.env.MAIL_CHROMIUM_ARGS))
const b=await chromium.launch(launch)
const receipts=[]
try{for(const [name,w,h,theme,large] of [['wide',2048,1080,'light',false],['desktop',1440,900,'light',false],['dark',1280,800,'dark',false],['phone',390,844,'light',false],['narrow-large',320,740,'dark',true]]){
 const page=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:1})
 page.setDefaultTimeout(6000);const requests=[],errors=[]
 await page.route('**/*',r=>{requests.push(r.request().url().split(':')[0]);return r.abort()})
 page.on('pageerror',e=>errors.push(String(e)))
 await page.setContent('<!doctype html><html lang="zh-CN" data-ui="luminous-x" data-theme="'+theme+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><div id="fixture"></div></body></html>')
 await page.addStyleTag({content:css+(large?'html{font-size:135%!important}':'')})
 await page.addScriptTag({content:js})
 await page.locator('.am-message').first().waitFor()
 const bar=await page.evaluate(()=>{const r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,center:b.y+b.height/2}},q=s=>document.querySelector(s)
  const tabs=[...document.querySelectorAll('.am-tabs>button')].map(r),scopes=[...document.querySelectorAll('.am-quick-scopes>button')].map(r),actions=r(q('.am-header-actions')),head=r(q('.am-command-header')),search=r(q('.am-filterbar')),logo=q('.am-message .am-local-logo')?.textContent
  return {tabs,scopes,actions,head,search,logo,viewport:document.documentElement.clientWidth,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth}
 })
 assert.equal(bar.scopes.length,4);assert.equal(bar.tabs.length,3);assert.equal(bar.logo,'XZU')
 assert.equal(bar.overflow,0,name+' toolbar overflow'); assert.ok([...bar.tabs,...bar.scopes].every(x=>x.x>=bar.head.x-1&&x.x+x.w<=bar.head.x+bar.head.w+1),name+' clipped toolbar button')
 assert.ok([...bar.tabs,...bar.scopes].every(x=>Math.abs(x.h-bar.tabs[0].h)<1.1),'unequal button heights')
 if(w>=1100){assert.ok(bar.scopes.every(x=>Math.abs(x.center-bar.tabs[0].center)<2),'desktop categories not aligned');assert.ok(bar.scopes[0].x>=bar.tabs.at(-1).x+bar.tabs.at(-1).w-1,'category overlaps module tabs');assert.ok(bar.scopes.at(-1).x+bar.scopes.at(-1).w<=bar.actions.x+1,'categories overlap actions')}
 if(w>=1351)assert.ok(Math.abs(bar.search.center-bar.tabs[0].center)<2,'wide search alignment');else assert.ok(bar.search.y>=bar.tabs[0].y,'search overlaps tabs')
 console.log('Toolbar',name,JSON.stringify(bar))
 if(w<701)await page.locator('.am-message').first().click()
 await page.getByText('编辑老师：',{exact:false}).first().waitFor()
 await page.waitForTimeout(220);const geom=await page.evaluate(()=>{const n=q=>document.querySelector(q),rect=q=>{const r=n(q).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}},full=document.documentElement
  return {body:rect('.am-original-col .am-document-body'),row:rect('.am-message'),reader:rect('.am-reader'),viewport:full.clientWidth,overflow:full.scrollWidth-full.clientWidth,visibleFilters:!!n('#am-extra-filters'),sends:window.mockCalls.length}})
 console.log(name,JSON.stringify(geom));assert.ok(geom.reader.h>150,name+' reader height: '+geom.reader.h);assert.equal(geom.sends,0);assert.ok(geom.body.y<h-60,name+' body starts at '+geom.body.y);assert.ok(geom.overflow<=1,name+' horizontal document overflow '+geom.overflow);assert.equal(geom.visibleFilters,false);assert.equal(await page.locator('.am-reader-byline .am-reader-actions').count(),1)
 await page.screenshot({timeout:30000,animations:'disabled',path:join(out,name+'-source.png')})
 const compare=page.getByRole('button',{name:'对照',exact:true});await compare.focus();assert.equal(await compare.evaluate(e=>document.activeElement===e),true);await compare.press('Enter')
 assert.equal(await page.evaluate(()=>window.mockCalls.length),0)
 await page.getByRole('button',{name:'翻译此邮件'}).click()
 await page.getByText('This is a synthetic translated paragraph.').waitFor()
 assert.equal(await page.evaluate(()=>window.mockCalls.length),1)
 assert.equal(await page.evaluate(()=>window.capabilityChecks),1)
 const source=await page.locator('.am-original-col .am-document-body').innerText();assert.doesNotMatch(source,/@media|\[image: Google\]/i)
 await page.screenshot({timeout:30000,animations:'disabled',path:join(out,name+'-comparison.png')})
 if(w<701)await page.getByRole('button',{name:'返回列表'}).click()
 await page.locator('.am-message').nth(1).click()
 assert.equal(await page.evaluate(()=>window.mockCalls.length),1)
 await page.getByRole('button',{name:'邮箱与同步'}).click()
 await page.locator('.am-account-summary').first().waitFor();assert.ok(await page.locator('.am-command-header').evaluate(e=>e.getBoundingClientRect().height>25))
 await page.screenshot({timeout:30000,animations:'disabled',path:join(out,name+'-accounts.png')})
 assert.equal(await page.locator('.mail-desk .global-search-clear').count(),0);
 const account=await page.evaluate(()=>{let a=[...document.querySelectorAll('.am-account-summary')].map(x=>x.getBoundingClientRect());return {count:a.length,firstHeight:a[0].height,lastBottom:a.at(-1).bottom,overflow:document.documentElement.scrollWidth-innerWidth}})
 assert.equal(account.count,6);assert.equal(account.overflow,0);assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
 await page.getByRole('button',{name:'自定义与 AI'}).click();await page.locator('.am-personalization').waitFor();const settings=await page.evaluate(()=>{const h=document.querySelector('.am-command-header').getBoundingClientRect(),s=document.querySelector('.am-personalization>header').getBoundingClientRect();return {header:h.height,heading:s.height,top:s.top,bottom:h.bottom}});assert.ok(settings.header>=25&&settings.heading>=15&&settings.top>=settings.bottom-2,'settings header clipped');
 receipts.push({name,bar,geom,account,settings,externals:requests.length,jsErrors:errors.length})
 await page.close()
}}finally{await b.close()}
await writeFile(join(out,'metrics.json'),JSON.stringify(receipts,null,2));console.log(JSON.stringify(receipts))
