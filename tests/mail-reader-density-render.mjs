
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
const out=resolve('visual-density');await mkdir(out,{recursive:true})
await build({entryPoints:['tests/fixtures/mail-desk-render.tsx'],outfile:join(out,'fixture.js'),bundle:true,jsx:'automatic',logLevel:'silent',target:'es2020',define:{'import.meta.env.VITE_SUPABASE_URL':'"fixture:"','import.meta.env.BASE_URL':'"/"','process.env.NODE_ENV':'"production"'},loader:{'.woff':'dataurl','.woff2':'dataurl','.png':'dataurl','.svg':'dataurl'},plugins:[{name:'no-services',setup(b){b.onResolve({filter:/lib\/supabase$/},()=>({path:resolve('tests/fixtures/mail-workspace-service.mjs')}))}}]})
const css=await readFile(join(out,'fixture.css'),'utf8'),js=await readFile(join(out,'fixture.js'),'utf8')
const browser=await chromium.launch({headless:true,executablePath:process.env.MAIL_TEST_CHROMIUM,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
const results=[]
try{for(const [w,h,theme,large] of [[2048,1083,'light',false],[390,844,'dark',false],[320,740,'dark',true]]){
 const page=await browser.newPage({viewport:{width:w,height:h}});const req=[],errs=[]
 await page.route('**/*',r=>{req.push(r.request().url());return r.abort()});page.on('pageerror',e=>errs.push(String(e)))
 await page.setContent('<html data-ui="luminous-x" data-theme="'+theme+'"><body><div id="fixture"></div></body></html>')
 await page.addStyleTag({content:css+(large?'html{font-size:135%!important}':'')});await page.addScriptTag({content:js});await page.locator('.am-message').first().waitFor()
 let top=await page.evaluate(()=>{const q=s=>document.querySelector(s),r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,right:b.right}};return {search:r(q('.am-search')),bar:r(q('.am-filterbar')),controls:r(q('.am-controls')),tabs:[...document.querySelectorAll('.am-tabs>button')].map(r),scope:[...document.querySelectorAll('.am-quick-scopes>button')].map(e=>({r:r(e),before:getComputedStyle(e,'::before').display,color:getComputedStyle(e.querySelector('span')).color})),overflow:document.documentElement.scrollWidth-innerWidth}})
 assert.equal(top.overflow,0);if(w===320){assert.ok(top.search.w>=top.controls.w*.95,JSON.stringify(top));assert.ok(top.controls.h<top.search.h*2.4,JSON.stringify(top))}assert.ok(top.scope.every(x=>x.before==='none'));assert.ok(top.scope.every(x=>x.color===top.scope[0].color));if(w===2048)assert.ok(top.search.w>300,JSON.stringify(top))
 if(w<701)await page.locator('.am-message').first().click()
 await page.getByText('编辑老师：',{exact:false}).first().waitFor()
 let body=await page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect().width;return {outer:r('.am-reader-content'),original:r('.am-original-col'),body:r('.am-document-body'),para:r('.am-document-body p'),overflow:document.documentElement.scrollWidth-innerWidth}})
 assert.ok(body.original>=body.outer-4,JSON.stringify(body));assert.ok(body.para>=body.body-20,JSON.stringify(body));assert.equal(body.overflow,0)
 assert.doesNotMatch(await page.locator('.am-document-body').innerText(),/@media|\[image: Google\]/i);assert.equal(await page.locator('.am-document-body img').count(),0);assert.equal(await page.locator('a[href="https://example.com/article"]').count(),1)
 await page.screenshot({path:join(out,w+'-source.png')})
 await page.getByRole('button',{name:'对照',exact:true}).click();assert.equal(await page.evaluate(()=>window.mockCalls.length),0)
 await page.getByRole('button',{name:'翻译此邮件'}).click();await page.getByText('This is a synthetic translated paragraph.').waitFor()
 assert.equal(await page.evaluate(()=>window.mockCalls.length),1);assert.equal(await page.locator('.am-translation-col').count(),1);assert.deepEqual(req,[]);assert.deepEqual(errs,[])
 await page.screenshot({path:join(out,w+'-comparison.png')});
 if(w<701)await page.getByRole('button',{name:'返回列表'}).click()
 await page.locator('.am-message').nth(1).click()
 await page.getByText('A complete synthetic legacy paragraph. Ordinary Logo: prose remains.',{exact:false}).waitFor()
 const legacy=await page.locator('.am-original-col .am-document-body').innerText()
 assert.equal((legacy.match(/Fixture Press/g)||[]).length,1);assert.equal(await page.locator('.am-original-col a[href="https://example.com/brand"]').count(),1)
 assert.match(legacy,/Ordinary Logo: prose remains/);assert.deepEqual(req,[])
 if(w<701)await page.getByRole('button',{name:'返回列表'}).click()
 for(const name of ['邮箱与同步','自定义与 AI']){
  await page.getByRole('button',{name,exact:true}).click();await page.waitForTimeout(150)
  const ok=await page.evaluate(()=>{const header=document.querySelector('.am-command-header'),shell=document.querySelector('.mail-settings-shell'),buttons=[...header.querySelectorAll('.am-tabs>button')].map(e=>e.getBoundingClientRect());return !!shell&&shell.getBoundingClientRect().top>=header.getBoundingClientRect().bottom-1&&document.documentElement.scrollWidth===innerWidth&&buttons.every(x=>Math.abs(x.height-buttons[0].height)<1)})
  assert.ok(ok,name+' header clipped')
 }
 results.push({w,top,body,network:req.length});await page.close()
}}finally{await browser.close()}
await writeFile(join(out,'metrics.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results))
