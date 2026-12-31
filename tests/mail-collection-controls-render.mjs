
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import assert from 'node:assert/strict'
const out=resolve('visual-collect');await mkdir(out,{recursive:true})
const renderer=`
import './tests/fixtures/mail-desk-render.tsx'
window.collectCalls=[];window.collectConcurrent=0;window.collectMax=0;
window.fetch=async(input,opts)=>{
 const path=String(input),data=JSON.parse(String(opts?.body||'{}'));
 if(!path.endsWith('/mail-cloud-collector'))throw Error('Unexpected call '+path)
 window.collectCalls.push(data.account_id);window.collectConcurrent++;window.collectMax=Math.max(window.collectMax,window.collectConcurrent)
 await new Promise(r=>setTimeout(r,70));window.collectConcurrent--
 if(data.account_id==='box-1')return Response.json({error:'synthetic failure'},{status:500})
 if(data.account_id==='box-2')return Response.json({in_progress:true})
 if(data.account_id==='box-3')return Response.json({checked:1,state_write_failed:true})
 return Response.json({checked:1,processed:2,folders:2})
}
`
await build({stdin:{contents:renderer,resolveDir:resolve('.')},outfile:join(out,'fixture.js'),bundle:true,jsx:'automatic',logLevel:'silent',target:'es2020',define:{'import.meta.env.VITE_SUPABASE_URL':'"fixture:"','import.meta.env.BASE_URL':'"/"','process.env.NODE_ENV':'"production"'},loader:{'.woff':'dataurl','.woff2':'dataurl','.png':'dataurl','.svg':'dataurl'},plugins:[{name:'no-services',setup(b){b.onResolve({filter:/lib\/supabase$/},()=>({path:resolve('tests/fixtures/mail-workspace-service.mjs')}))}}]})
const css=await readFile(join(out,'fixture.css'),'utf8'),js=await readFile(join(out,'fixture.js'),'utf8')
const browser=await chromium.launch({headless:true,executablePath:process.env.MAIL_TEST_CHROMIUM,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
const results=[]
try{for(const [w,h,theme,large] of [[2048,1083,'light',false],[390,844,'dark',false],[320,740,'dark',true]]){
 const page=await browser.newPage({viewport:{width:w,height:h}});const req=[],errs=[]
 await page.route('**/*',r=>{req.push(r.request().url());return r.abort()});page.on('pageerror',e=>errs.push(String(e)))
 await page.setContent('<html data-ui="luminous-x" data-theme="'+theme+'"><body><div id="fixture"></div></body></html>')
 await page.addStyleTag({content:css+(large?'html{font-size:135%!important}':'')});await page.addScriptTag({content:js});await page.locator('.am-message').first().waitFor()
 const geom=()=>page.evaluate(()=>{const q=s=>document.querySelector(s),r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,right:b.right,bottom:b.bottom}};return {search:r(q('.am-search')),bar:r(q('.am-command-header')),controls:r(q('.am-controls')),actions:[...document.querySelectorAll('.am-header-actions button')].map(r),overflow:document.documentElement.scrollWidth-innerWidth}})
 const top=await geom();assert.equal(top.overflow,0);if(w===2048)assert.ok(top.search.w>=96&&top.search.w<=160,JSON.stringify(top))
 const group=page.getByRole('group',{name:'按邮箱筛选'});assert.equal(await group.getByRole('button').count(),7);assert.equal(await group.getByRole('button',{name:'所有邮箱'}).getAttribute('aria-pressed'),'true')
 assert.equal(await page.getByRole('combobox',{name:'选择邮箱'}).count(),0)
 const boxes=await group.locator('button').evaluateAll(xs=>xs.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,right:r.right,y:r.y,h:r.height}}));assert.ok(boxes.every(r=>r.x>=top.bar.x-1&&r.right<=top.bar.right+1));if(w===2048)assert.ok(boxes.every(r=>Math.abs(r.y-top.search.y)<2&&Math.abs(r.h-top.search.h)<2))
 await page.getByRole('button',{name:'刷新数据'}).click();await page.waitForTimeout(200);assert.deepEqual(await page.evaluate(()=>window.collectCalls),[])
 const xzu=group.getByRole('button',{name:/XJ：lab-0/});await xzu.focus();await xzu.press('Enter');await page.getByRole('button',{name:'收取选中邮箱'}).waitFor()
 assert.equal(await xzu.getAttribute('aria-pressed'),'true')
 await page.waitForFunction(()=>document.querySelectorAll('.am-message').length===3&&[...document.querySelectorAll('.am-message .am-source-badge')].every(e=>e.title==='lab-0@example.invalid'))
 const selected=await geom();assert.equal(selected.overflow,0);assert.ok(selected.actions.every(a=>a.x>=selected.bar.x-1&&a.right<=selected.bar.right+1),JSON.stringify(selected));if(w===2048)assert.ok(selected.search.w>=96&&selected.search.w<=160,JSON.stringify(selected))
 await page.getByRole('button',{name:'收取选中邮箱'}).click();await page.waitForFunction(()=>window.collectCalls.length===1 && document.querySelector('.am-mail-refresh-status')?.textContent?.includes('收取 1/1'))
 assert.deepEqual(await page.evaluate(()=>window.collectCalls),['box-0'])
 await page.getByRole('button',{name:'全部收取'}).click();await page.waitForFunction(()=>window.collectCalls.length===6&&document.querySelector('.am-mail-refresh-status')?.textContent?.includes('收取 2/5'))
 assert.deepEqual(await page.evaluate(()=>window.collectCalls),['box-0','box-0','box-1','box-2','box-3','box-4']);assert.equal(await page.evaluate(()=>window.collectMax),1)
 const status=await page.locator('.am-mail-refresh-status').innerText();assert.match(status,/失败 2/);assert.match(status,/未执行 1/);assert.match(status,/未连接\/暂停 1/)
 await page.getByRole('button',{name:'刷新数据'}).click();await page.waitForTimeout(200);assert.equal(await page.evaluate(()=>window.collectCalls.length),6)
 await group.getByRole('button',{name:'所有邮箱'}).click();await page.waitForFunction(()=>document.querySelectorAll('.am-message').length===16);assert.equal(await group.getByRole('button',{name:'所有邮箱'}).getAttribute('aria-pressed'),'true')
 assert.deepEqual(req,[]);
 await page.getByRole('button',{name:'邮箱与同步'}).click();
 const first=page.locator('.ms-account').first();await first.getByRole('button',{name:'设置'}).click()
 const dialog=page.getByRole('dialog',{name:'邮箱详情与设置'});assert.equal(await page.getByRole('dialog').count(),1);assert.equal(await dialog.getByRole('button',{name:'关闭邮箱设置'}).count(),1)
 const field=dialog.getByLabel('图标文字 / Emoji');assert.equal(await field.inputValue(),'XJ');
 await dialog.getByLabel('来源简称').fill('自定义教工');await field.fill('LAB')
 await dialog.getByRole('button',{name:'保存来源标识'}).click();await dialog.getByText('已保存',{exact:true}).waitFor()
 assert.equal(await dialog.locator('.am-local-logo').textContent(),'LAB');assert.equal(await first.locator('.am-local-logo').textContent(),'LAB')
 assert.equal(await first.locator('.ms-account-title').textContent(),'自定义教工')
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
 await field.fill('NOPE');await page.evaluate(()=>window.brandWriteFail=true);await dialog.getByRole('button',{name:'保存来源标识'}).click();await dialog.getByText('邮箱已变化或无权修改，未保存').waitFor()
 assert.equal(await dialog.locator('.am-local-logo').textContent(),'LAB')
 await page.evaluate(()=>window.brandWriteFail=false);await dialog.getByRole('button',{name:'关闭邮箱设置'}).click()
 await page.getByRole('button',{name:'刷新数据'}).click();await page.waitForTimeout(200);await first.getByRole('button',{name:'设置'}).click();assert.equal(await field.inputValue(),'LAB')
 await dialog.getByRole('button',{name:'关闭邮箱设置'}).click();await page.getByRole('button',{name:'邮件工作台'}).click()
 await group.getByRole('button',{name:/LAB：lab-0/}).waitFor();assert.ok(await page.locator('.am-source-badge[title="lab-0@example.invalid"] .am-local-logo').first().textContent()==='LAB')
 await page.route('https://fixture.invalid/icon.png',r=>r.fulfill({status:200,contentType:'image/png',body:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/UroAAAAASUVORK5CYII=','base64')}));
 await page.getByRole('button',{name:'邮箱与同步'}).click();await first.getByRole('button',{name:'设置'}).click()
 await dialog.getByLabel('自定义图标图片地址').fill('https://fixture.invalid/icon.png');await dialog.getByRole('button',{name:'保存来源标识'}).click();await dialog.getByText('已保存',{exact:true}).waitFor()
 await dialog.locator('.am-local-logo img').waitFor();await dialog.locator('.am-local-logo img').evaluate(e=>e.decode());assert.equal(await dialog.locator('.am-local-logo img').getAttribute('referrerpolicy'),'no-referrer')
 await dialog.getByRole('button',{name:'关闭邮箱设置'}).click();await page.getByRole('button',{name:'邮件工作台'}).click();await group.getByRole('button',{name:/LAB：lab-0/}).locator('img').waitFor();await page.locator('.am-source-badge[title="lab-0@example.invalid"] img').first().waitFor()
 await page.evaluate(()=>window.renderOwner('synthetic-other'));await page.waitForFunction(()=>document.querySelectorAll('.am-account-shortcuts button').length===1);
 assert.equal(await page.locator('.am-source-badge img').count(),0);await page.evaluate(()=>window.renderOwner('synthetic-owner'));await group.getByRole('button',{name:/LAB：lab-0/}).waitFor()
 assert.deepEqual(errs,[]);await page.screenshot({path:join(out,w+'-collect.png')});results.push({w,top,selected,status,network:req.length});await page.close()
}}finally{await browser.close()}
await writeFile(join(out,'metrics.json'),JSON.stringify(results,null,2));console.log(JSON.stringify(results))
