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
try{for(const [name,w,h,theme,large] of [['desktop',1440,900,'light',false],['dark',1280,800,'dark',false],['phone',390,844,'light',false],['narrow-large',320,740,'dark',true]]){
 const page=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:1})
 page.setDefaultTimeout(6000);const requests=[],errors=[]
 await page.route('**/*',r=>{requests.push(r.request().url().split(':')[0]);return r.abort()})
 page.on('pageerror',e=>errors.push(String(e)))
 await page.setContent('<!doctype html><html lang="zh-CN" data-ui="luminous-x" data-theme="'+theme+'"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><div id="fixture"></div></body></html>')
 await page.addStyleTag({content:css+(large?'html{font-size:135%!important}':'')})
 await page.addScriptTag({content:js})
 await page.locator('.am-message').first().waitFor()
 if(w<701)await page.locator('.am-message').first().click()
 await page.getByText('编辑老师：',{exact:false}).first().waitFor()
 await page.waitForTimeout(220);const geom=await page.evaluate(()=>{const n=q=>document.querySelector(q),rect=q=>{const r=n(q).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}},full=document.documentElement
  return {body:rect('.am-original-col .am-document-body'),row:rect('.am-message'),reader:rect('.am-reader'),viewport:full.clientWidth,overflow:full.scrollWidth-full.clientWidth,visibleFilters:!!n('#am-extra-filters'),sends:window.mockCalls.length}})
 console.log(name,JSON.stringify(geom));assert.ok(geom.reader.h>150,name+' reader height: '+geom.reader.h);assert.equal(geom.sends,0);assert.ok(geom.body.y<h-60,name+' body starts at '+geom.body.y);assert.ok(geom.overflow<=1,name+' horizontal document overflow '+geom.overflow);assert.equal(geom.visibleFilters,false)
 await page.screenshot({timeout:30000,animations:'disabled',path:join(out,name+'-source.png')})
 const compare=page.getByRole('button',{name:'对照',exact:true});await compare.focus();assert.equal(await compare.evaluate(e=>document.activeElement===e),true);await compare.press('Enter')
 assert.equal(await page.evaluate(()=>window.mockCalls.length),0)
 await page.getByRole('button',{name:'翻译此邮件'}).click()
 await page.getByText('This is a synthetic translated paragraph.').waitFor()
 assert.equal(await page.evaluate(()=>window.mockCalls.length),1)
 assert.equal(await page.evaluate(()=>window.capabilityChecks),1)
 const source=await page.locator('.am-original-col .am-document-body').innerText();assert.doesNotMatch(source,/@media/)
 await page.screenshot({timeout:30000,animations:'disabled',path:join(out,name+'-comparison.png')})
 if(w<701)await page.getByRole('button',{name:'返回列表'}).click()
 await page.locator('.am-message').nth(1).click()
 assert.equal(await page.evaluate(()=>window.mockCalls.length),1)
 await page.getByRole('button',{name:'邮箱与同步'}).click()
 await page.locator('.am-account-summary').first().waitFor()
 await page.screenshot({timeout:30000,animations:'disabled',path:join(out,name+'-accounts.png')})
 assert.equal(await page.locator('.mail-desk .global-search-clear').count(),0);
 const account=await page.evaluate(()=>{let a=[...document.querySelectorAll('.am-account-summary')].map(x=>x.getBoundingClientRect());return {count:a.length,firstHeight:a[0].height,lastBottom:a.at(-1).bottom,overflow:document.documentElement.scrollWidth-innerWidth}})
 assert.equal(account.count,6);assert.equal(account.overflow,0);assert.deepEqual(errors,[]);assert.deepEqual(requests,[])
 receipts.push({name,geom,account,externals:requests.length,jsErrors:errors.length})
 await page.close()
}}finally{await b.close()}
await writeFile(join(out,'metrics.json'),JSON.stringify(receipts,null,2));console.log(JSON.stringify(receipts))
