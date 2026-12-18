// Exercise the actual public application against two synthetic auth accounts.
// No real Supabase accounts, credentials or records are created or modified.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const port = process.env.PUBLIC_EDITION_AUDIT_PORT || '4191'
const width = Number(process.env.PUBLIC_EDITION_AUDIT_WIDTH || '1440')
const origin = 'http://127.0.0.1:' + port
const api = 'https://example.supabase.co'
const accounts = ['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222']
const labels = ['PUBLIC_A_ONLY','PUBLIC_B_ONLY']
const metadata = { submission_hub_onboarding_version: 'luminous-x-guide-v1', submission_hub_ui_mode: 'luminous-x', submission_hub_theme_mode: 'light' }
const users = accounts.map((id,i)=>({id,aud:'authenticated',role:'authenticated',email:`public${i}@example.test`,
  created_at:'2026-01-01T00:00:00Z',app_metadata:{provider:'email',providers:['email']},
  user_metadata:{...metadata,username:labels[i]},identities:[]}))
const token = user => [Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url'),
  Buffer.from(JSON.stringify({sub:user.id,aud:'authenticated',role:'authenticated',iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+3600})).toString('base64url'),'mock'].join('.')
const tokens = users.map(token)
const headers = {'access-control-allow-origin':origin,'access-control-allow-methods':'GET,POST,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers':'*','content-type':'application/json'}
const output = process.env.PUBLIC_EDITION_AUDIT_DIR || mkdtempSync(join(tmpdir(),'submission-public-audit-'))
mkdirSync(output,{recursive:true})
const server = spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',port,'--strictPort'],{
  env:{...process.env,VITE_SUPABASE_URL:api,VITE_SUPABASE_ANON_KEY:'synthetic-test-key',VITE_ADMIN_ID:'synthetic-admin'},
  stdio:'ignore',
})
let browser
try {
  let ready=false
  for(let i=0;i<100;i++){
    try { if((await fetch(origin)).ok){ready=true;break} } catch {}
    await new Promise(resolve=>setTimeout(resolve,300))
  }
  assert(ready,'Vite server did not start')
  browser=await chromium.launch({headless:true,...(process.env.VISUAL_BROWSER_EXECUTABLE?{executablePath:process.env.VISUAL_BROWSER_EXECUTABLE}:{})})
  const context=await browser.newContext({viewport:{width,height:900}})
  const page=await context.newPage()
  const requests=[], errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  let records=[]
  let registered=false
  await context.route(api+'/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname
    const method=req.method()
    if(method==='OPTIONS')return route.fulfill({status:204,headers})
    const respond=(body,status=200)=>route.fulfill({status,headers,json:body})
    if(path==='/auth/v1/signup'){
      registered=true
      return respond({user:{...users[0],email:'registration@example.test'},session:null})
    }
    if(path==='/auth/v1/token'){
      const body=req.postDataJSON()
      const i=users.findIndex(user=>user.email===body.email)
      if(i<0)return respond({message:'Unknown test account'},400)
      return respond({access_token:tokens[i],refresh_token:'refresh-'+i,token_type:'bearer',expires_in:3600,user:users[i]})
    }
    const i=tokens.indexOf((req.headers().authorization||'').replace(/^Bearer /,''))
    if(path==='/auth/v1/logout')return route.fulfill({status:204,headers})
    if(path==='/auth/v1/user'&&i>=0)return respond(users[i])
    if(path.startsWith('/rest/v1/')||path.startsWith('/functions/v1/')){
      requests.push({path,method,owner:url.searchParams.get('user_id'),account:i})
      if(i<0)return respond({message:'Guest must not request cloud data'},401)
      const table=path.split('/').at(-1)
      if(table==='user_profiles')return respond([{id:accounts[i],username:labels[i],display_name:labels[i],author_name:null,avatar_url:null,created_at:users[i].created_at}])
      if(['papers','journal_profiles','research_topics','manuscript_drafts','timeline_events'].includes(table)){
        if(method!=='GET')return respond([])
        if(url.searchParams.get('user_id')!==`eq.${accounts[i]}`)return respond({message:'Unscoped academic data query'},403)
        return respond(table==='papers'?[records[i]]:[])
      }
      return respond([])
    }
    return respond({})
  })
  await page.goto(origin)
  await page.getByRole('tab',{name:'注册',exact:true}).click()
  await page.locator('#auth-username').fill('synthetic-registration')
  await page.locator('#auth-email').fill('registration@example.test')
  await page.locator('#auth-password').fill('synthetic-password')
  await page.locator('form button[type=submit]').click()
  await page.waitForFunction(()=>!!document.querySelector('.auth-notice'))
  assert(registered,'registration must still call the real auth flow')
  await page.getByRole('tab',{name:'登录',exact:true}).click()
  assert(await page.getByRole('button',{name:'使用 GitHub 登录'}).isVisible())
  records=await page.evaluate(async({accounts,labels})=>{
    const {DEMO_PAPERS}=await import('/src/lib/demo-data.ts')
    const {createLocalPreparationStore,guestPreparationStore}=await import('/src/lib/local-preparation-store.ts')
    createLocalPreparationStore().upsertJournal({name:'OFFLINE_ONLY_JOURNAL'})
    guestPreparationStore.upsertJournal({name:'GUEST_ONLY_JOURNAL'})
    guestPreparationStore.upsertDraft({title:'GUEST_ONLY_DRAFT'})
    const {createEmptyFigureProject}=await import('/src/lib/figure-composer/types.ts')
    const {saveFigureProject,listFigureProjects,loadFigureProject,countFigureProjectsForDraft,deleteFigureProject}=await import('/src/lib/figure-composer/project.ts')
    const scopes=['offline','guest',...accounts.map(id=>'account:'+id)]
    for(const scope of scopes){
      const project={...createEmptyFigureProject('shared-fixture-draft'),id:'same-fixture-id',name:'FIGURE_'+scope}
      await saveFigureProject(project,[],scope)
    }
    for(const scope of scopes){
      const projects=await listFigureProjects(undefined,scope)
      if(projects.length!==1||projects[0].name!=='FIGURE_'+scope)throw Error('figure project list crossed scopes')
      const project=await loadFigureProject('same-fixture-id',scope)
      if(project?.project.name!=='FIGURE_'+scope||await countFigureProjectsForDraft('shared-fixture-draft',scope)!==1)throw Error('figure read/count crossed scopes')
    }
    await deleteFigureProject('same-fixture-id','guest')
    if(await loadFigureProject('same-fixture-id','guest')!==null||!(await loadFigureProject('same-fixture-id','account:'+accounts[0])))throw Error('figure delete crossed scopes')
    await saveFigureProject({...createEmptyFigureProject(null),id:'guest-figure',name:'GUEST_ONLY_FIGURE'},[],'guest')
    return accounts.map((id,i)=>({...DEMO_PAPERS[0],id,user_id:id,title:labels[i],title_zh:labels[i],files:[],journal:'Example Journal'}))
  },{accounts,labels})
  const clickNav=key=>page.locator(`[data-main-nav-key="${key}"]`).click()
  const privateAbsent=async()=>{
    assert.equal(await page.locator('[data-main-nav-key="admin"],[data-main-nav-key="mail"]').count(),0)
    await page.locator('.header-user-trigger').click()
    assert.equal(await page.getByRole('menuitem',{name:/账单智能识别|共享 AI 模型库/}).count(),0)
    await page.keyboard.press('Escape')
  }
  await page.getByRole('button',{name:/进入游客工作区/}).click()
  await page.locator('.demo-banner').waitFor()
  await privateAbsent()
  await clickNav('journals')
  await page.getByText('GUEST_ONLY_JOURNAL',{exact:true}).first().waitFor()
  assert.equal(await page.getByText('OFFLINE_ONLY_JOURNAL',{exact:true}).count(),0)
  await clickNav('preparation')
  await page.getByRole('button',{name:'打开科研组图工作区'}).waitFor()
  await page.screenshot({path:join(output,'guest-desktop-light.png'),fullPage:true})
  await page.getByRole('button',{name:'打开科研组图工作区'}).click()
  await page.getByText('GUEST_ONLY_FIGURE',{exact:true}).first().waitFor()
  assert.equal(await page.getByText(/FIGURE_account:/).count(),0)
  await clickNav('dashboard')
  assert.equal(requests.length,0,'guest preview must not query cloud academic data')
  await page.locator('.demo-banner button').click()
  const login=async i=>{
    await page.locator('#auth-email').fill(users[i].email)
    await page.locator('#auth-password').fill('synthetic-password')
    await page.locator('form button[type=submit]').click()
    await page.locator('.paper-card-v3 .card-title').filter({hasText:labels[i]}).first().waitFor()
    assert.equal(await page.locator('.demo-banner').count(),0)
    await clickNav('dashboard')
    await page.locator('.paper-card-v3 .card-title').filter({hasText:labels[i]}).first().waitFor()
    assert.equal(await page.getByText(labels[1-i],{exact:true}).count(),0)
    await privateAbsent()
    await clickNav('journals')
    await page.getByText('暂无期刊档案。',{exact:true}).or(page.getByText('Example Journal',{exact:true})).first().waitFor()
    assert.equal(await page.getByText('GUEST_ONLY_JOURNAL',{exact:true}).count(),0)
    await clickNav('preparation')
    await page.getByRole('button',{name:'打开科研组图工作区'}).click()
    await page.getByText('FIGURE_account:'+accounts[i],{exact:true}).first().waitFor()
    assert.equal(await page.getByText('FIGURE_account:'+accounts[1-i],{exact:true}).count(),0)
    assert.equal(await page.getByText('GUEST_ONLY_FIGURE',{exact:true}).count(),0)
  }
  await login(0)
  await clickNav('dashboard')
  await page.locator('.header-user-trigger').click()
  await page.getByRole('menuitem',{name:/退出登录/}).click()
  await page.locator('#auth-email').waitFor()
  await login(1)
  await clickNav('dashboard')
  await page.screenshot({path:join(output,'registered-desktop-light.png'),fullPage:true})
  await page.locator('.header-user-trigger').click()
  await page.getByRole('menuitem',{name:/切换主题/}).click()
  await page.screenshot({path:join(output,'registered-desktop-dark.png'),fullPage:true})
  await page.setViewportSize({width:390,height:844})
  await page.screenshot({path:join(output,'registered-mobile.png'),fullPage:true})
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
  assert(overflow<=2,`mobile page overflows by ${overflow}px`)
  assert.equal(errors.length,0,errors.join(' | '))
  assert(requests.every(request=>request.account>=0),'unauthenticated cloud access detected')
  console.log(`${width}px: public registration, guest workspace, two same-browser accounts and scoped figures: PASS`)
  console.log('Synthetic screenshots:',output)
}finally{
  await browser?.close()
  server.kill()
}
