// Synthetic, offline settings geometry and interaction; no authenticated browser or service calls.
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
const out=process.env.MAIL_FIXTURE_OUT||join(tmpdir(),'mail-settings-compact-output')
await mkdir(out,{recursive:true})
const renderer=`
import './tests/fixtures/mail-desk-render.tsx'
window.fixtureSettingsCalls=[]
window.fetch=async(input,init)=>{
 const path=String(input),data=JSON.parse(String(init?.body||'{}'))
 window.fixtureSettingsCalls.push({path,data})
 if(path.endsWith('/mail-cloud-collector'))return Response.json({checked:1,processed:0,folders:2})
 throw Error('Unexpected synthetic request')
}
`
await build({stdin:{contents:renderer,resolveDir:resolve('.')},outfile:join(out,'fixture.js'),bundle:true,jsx:'automatic',logLevel:'silent',target:'es2020',define:{'import.meta.env.VITE_SUPABASE_URL':'"fixture:"','import.meta.env.BASE_URL':'"/"','process.env.NODE_ENV':'"production"'},loader:{'.woff':'dataurl','.woff2':'dataurl','.png':'dataurl','.svg':'dataurl'},plugins:[{name:'in-memory-mail-service',setup(b){b.onResolve({filter:/lib\/supabase$/},()=>({path:resolve('tests/fixtures/mail-workspace-service.mjs')}))}}]})
const css=await readFile(join(out,'fixture.css'),'utf8'),js=await readFile(join(out,'fixture.js'),'utf8')
const browser=await chromium.launch({headless:true,executablePath:process.env.MAIL_TEST_CHROMIUM,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND']})
const receipts=[]
const targetedWidths=(process.env.MAIL_SETTINGS_WIDTHS||'').split(',').filter(Boolean).map(Number)
try{
 for(const [w,h,theme,large] of [[2048,1085,'light',false],[1440,900,'light',false],[390,844,'dark',false],[320,740,'dark',true]]){
  if(targetedWidths.length&&!targetedWidths.includes(w))continue
  const page=await browser.newPage({viewport:{width:w,height:h},deviceScaleFactor:1})
  page.setDefaultTimeout(8000)
  const requests=[],errors=[]
  await page.route('**/*',r=>{requests.push(r.request().url());return r.abort()})
  page.on('pageerror',e=>errors.push(String(e)))
  await page.setContent(`<!doctype html><html lang="zh-CN" data-ui="luminous-x" data-theme="${theme}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><body><div id="fixture"></div></body></html>`)
  await page.addStyleTag({content:css+(large?'html{font-size:135%!important}':'')})
  await page.addScriptTag({content:js})
  await page.locator('.am-message').first().waitFor()
  const inbox=await page.locator('.am-command-header').evaluate(e=>({height:e.getBoundingClientRect().height,tabs:e.querySelectorAll('.am-tabs > button').length,overflow:document.documentElement.scrollWidth-innerWidth}))
  assert.equal(inbox.tabs,3)
  assert.equal(inbox.overflow,0)
  assert.ok(inbox.height>=30)
  await page.getByRole('button',{name:'邮箱与同步',exact:true}).click()
  const account=page.locator('.ms-account').first();await account.waitFor()
  const measure=()=>page.evaluate(()=>{
   const r=e=>{const {x,y,width,height,bottom,right}=e.getBoundingClientRect();return {x,y,w:width,h:height,bottom,right}}
   const rows=[...document.querySelectorAll('.ms-account, .ma-task-row')].map(r)
   const controls=[...document.querySelectorAll('.ms-account .ms-control, .ma-task-actions > button')].map(r)
   const shell=document.querySelector('.mail-settings-shell')
   const header=document.querySelector('.am-command-header')
   const board=document.querySelector('.ma-board')
   const styles=board?getComputedStyle(board,'::before').content:null
   return {rows,controls,shell:r(shell),banner:r(header),styles,overflow:document.documentElement.scrollWidth-innerWidth,headerControls:[...header.querySelectorAll('nav button')].map(r)}
  })
  const accounts=await measure()
  assert.equal(accounts.rows.length,6)
  assert.ok(accounts.banner.h>=30 && accounts.shell.y>=accounts.banner.bottom-1,'accounts obscured by workbench header')
  assert.equal(accounts.overflow,0,`account overflow at ${w}`)
  assert.ok(accounts.controls.every(r=>Math.abs(r.h-accounts.controls[0].h)<1 && r.x>=accounts.shell.x-1 && r.right<=accounts.shell.right+1),`account buttons height and clipping at ${w}`)
  if(w>=1440){assert.ok(accounts.rows.every(r=>r.h<84),`tall desktop row at ${w}`);assert.ok(accounts.controls.filter(r=>r.y<accounts.rows[0].bottom).every(r=>Math.abs(r.y-accounts.controls[0].y)<1))}
  await page.screenshot({path:join(out,`${w}-accounts.png`),animations:'disabled'})
  if(w===2048){
   await account.getByRole('button',{name:'设置',exact:true}).click()
   await page.getByRole('dialog',{name:'邮箱详情与设置'}).waitFor()
   await page.getByRole('button',{name:'关闭邮箱设置'}).click()
   await page.getByRole('button',{name:'添加邮箱',exact:true}).click()
   await page.getByRole('dialog',{name:'添加邮箱'}).waitFor()
   await page.getByRole('button',{name:'关闭添加邮箱'}).click()
   const before=await page.evaluate(()=>window.fixtureSettingsCalls.length)
   await page.getByRole('button',{name:'Microsoft 授权'}).click()
   await page.getByRole('dialog',{name:'邮箱详情与设置'}).waitFor()
   await page.getByRole('button',{name:'关闭邮箱设置'}).click()
   assert.equal(await page.evaluate(()=>window.fixtureSettingsCalls.length),before)
   await account.getByRole('button',{name:'重连并收取'}).click()
   await page.waitForFunction(()=>window.fixtureSettingsCalls.length===1)
   assert.deepEqual(await page.evaluate(()=>window.fixtureSettingsCalls[0].data),{account_id:'box-0'})
  }
  await page.getByRole('button',{name:'自定义与 AI',exact:true}).click()
  await page.locator('.ma-board').waitFor()
  const ai=await measure()
  assert.equal(ai.rows.length,4)
  assert.ok(ai.banner.h>=30 && ai.shell.y>=ai.banner.bottom-1,'AI settings obscured by workbench header')
  assert.equal(ai.overflow,0,`AI overflow at ${w}`)
  assert.ok(Math.abs(ai.shell.w-accounts.shell.w)<1,`different settings widths at ${w}`)
  assert.equal(ai.styles,'none')
  assert.ok(ai.controls.every(r=>Math.abs(r.h-accounts.controls[0].h)<1 && r.x>=ai.shell.x-1 && r.right<=ai.shell.right+1),`AI actions unequal or clipped at ${w}`)
  if(w>=1440)assert.ok(ai.rows.every(r=>r.h<70),`tall AI task row at ${w}`)
  await page.screenshot({path:join(out,`${w}-ai.png`),animations:'disabled'})
  if(w===2048){
   await page.getByRole('button',{name:/邮件翻译选择首选模型/}).click()
   await page.locator('.ma-picker').waitFor()
   assert.equal(await page.evaluate(()=>window.fixtureSettingsCalls.length),1)
   assert.equal(await page.locator('.ms-library-toolbar [type=search]').count(),1)
   await page.getByRole('button',{name:'新增接口'}).click()
   assert.equal(await page.locator('details[open] input[type=password]').count(),1)
  }
  assert.deepEqual(requests,[])
  assert.deepEqual(errors,[])
  await page.getByRole('button',{name:'邮件工作台',exact:true}).click()
  await page.locator('.am-message').first().waitFor()
  receipts.push({w,theme,large,inbox,accounts,ai})
  await page.close()
 }
}finally{await browser.close()}
await writeFile(join(out,'metrics.json'),JSON.stringify(receipts,null,2))
console.log(JSON.stringify(receipts.map(r=>({w:r.w,account:r.accounts.rows[0].h,ai:r.ai.rows[0].h,control:r.ai.controls[0].h,shell:r.ai.shell.w,banner:r.ai.banner.h,overflows:[r.accounts.overflow,r.ai.overflow]}))))
