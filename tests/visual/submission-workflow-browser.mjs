import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'

const port=process.env.SUBMISSION_AUDIT_PORT||'4298'
const origin='http://127.0.0.1:'+port, api='https://example.supabase.co'
const proof=process.env.SUBMISSION_AUDIT_PROOF
const user={
  id:'11111111-1111-4111-8111-111111111111',aud:'authenticated',role:'authenticated',
  email:'synthetic@example.test',email_confirmed_at:'2026-01-01T00:00:00Z',created_at:'2026-01-01T00:00:00Z',
  app_metadata:{provider:'email',providers:['email']},
  user_metadata:{username:'synthetic',submission_hub_onboarding_version:'luminous-x-guide-v1',submission_hub_ui_mode:'luminous-x',submission_hub_theme_mode:'light'},identities:[{provider:'email'}]
}
const authToken=[
  {alg:'HS256',typ:'JWT'},{sub:user.id,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+3600},
].map(data=>Buffer.from(JSON.stringify(data)).toString('base64url')).join('.')+'.mock'
const headers={'access-control-allow-origin':origin,'access-control-allow-methods':'GET,POST,PUT,PATCH,DELETE,OPTIONS','access-control-allow-headers':'*','content-type':'application/json'}
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',port,'--strictPort'],{
  env:{...process.env,VITE_SUPABASE_URL:api,VITE_SUPABASE_ANON_KEY:'synthetic-only-key'},stdio:'ignore',
})
let browser
try{
  if(proof)await mkdir(proof,{recursive:true})
  for(let i=0;i<60;i++){if(await fetch(origin).then(res=>res.ok).catch(()=>false))break;await new Promise(r=>setTimeout(r,300))}
  browser=await chromium.launch({headless:true,executablePath:process.env.VISUAL_BROWSER_EXECUTABLE||undefined})
  for(const width of [1440,390]){
    const context=await browser.newContext({viewport:{width,height:900},acceptDownloads:true})
    const page=await context.newPage()
    page.setDefaultTimeout(10_000)
    const errors=[];page.on('pageerror',error=>errors.push(error.message))
    page.on('dialog',dialog=>{ console.log(width+' native dialog: '+dialog.message()); void dialog.dismiss() })
    const tables={papers:[],journal_profiles:[],research_topics:[],manuscript_drafts:[]}
    const routes=[]
    let backupLarge=false, failed=false, attemptJournalFailure=false, previewDenied=false, proxyReads=0
    let providerError=false, journalReadFailure=false, catalogAudit=false, failCatalogOffset=-1, pauseCatalogPage=null, initialPaperFailure=true
    const gap=250
    const fixtureImages=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZioAAAAASUVORK5CYII=','base64')
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),verb=req.method(),p=url.pathname
      if(url.origin===origin)return route.continue()
      if(url.origin==='https://fixture-r2.example.test')return route.abort('failed')
      if(url.origin!==api)return route.abort()
      if(verb==='OPTIONS')return route.fulfill({status:204,headers})
      const send=(json,status=200)=>route.fulfill({json,status,headers})
      if(p==='/auth/v1/token')return send({access_token:authToken,refresh_token:'mock',token_type:'bearer',expires_in:3600,user})
      if(p==='/auth/v1/user')return providerError?send({message:'test unavailable'},400):send(user)
      if(p==='/functions/v1/r2-upload'&&verb==='POST'){
        assert.equal(req.postDataJSON().action,'access')
        return send({url:'https://fixture-r2.example.test/manuscript.png',fileName:'附图.png',contentType:'image/png',size:fixtureImages.length})
      }
      if(p==='/functions/v1/r2-upload'&&verb==='GET'){
        assert.equal(url.searchParams.get('action'),'proxy-read')
        proxyReads++
        return previewDenied?send({error:'测试连接暂时不可用'},503):
          route.fulfill({status:200,headers:{...headers,'content-type':'image/png'},body:fixtureImages})
      }
      const name=p.split('/').at(-1)
      if(name==='user_profiles'){
        const profile={id:user.id,username:'synthetic',display_name:'测试投稿账户',author_name:'Fixture Author',avatar_url:null}
        return send(req.headers().accept?.includes('object+json')?profile:[profile])
      }
      if(!Object.hasOwn(tables,name))return send([])
      routes.push({name,verb,owner:url.searchParams.get('user_id'),limit:url.searchParams.get('limit'),offset:url.searchParams.get('offset')})
      assert.equal(req.headers().authorization,'Bearer '+authToken)
      if(verb==='GET'){
        if(initialPaperFailure&&name==='papers')return send({message:'fixture paper archive unavailable'},400)
        if(journalReadFailure&&name==='journal_profiles')return send({message:'fixture cloud unavailable'},503)
        if(catalogAudit&&name==='journal_profiles'&&Number(url.searchParams.get('offset')||0)===failCatalogOffset)return send({message:'fixture page unavailable'},400)
        const id=url.searchParams.get('id')
        if(id){
          const row=tables[name].find(row=>'eq.'+row.id===id)
          return send(req.headers().accept?.includes('object+json')?row||null:row?[row]:[])
        }
        assert.equal(url.searchParams.get('user_id'),'eq.'+user.id)
        const rows=backupLarge&&name==='papers'?[...tables.papers,...Array.from({length:gap+3},(_,i)=>({...tables.papers[0],id:'archived-'+i,title:'合成归档 '+i}))]:tables[name]
        const offset=Number(url.searchParams.get('offset')||'0'),limit=Math.min(catalogAudit?100:1000,Number(url.searchParams.get('limit')||'1000'))
        const body=rows.slice(offset,offset+limit)
        if(catalogAudit&&name==='journal_profiles'&&offset===100&&pauseCatalogPage){
          const hold=pauseCatalogPage;pauseCatalogPage=null;await hold()
          return send({message:'late outdated response'},400)
        }
        if(catalogAudit&&name==='journal_profiles'&&offset>0)return route.fulfill({status:206,headers:{...headers,'content-range':offset+'-'+(offset+body.length-1)+'/'+rows.length},json:body})
        return send(body)
      }
      if(verb==='PATCH'){
        const id=url.searchParams.get('id'), row=tables[name].find(row=>'eq.'+row.id===id)
        Object.assign(row,req.postDataJSON())
        return send([{id:row.id,updated_at:row.updated_at}])
      }
      if(verb==='POST'){
        if(name==='journal_profiles'&&attemptJournalFailure&&!failed){failed=true;return send({message:'模拟备份第二阶段中断'},422)}
        const input=req.postDataJSON()
        const inserted=(Array.isArray(input)?input:[input]).filter(item=>!tables[name].some(row=>row.id===item.id))
        assert.ok(inserted.every(item=>item.user_id===user.id))
        tables[name].push(...inserted)
        return send(inserted.map(row=>({id:row.id})),201)
      }
      return send([])
    })
    await page.goto(origin,{waitUntil:'domcontentloaded',timeout:60_000});await page.locator('#auth-email').waitFor({timeout:30_000})
    const base=await page.evaluate(async()=>(await import('/src/lib/demo-data.ts')).DEMO_PAPERS[0])
    for(let i=0;i<8;i++)tables.papers.push({...base,id:randomUUID(),user_id:user.id,title:'测试稿件 '+i,title_zh:'',lang:'zh',
      submitted_date:'2026-01-02',last_status_date:'2026-01-02',system_status:'Major Revision',status:'revision',
      deadline:'2026-01-01',prev_id:null,reminder_level:'urgent',files:i?[]:[{n:'附图.png',p:'r2-storage://submission-hub/fixture',t:'图件'}],
      timeline:'2026/01/02 Submitted',updated_at:'2026-01-02T10:00:00Z'})
    await page.locator('#auth-email').fill(user.email)
    await page.locator('#auth-password').fill('synthetic-password')
    await page.locator('form button[type=submit]').click()
    const todos=page.getByRole('region',{name:'需处理事项'})
    await page.getByRole('alert').getByText(/未能读取投稿记录/).waitFor()
    assert.equal(await todos.count(),0,'A failed read is not zero manuscripts')
    await page.locator('[data-main-nav-key="stats"]').click()
    const failedStats=page.getByRole('alert').filter({hasText:'未能读取投稿记录'})
    await failedStats.waitFor()
    assert.equal(await page.getByLabel('数量尚未读取').count(),1)
    initialPaperFailure=false
    await failedStats.getByRole('button',{name:'重新读取'}).click()
    await failedStats.waitFor({state:'hidden'})
    await page.locator('[data-main-nav-key="dashboard"]').click()
    await todos.waitFor()
    await page.locator('[data-main-nav-key="dashboard"]').waitFor()
    assert.ok(await page.getByRole('button',{name:'账户菜单',exact:true}).isVisible())
    assert.ok(await page.getByRole('button',{name:'新建投稿',exact:true}).isVisible())
    const filters=page.getByRole('button',{name:/检索筛选/})
    if(width===390){
      const positions=await Promise.all([filters,page.getByRole('button',{name:'新建投稿',exact:true}),page.getByRole('button',{name:'账户菜单',exact:true})].map(button=>button.boundingBox()))
      assert.ok(positions.every(box=>box&&Math.abs(box.y-positions[0].y)<6&&box.x+box.width<=width),JSON.stringify(positions))
    }
    await filters.click()
    const authorFilter=page.getByRole('button',{name:/按作者筛选：/})
    await authorFilter.press('Enter')
    const authorChoices=page.getByRole('group',{name:'作者筛选选项'})
    await authorChoices.getByRole('button',{name:'查看全部记录'}).press('Enter')
    await filters.click()
    if(!await todos.locator('.action-center-list').isVisible())await todos.locator('.action-center-toggle').click()
    assert.equal(await todos.locator('.action-center-item').count(),5)
    await todos.getByRole('button',{name:'查看其余 3 条事项'}).click();assert.equal(await todos.locator('.action-center-item').count(),8)
    if(proof)await page.screenshot({path:path.join(proof,width+'-tasks.png')})
    await todos.getByRole('button',{name:/测试稿件 0/}).click()
    await page.getByRole('button',{name:'原始文本编辑'}).click()
    const raw=page.getByRole('textbox',{name:'时间线原始文本'})
    await raw.fill('2026/05/05 Accepted\n2026/02/07 Major Revision\n仍待核实的旧笔记')
    await raw.press('End');await raw.press('Enter')
    assert.ok((await raw.inputValue()).endsWith('\n'))
    await raw.press('Backspace')
    await page.getByRole('button',{name:'切回可视化编辑'}).click()
    const dates=await page.locator('.timeline-date').allTextContents()
    assert.deepEqual(dates.slice(0,3),['2026/02/07','2026/05/05','未定日期'])
    if(proof)await page.screenshot({path:path.join(proof,width+'-timeline.png')})
    console.log(width+': timeline editing checked')
    await page.locator('.compact-form-footer').getByRole('button',{name:'保存',exact:true}).click()
    await page.locator('.timeline-date').first().waitFor({state:'hidden'})
    assert.equal(tables.papers[0].last_status_date,'2026-05-05')
    assert.equal(tables.papers[0].system_status,'Accepted')
    console.log(width+': timeline saved')
    previewDenied=true
    await page.getByRole('button',{name:'打开附件 附图.png',exact:true}).click()
    const attachment=page.getByRole('dialog',{name:'预览附件 附图.png'})
    await attachment.getByText('测试连接暂时不可用').waitFor()
    previewDenied=false
    await attachment.getByRole('button',{name:'重试预览'}).click()
    await attachment.getByRole('img',{name:'附图.png'}).evaluate(img=>img.decode())
    assert.ok(proxyReads>=2)
    console.log(width+': signed-route fallback checked')
    if(proof)await page.screenshot({path:path.join(proof,width+'-attachment.png')})
    await attachment.getByRole('button',{name:'关闭附件预览'}).click()
    const card=page.locator('.paper-card-v3').filter({has:page.getByRole('button',{name:'打开附件 附图.png',exact:true})})
    await card.click()
    await page.getByRole('button',{name:'移除 附图.png',exact:true}).click()
    await page.locator('.compact-form-footer').getByRole('button',{name:'保存',exact:true}).click()
    await page.locator('.compact-form-footer').waitFor({state:'hidden'})
    assert.equal(tables.papers[0].files,null)
    const menu=async name=>{await page.locator('.header-user-trigger').click();await page.getByRole('menuitem',{name,exact:true}).click()}
    const accountTrigger=page.getByRole('button',{name:'账户菜单',exact:true})
    await accountTrigger.press('Enter')
    assert.equal(await page.getByRole('menuitem',{name:'个人设置',exact:true}).evaluate(n=>n===document.activeElement),true)
    const logout=await page.getByRole('menuitem',{name:'退出登录',exact:true}).boundingBox()
    assert.ok(logout&&logout.y>=0&&logout.y+logout.height<=900,'Logout must remain reachable from a bottom-anchored menu')
    await page.keyboard.press('Escape')
    assert.equal(await accountTrigger.evaluate(n=>n===document.activeElement),true)
    providerError=true
    await menu('个人设置')
    const settings=page.getByRole('dialog',{name:'个人设置'})
    await settings.getByRole('button',{name:'登录与安全',exact:true}).click()
    await settings.getByText('未能读取账户邮箱').waitFor()
    providerError=false
    await settings.getByRole('button',{name:'重新读取登录方式'}).click()
    await settings.getByText(user.email,{exact:true}).waitFor()
    console.log(width+': provider failure and re-read checked')
    if(proof)await page.screenshot({path:path.join(proof,width+'-settings.png')})
    await settings.getByRole('button',{name:'关闭个人设置'}).click()
    backupLarge=true
    const downloadPromise=page.waitForEvent('download')
    await menu('导出记录备份')
    const file=await downloadPromise
    const json=JSON.parse(await readFile(await file.path(),'utf8'))
    assert.equal(json.papers.length,gap+11)
    assert.ok(routes.some(row=>row.name==='papers'&&row.offset===String(gap)))
    backupLarge=false
    const backup={...json,papers:[{...base,id:'source-paper-1',title:'恢复样本新稿',prev_id:null,files:[]}],
      preparation:{journals:[{id:'source-journal-1',name:'恢复样本期刊'}],topics:[],drafts:[]}}
    const chooseFile=async()=>{
      const chooser=page.waitForEvent('filechooser')
      await menu('从备份恢复')
      await (await chooser).setFiles({name:'synthetic-backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))})
    }
    attemptJournalFailure=true
    await chooseFile()
    const restore=page.getByRole('dialog',{name:'核对备份记录'})
    await restore.waitFor()
    const box=await restore.boundingBox()
    assert.ok(Math.abs(box.x+box.width/2-width/2)<4&&box.y>10,'Restore dialog should be centered and clear of page edges')
    assert.equal(tables.papers.length,8,'Selecting a backup does not write it')
    if(proof)await page.screenshot({path:path.join(proof,width+'-restore.png')})
    await restore.getByRole('button',{name:'确认恢复'}).click()
    await restore.getByRole('button',{name:'重试恢复'}).waitFor()
    assert.equal(tables.papers.length,9)
    await restore.getByRole('button',{name:'重试恢复'}).click()
    await page.getByText(/恢复完成：新增投稿 0、期刊 1/).waitFor()
    assert.equal(tables.papers.length,9);assert.equal(tables.journal_profiles.length,1)
    await chooseFile();await restore.getByRole('button',{name:'确认恢复'}).click()
    await page.getByText('这些记录已存在，无需重复恢复。').waitFor()
    assert.equal(tables.papers.length,9);assert.equal(tables.journal_profiles.length,1)
    assert.equal(await page.evaluate(()=>Math.max(0,document.documentElement.scrollWidth-innerWidth)),0)
    // A project may return fewer rows than requested. A denied cloud read
    // must never be presented as an empty journal archive.
    catalogAudit=true
    const template=await page.evaluate(async () => {
      const {deriveAutomaticJournalProfiles}=await import('/src/lib/journal-auto-catalog.ts')
      return deriveAutomaticJournalProfiles([{journal:'Fixture journal',status:'submitted',submitted_date:'2026-01-01'}],[],'11111111-1111-4111-8111-111111111111')[0]
    })
    tables.journal_profiles=Array.from({length:313},(_,i)=>({...template,id:randomUUID(),name:'QA Catalog '+String(i).padStart(3,'0')}))
    for(const p of tables.papers)p.journal='qa CATALOG 312'
    journalReadFailure=true
    await page.locator('[data-main-nav-key="journals"]').click()
    const library=page.getByRole('region',{name:'期刊中心'})
    if(proof){await page.waitForTimeout(1000);await page.screenshot({path:path.join(proof,width+'-catalog-failure.png')})}
    await library.getByRole('alert').waitFor()
    assert.equal(await library.getByText('暂无期刊档案。').count(),0)
    assert.equal(await library.getByLabel('数量尚未读取').count(),1)
    journalReadFailure=false
    await library.getByRole('button',{name:'重新读取'}).click()
    await library.getByText('QA Catalog 312',{exact:true}).first().waitFor()
    assert.equal(tables.journal_profiles.length,313,'Opening the full catalog must not duplicate a journal on a later page')
    const writes=()=>routes.filter(r=>r.name==='journal_profiles'&&r.verb!=='GET').length
    const atSuccess=writes()
    tables.journal_profiles[312]={...tables.journal_profiles[312],name:'QA Catalog updated'}
    for(const p of tables.papers)p.journal='QA CATALOG UPDATED'
    failCatalogOffset=100
    await page.evaluate(()=>{document.activeElement?.blur?.();window.dispatchEvent(new Event('online'))})
    await library.getByRole('alert').getByText(/保留上次读取/).waitFor()
    assert.equal(await library.getByText('QA Catalog 312',{exact:true}).count(),1,'A page-two error keeps the complete previous catalog')
    assert.equal(writes(),atSuccess,'An incomplete read cannot start auto-insert')
    failCatalogOffset=-1
    let release, markPaused
    const didPause=new Promise(r=>markPaused=r)
    const resumed=new Promise(r=>release=r)
    pauseCatalogPage=()=>{markPaused();return resumed}
    await page.evaluate(()=>window.dispatchEvent(new Event('online')))
    await Promise.race([didPause,page.waitForTimeout(4000).then(()=>{throw new Error('Expected a pending second page')})])
    await library.getByRole('button',{name:'重新读取'}).click()
    await library.getByText('QA Catalog updated',{exact:true}).waitFor()
    const late=page.waitForResponse(resp=>resp.url().includes('journal_profiles')&&resp.status()===400)
    release()
    await late
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
    assert.equal(await library.getByRole('alert').count(),0,'A late earlier error must not undo the successful manual retry')
    assert.equal(writes(),atSuccess)
    if(proof)await page.screenshot({path:path.join(proof,width+'-catalog-recovered.png')})
    let start=routes.length
    await page.locator('[data-main-nav-key="preparation"]').click()
    await page.waitForFunction(()=>!document.querySelector('.journal-center-workspace'))
    await page.waitForTimeout(500)
    assert.ok(routes.slice(start).some(r=>r.name==='journal_profiles'&&r.offset==='200'),'Preparation must read later catalog pages, too')
    assert.equal(tables.journal_profiles.length,313)
    start=routes.length
    await page.locator('[data-main-nav-key="dashboard"]').click()
    await page.waitForTimeout(600)
    assert.ok(routes.slice(start).some(r=>r.name==='journal_profiles'&&r.offset==='300'),'Dashboard metadata must include the complete catalog')
    assert.equal(tables.journal_profiles.length,313)
    console.log(width+': 313 journal profiles recovered; 100-row cap; second-page failure kept prior complete view; stale retry ignored; zero duplicate journals')
    assert.deepEqual(errors,[])
    await context.close();console.log(width+': tasks, timeline, private attachment retry, settings and resumable restore')
  }
}finally{await browser?.close();server.kill()}
