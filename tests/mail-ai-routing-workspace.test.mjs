import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import Module from 'node:module'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {build} from 'esbuild'
import {taskPolicy,endpointEligible,AI_TASKS} from '../supabase/functions/_shared/ai-task-policy.mjs'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const require=createRequire(path.join(root,'package.json'))
globalThis.fetch=()=>{throw Error('Real network forbidden in routing fixtures')}
const ids=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333','44444444-4444-4444-4444-444444444444','55555555-5555-5555-5555-555555555555','66666666-6666-6666-6666-666666666666']
const endpoint=(i,extra={})=>({id:ids[i],label:['示例翻译模型','示例视觉模型','示例付费模型','示例未测试','示例未授权','示例备用模型'][i],api_url:'https://model'+i+'.example.invalid/v1/chat/completions',model:'fixture-model-'+i,declared_free:true,allow_paid:false,key_ready:true,last_test_at:'2026-12-20T10:00:00Z',last_test_status:'ok',vision_test_status:null,...extra})
export const endpoints=[endpoint(0,{vision_test_status:'failed'}),endpoint(1,{vision_test_status:'ok'}),endpoint(2,{declared_free:false,allow_paid:true,vision_test_status:'ok'}),endpoint(3,{last_test_status:null}),endpoint(4,{key_ready:false,vision_test_status:'ok'}),endpoint(5)]
export const routeIds=ids.map(id=>'endpoint:'+id)
const [a,b,c,d,e,f]=routeIds
export const inherited={ai_endpoint_id:ids[0],ai_key_ready:true,ai_model:'glm-4.7-flash',ai_enabled:false,ai_task_routes:{mail_translation:null,mail_analysis:null,ledger_text:null,ledger_vision:null}}
export const mixed={...inherited,ai_task_routes:{mail_translation:null,mail_analysis:{routes:[a,f],allowPaid:false},ledger_text:{routes:[],allowPaid:false},ledger_vision:{routes:[a,b,c],allowPaid:false}}}
export async function compile(entry,rules=[]){
 const out=await build({absWorkingDir:root,entryPoints:[entry],write:false,bundle:true,format:'cjs',platform:'node',packages:'external',loader:{'.css':'empty'},jsx:'automatic',define:{'import.meta.env':'{}'},logLevel:'silent',plugins:[{name:'offline-boundary',setup(b){
  for(const [filter,contents] of rules){b.onResolve({filter},args=>({path:args.path,namespace:'fixture'}));b.onLoad({filter,namespace:'fixture'},()=>({contents,loader:'js'}))}
 }}]})
 const fn=path.join(root,'__routing_fixture__.cjs');const m=new Module(fn);m.filename=fn;m.paths=require.resolve.paths('react');m._compile(out.outputFiles[0].text,fn);return m.exports
}
const helpers=await compile('src/components/mailAiRouting.ts')
const {buildRouteOptions,routeState,summarizeTask,candidateState,filterRoutes,changePrimary,appendBackup,reorderRoutes,sameRoutingValue}=helpers
const routes=buildRouteOptions(inherited,endpoints)
const get=id=>routes.find(r=>r.id===id)
test('four policy keys preserve inherited null, disabled empty and invalid old entries',()=>{
 for(const task of AI_TASKS)assert.deepEqual(summarizeTask(inherited,task,routes).policy.routes,[a])
 assert.equal(summarizeTask(mixed,'ledger_text',routes).effective,undefined)
 assert.equal(summarizeTask(mixed,'ledger_text',routes).policy.inherit,false)
 assert.equal(summarizeTask({...inherited,ai_shared_disabled:true},'ledger_vision',routes).policy.inherit,true)
 assert.deepEqual(summarizeTask({...inherited,ai_shared_disabled:true},'ledger_vision',routes).policy.routes,[])
 const old='endpoint:77777777-7777-7777-7777-777777777777'
 const s=summarizeTask({...inherited,ai_task_routes:{ledger_text:{routes:[old,a],allowPaid:false}}},'ledger_text',routes)
 assert.equal(s.indexed[0].id,old);assert.equal(s.indexed[0].state.reason,'模型已移除');assert.equal(s.effective.id,a)
})
test('every endpoint state matches server eligibility, paid consent and vision separately',()=>{
 for(const task of AI_TASKS)for(const fallback of [true,false])for(const allowPaid of [true,false])for(const ep of endpoints){
  const p={fallback,allowPaid};const r=routeState(get('endpoint:'+ep.id),task,p);const backend=endpointEligible(ep,task,p)||endpointEligible(ep,task,p,{consent:true})
  assert.equal(r.kind!=='blocked',backend,JSON.stringify({task,fallback,allowPaid,ep:ep.id,r}))
 }
 assert.equal(routeState(get('glm:glm-4.7-flash'),'ledger_vision',{fallback:false,allowPaid:false}).kind,'blocked')
 assert.equal(routeState(get('glm:glm-4.7-flash'),'ledger_text',{fallback:false,allowPaid:false}).kind,'ready')
 assert.match(routeState(get('glm:glm-4.7-flash'),'ledger_text',{fallback:false,allowPaid:false}).reason,/未测速/)
})
test('failed inherited picture route is explicitly absent; first truly eligible fallback is shown',()=>{
 assert.equal(summarizeTask(inherited,'ledger_vision',routes).effective,undefined)
 assert.equal(summarizeTask(mixed,'ledger_vision',routes).effective.id,b)
 assert.equal(summarizeTask(mixed,'ledger_vision',routes).effective.index,1)
 assert.equal(summarizeTask(mixed,'ledger_vision',routes).unavailableCount,2)
 assert.equal(candidateState(get(a),'ledger_vision','primary').kind,'blocked')
 assert.equal(candidateState(get(b),'ledger_vision','primary').kind,'ready')
 assert.equal(candidateState(get(c),'mail_translation','primary').kind,'blocked')
 assert.equal(candidateState(get(c),'ledger_text','backup').kind,'blocked')
})
test('primary selection creates independent routes, preserves backup and denies implicit paid permission',()=>{
 const before=JSON.stringify(mixed)
 const p=taskPolicy(mixed,'mail_analysis'),i=taskPolicy(inherited,'ledger_text')
 assert.deepEqual(changePrimary('mail_analysis',p,get(b)),{routes:[b,f],allowPaid:false})
 assert.deepEqual(changePrimary('mail_analysis',p,get(f)),{routes:[f,a],allowPaid:false})
 assert.deepEqual(changePrimary('ledger_text',i,get(b)),{routes:[b],allowPaid:false})
 assert.deepEqual(changePrimary('ledger_text',i,get(c)),{routes:[c],allowPaid:false})
 const explicit=changePrimary('ledger_vision',i,get(c),true);assert.deepEqual(explicit,{routes:[c],allowPaid:true})
 const paidTask=taskPolicy({...inherited,ai_task_routes:{ledger_vision:explicit}},'ledger_vision');assert.equal(endpointEligible(get(c).endpoint,'ledger_vision',paidTask),false);assert.equal(endpointEligible(get(c).endpoint,'ledger_vision',paidTask,{consent:true}),true)
 assert.deepEqual(changePrimary('ledger_text',i,get(b),true),{routes:[b],allowPaid:false})
 assert.throws(()=>changePrimary('ledger_vision',i,get(a)))
 assert.throws(()=>changePrimary('mail_translation',i,get(c),true))
 const revoked=buildRouteOptions(inherited,[{...endpoints[2],allow_paid:false}]).find(r=>r.id===c);assert.equal(candidateState(revoked,'ledger_vision','primary').kind,'blocked');assert.throws(()=>changePrimary('ledger_vision',i,revoked,true));assert.match(routeState(revoked,'ledger_vision',{fallback:false,allowPaid:true}).reason,/接口尚未允许付费/)
 const retested=buildRouteOptions(inherited,[{...endpoints[2],vision_test_status:null}]).find(r=>r.id===c);assert.equal(routeState(retested,'ledger_vision',{fallback:false,allowPaid:true}).kind,'blocked')
 assert.deepEqual(appendBackup('ledger_text',i,get(b)),{routes:[a,b],allowPaid:false})
 assert.throws(()=>appendBackup('ledger_text',i,get(a)))
 assert.throws(()=>appendBackup('ledger_text',i,get(c)))
 assert.deepEqual(reorderRoutes(p,0,1),{routes:[f,a],allowPaid:false})
 assert.throws(()=>reorderRoutes(p,0,-1))
 assert.equal(JSON.stringify(mixed),before)
})
test('search/provider/verified ability sorting uses actual model data, never guesses a provider',()=>{
 assert.equal(filterRoutes(routes,'ledger_vision','primary','not-present','','all').length,0)
 assert.equal(filterRoutes(routes,'ledger_vision','primary','',get(b).provider,'available')[0].id,b)
 const eligible=filterRoutes(routes,'ledger_vision','primary','','','available')
 assert.deepEqual(eligible.map(x=>x.id),[b,c])
 assert.equal(filterRoutes(routes,'ledger_vision','primary','','','all')[0].id,b)
 assert.ok(filterRoutes(routes,'ledger_text','backup','','','free').every(x=>x.free))
 assert.equal(sameRoutingValue({b:[a,b],a:null},{a:null,b:[a,b]}),true)
 assert.equal(sameRoutingValue({b:[a,b]}, {b:[b,a]}),false)
})
const W=await compile('src/components/MailAiRoutingWorkspace.tsx')
const h=React.createElement
test('real React task SSR is dense, no select, direct selection and honest unconfigured picture',()=>{
 const html=renderToStaticMarkup(h(W.MailAiRoutingWorkspace,{pref:inherited,options:routes,disabled:false,onUpdate(){throw Error('SSR must not write')},onReload(){},manageModels(){}}))
 assert.equal((html.match(/class="ma-task-row"/g)||[]).length,4)
 assert.equal((html.match(/选择首选模型/g)||[]).length,4)
 assert.doesNotMatch(html,/<select|am-model-preset|am-route-list/)
 const vision=html.split('data-task="ledger_vision"')[1]
 assert.match(vision,/暂无可用视觉模型/);assert.match(vision,/视觉测试未通过/);assert.match(vision,/已配 示例翻译模型/);assert.doesNotMatch(vision,/<strong>示例翻译模型<\/strong>/)
 const mixedHtml=renderToStaticMarkup(h(W.MailAiRoutingWorkspace,{pref:mixed,options:routes,disabled:false,onUpdate(){},onReload(){},manageModels(){}}))
 assert.match(mixedHtml,/已停用/);assert.match(mixedHtml,/示例视觉模型/);assert.match(mixedHtml,/跳过不可用前置/)
 const p={...inherited,ai_task_routes:{ledger_vision:{routes:[c],allowPaid:false}}};const paidHtml=renderToStaticMarkup(h(W.MailAiRoutingWorkspace,{pref:p,options:routes,disabled:false,onUpdate(){},onReload(){},manageModels(){}}));assert.match(paidHtml,/尚未明确允许此任务付费/);assert.match(paidHtml,/账单截图识别允许此任务手动付费/);assert.match(paidHtml,/价格未配置/)
})
test('vision proof is independent and explicit paid permission remains revocable when model is missing',()=>{
 const e={...endpoints[2],last_test_status:null}
 const proof=buildRouteOptions(inherited,[e]).find(r=>r.id===c)
 assert.equal(routeState(proof,'ledger_vision',{fallback:false,allowPaid:true}).kind,'conditional')
 assert.match(routeState(proof,'ledger_text',{fallback:false,allowPaid:true}).reason,/文本尚未测试/)
 assert.equal(endpointEligible(e,'ledger_vision',{fallback:false,allowPaid:true},{consent:false}),false)
 assert.equal(endpointEligible(e,'ledger_vision',{fallback:false,allowPaid:true},{consent:true}),true)
 assert.equal(endpointEligible(e,'ledger_vision',{fallback:true,allowPaid:true},{consent:true}),false)
 const p={...inherited,ai_task_routes:{ledger_vision:{routes:[c],allowPaid:true}}}
 const html=renderToStaticMarkup(h(W.MailAiRoutingWorkspace,{pref:p,options:[],disabled:false,onUpdate(){},onReload(){},manageModels(){}}))
 assert.match(html,/账单截图识别撤销此任务付费许可/)
 assert.doesNotMatch(html,/账单截图识别允许此任务手动付费/)
})
test('real picker SSR has search, provider and capability buttons; blocked/paid state explicit',()=>{
 const html=renderToStaticMarkup(h(W.RoutePicker,{task:'ledger_vision',options:routes,mode:'primary',current:[a],disabled:false,onSelect(){throw Error('SSR must not write')},onClose(){}}))
 assert.match(html,/aria-label="搜索已配置模型"/)
 assert.match(html,/aria-label="提供商筛选"/)
 assert.match(html,/视觉测试未通过/)
 assert.match(html,/确认此任务付费单线/);assert.match(html,/价格未配置，执行时仍需本人确认/)
 assert.doesNotMatch(html,/<select/)
 const backup=renderToStaticMarkup(h(W.RoutePicker,{task:'ledger_text',options:routes,mode:'backup',current:[a],disabled:false,onSelect(){},onClose(){}}))
 assert.match(backup,/已在候选中/);assert.match(backup,/付费线路不能作为自动备用/)
})
test('full real settings SSR keeps library, shared, credential, quota and task sections without default selects',async()=>{
 const C=await compile('src/components/MailPersonalization.tsx',[[/\.\.\/lib\/supabase$/, 'export const supabase={};']])
 const html=renderToStaticMarkup(h(C.default,{userId:'fixture',settings:{...inherited,user_id:'fixture',workspace:{}},busy:false,onUpdate(){throw Error('SSR must not write')},onSaveKey(){},onToast(){},onRefresh(){}}))
 for(const text of ['按业务分配模型','公共方案','共享 AI 模型库','新增自定义 API','公共免费备用顺序与运行参数','分析指令与调用额度','邮件快捷分类'])assert.match(html,new RegExp(text))
 assert.doesNotMatch(html,/<select|<option/)
 const source=fs.readFileSync(path.join(root,'src/components/AcademicMailCenter.tsx'),'utf8')
 assert.match(source,/eq\('ai_task_routes',JSON\.stringify/)
 assert.match(source,/sameRoutingValue\(row\[key as keyof MailSettings\],value\)/)
 assert.match(source,/return false/)
 assert.match(source,/prefSaveLock/)
 assert.match(source,/preferenceRevision===prefSaveSequence.current/)
})

test('verified owner-specific dedicated assignment does not constrain a different Web account',()=>{
 const personalEndpoints=[endpoint(0,{model:'magic-translate-gpt'}),endpoint(1,{model:'deepseek-ai/DeepSeek-V4.1-Flash',last_test_status:'changed',vision_test_status:null}),endpoint(2,{model:'ordinary-model',declared_free:true,allow_paid:false,vision_test_status:'ok'})]
 const own=buildRouteOptions(inherited,personalEndpoints,true),other=buildRouteOptions(inherited,personalEndpoints,false),policy={fallback:false,allowPaid:false}
 assert.deepEqual(filterRoutes(own,'mail_translation','primary','','','all').map(r=>r.id),[a])
 assert.ok(!filterRoutes(own,'ledger_text','primary','','','all').some(r=>r.id===a||r.id===b))
 assert.ok(!filterRoutes(own,'mail_analysis','primary','','','all').some(r=>r.id===a||r.id===b))
 assert.equal(routeState(own.find(r=>r.id===b),'ledger_vision',policy).kind,'blocked')
 assert.match(routeState(own.find(r=>r.id===b),'ledger_vision',policy).reason,/视觉尚未测试/)
 const proven=buildRouteOptions(inherited,[{...personalEndpoints[1],last_test_status:'ok',vision_test_status:'ok'}],true).find(r=>r.id===b)
 assert.equal(routeState(proven,'ledger_vision',policy).kind,'ready')
 assert.equal(routeState(proven,'ledger_text',policy).kind,'blocked')
 assert.equal(routeState(other.find(r=>r.id===c),'mail_translation',policy).kind,'ready')
 assert.ok(filterRoutes(other,'mail_translation','primary','','','all').some(r=>r.kind==='glm'))
 assert.deepEqual(changePrimary('mail_translation',taskPolicy({...inherited,ai_task_routes:{mail_translation:{routes:[c,a],allowPaid:true}}},'mail_translation'),own.find(r=>r.id===a)),{routes:[a],allowPaid:false})
 assert.throws(()=>appendBackup('mail_translation',taskPolicy(inherited,'mail_translation'),own.find(r=>r.id===a)))
 assert.equal(endpointEligible(personalEndpoints[0],'mail_analysis',{...policy,dedicatedModels:true}),false)
 assert.equal(endpointEligible(personalEndpoints[0],'mail_analysis',policy),true)
 assert.equal(endpointEligible(personalEndpoints[2],'mail_translation',{...policy,dedicatedModels:true}),false)
 assert.equal(endpointEligible(personalEndpoints[2],'mail_translation',policy),true)
})
