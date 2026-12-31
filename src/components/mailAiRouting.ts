import {endpointEligible,modelAllowedForTask,taskPolicy,type AiTask,type AiTaskPolicy} from '../../supabase/functions/_shared/ai-task-policy.mjs'
import type {AiProtocol,AiAuth,ChatTokenField} from '../../supabase/functions/_shared/ai-protocol.mjs'

export type Endpoint={id:string;label:string;api_url:string;model:string;declared_free:boolean;allow_paid:boolean;key_ready:boolean;last_test_at:string|null;last_test_status:string|null;last_test_latency_ms?:number|null;api_protocol?:AiProtocol;auth_scheme?:AiAuth;chat_token_field?:ChatTokenField;config_revision?:string;vision_test_status?:string|null;credential_source_id?:string|null}
type Pref=Parameters<typeof taskPolicy>[0]
export type EffectivePolicy=ReturnType<typeof taskPolicy>
export type RouteOption={id:string;label:string;model:string;provider:string;kind:'glm'|'endpoint';keyReady:boolean;free:boolean;tested:boolean;visionVerified:boolean;latency:number|null;lastTestAt:string|null;endpoint?:Endpoint;dedicatedModels?:boolean}
export const taskLabels:Record<AiTask,string>={mail_translation:'邮件翻译',mail_analysis:'邮件自动分析',ledger_text:'账单文字智能导入',ledger_vision:'账单截图识别'}
export const taskKinds:Record<AiTask,string>={mail_translation:'翻译 · 仅免费',mail_analysis:'文本分析',ledger_text:'文本提取',ledger_vision:'图像识别'}
const knownGlm=['glm-4.7-flash','glm-4.5-flash'] as const
function providerOf(endpoint:Endpoint){
 try{return new URL(endpoint.api_url).hostname||'自定义服务'}catch{return '自定义服务'}
}
export function buildRouteOptions(pref:Pref,endpoints:Endpoint[],dedicatedModels=false):RouteOption[]{
 return [...knownGlm.map(model=>({
  id:'glm:'+model,label:model==='glm-4.7-flash'?'GLM-4.7-Flash':'GLM-4.5-Flash',model,
  dedicatedModels,provider:pref.ai_glm_platform==='bigmodel'?'BigModel':'Z.AI',kind:'glm' as const,
  keyReady:!!pref.ai_key_ready,free:true,tested:!!pref.ai_glm_probe_times?.[model],visionVerified:false,
  latency:pref.ai_glm_probe_times?.[model]??null,lastTestAt:null
 })),...endpoints.map(e=>({id:'endpoint:'+e.id,dedicatedModels,label:e.label,model:e.model,provider:providerOf(e),kind:'endpoint' as const,
  keyReady:e.key_ready,free:e.declared_free,tested:e.last_test_status==='ok',visionVerified:e.vision_test_status==='ok',
  latency:e.last_test_latency_ms??null,lastTestAt:e.last_test_at,endpoint:e}))]
}
export type RouteState={kind:'ready'|'conditional'|'blocked';reason:string}
// Mirrors the *current* server policy. Connectivity != quality on a specific task;
// built-in GLM text is accepted with a key, but never for pictures.
export function routeState(route:RouteOption|undefined,task:AiTask,policy:Pick<EffectivePolicy,'fallback'|'allowPaid'>):RouteState{
 if(!route)return {kind:'blocked',reason:'模型已移除'}
 if(!modelAllowedForTask(route.model,task,route.dedicatedModels===true))return {kind:'blocked',reason:task==='mail_translation'?'本账号仅用 Translate':route.model.toLowerCase()==='magic-translate-gpt'?'本账号翻译专用':'本账号图像识别专用'}
 if(route.kind==='glm'&&task==='ledger_vision')return {kind:'blocked',reason:'内建文字线路，不接收图片'}
 if(!route.keyReady)return {kind:'blocked',reason:'未授权'}
 if(route.kind==='glm'){
  return {kind:'ready',reason:route.tested?'已测速 · 免费标记':'可用 · 未测速'}
 }
 const ep=route.endpoint!
 if(task!=='ledger_vision'&&ep.last_test_status!=='ok')return {kind:'blocked',reason:ep.last_test_status?'文本测试未通过':'文本尚未测试'}
 if(task==='ledger_vision'&&ep.vision_test_status!=='ok')return {kind:'blocked',reason:ep.vision_test_status?'视觉测试未通过':'视觉尚未测试'}
 if(endpointEligible(ep,task,{...policy,dedicatedModels:route.dedicatedModels===true}))return {kind:ep.declared_free?'ready':'conditional',reason:ep.declared_free?(task==='ledger_vision'?'视觉已验证 · 免费标记':'文本连通性已验证 · 免费标记'):'已许可 · 手工分析需确认'}
 if(endpointEligible(ep,task,{...policy,dedicatedModels:route.dedicatedModels===true},{consent:true}))return {kind:'conditional',reason:(task==='ledger_vision'?'视觉已验证 · ':'')+'需本次执行明确授权付费'}
 if(task==='mail_translation'&&!ep.declared_free)return {kind:'blocked',reason:'翻译仅使用免费线路'}
 if(!ep.declared_free&&policy.fallback)return {kind:'blocked',reason:'付费线路不能作为自动备用'}
 if(!ep.declared_free&&!ep.allow_paid)return {kind:'blocked',reason:'接口尚未允许付费'}
 if(!ep.declared_free&&!policy.allowPaid)return {kind:'blocked',reason:'尚未明确允许此任务付费'}
 return {kind:'blocked',reason:'当前任务不允许此线路'}
}
export function summarizeTask(pref:Pref,task:AiTask,options:RouteOption[]){
 const policy=taskPolicy(pref,task)
 const indexed=policy.routes.map((id,index)=>{const route=options.find(r=>r.id===id);return {id,index,route,state:routeState(route,task,policy)}})
 const effective=indexed.find(x=>x.state.kind!=='blocked')
 return {policy,indexed,effective,backupCount:indexed.filter(x=>x.state.kind==='ready'&&x.id!==effective?.id).length,
  unavailableCount:indexed.filter(x=>x.state.kind==='blocked').length}
}
// Candidate eligibility is prospective, not a change of settings or model call.
export function candidateState(route:RouteOption,task:AiTask,mode:'primary'|'backup'|'shared'):RouteState{
 const allowed=routeState(route,task,{fallback:mode==='backup',allowPaid:mode!=='backup'})
 if(allowed.kind==='conditional')return {kind:'conditional',reason:mode==='shared'?'可能收费 · 公共选择不自动授权': '可能收费 · 价格未配置'}
 return allowed
}
export function filterRoutes(routes:RouteOption[],task:AiTask,mode:'primary'|'backup'|'shared',query:string,provider:string,filter:'all'|'available'|'free',current:string[]=[]){
 const needle=query.trim().toLocaleLowerCase()
 return routes.filter(r=>modelAllowedForTask(r.model,task,r.dedicatedModels===true)).filter(r=>(!needle||[r.label,r.model,r.provider].join(' ').toLocaleLowerCase().includes(needle))&&(!provider||r.provider===provider))
  .filter(r=>filter==='all'||(filter==='free'?r.free:candidateState(r,task,mode).kind!=='blocked'))
  .sort((a,b)=>{
   const rank=(r:RouteOption)=>candidateState(r,task,mode).kind==='ready'?0:candidateState(r,task,mode).kind==='conditional'?1:2
   return rank(a)-rank(b)||Number(current.includes(b.id))-Number(current.includes(a.id))||String(b.lastTestAt||'').localeCompare(String(a.lastTestAt||''))||a.label.localeCompare(b.label,'zh-CN')
  })
}
export function changePrimary(task:AiTask,policy:EffectivePolicy,route:RouteOption,confirmedTaskPaid=false):AiTaskPolicy{
 if(candidateState(route,task,'primary').kind==='blocked')throw Error('模型不符合任务当前能力或授权要求')
 if(route.dedicatedModels===true&&task==='mail_translation')return {routes:[route.id],allowPaid:false}
 const old=policy.routes
 // A paid selection is explicitly labelled as single-route replacement in UI.
 const routes=route.free?(old.includes(route.id)?[route.id,...old.filter(x=>x!==route.id)]:[route.id,...old.slice(1)]):[route.id]
 return {routes:[...new Set(routes)].slice(0,6),allowPaid:!route.free&&confirmedTaskPaid&&task!=='mail_translation'&&candidateState(route,task,'primary').kind==='conditional'}
}
export function appendBackup(task:AiTask,policy:EffectivePolicy,route:RouteOption):AiTaskPolicy{
 if(route.dedicatedModels===true&&task==='mail_translation')throw Error('本账号翻译使用专线，无其它备用')
 if(candidateState(route,task,'backup').kind!=='ready'||!route.free||policy.routes.includes(route.id)||policy.routes.length>=6)throw Error('备用必须是未重复的可用免费线路')
 return {routes:[...policy.routes,route.id],allowPaid:false}
}
export function reorderRoutes(policy:EffectivePolicy,index:number,delta:number):AiTaskPolicy{
 const routes=[...policy.routes]
 if(index<0||index>=routes.length||index+delta<0||index+delta>=routes.length)throw Error('顺序无效')
 ;[routes[index],routes[index+delta]]=[routes[index+delta],routes[index]]
 return {routes,allowPaid:false}
}
export function sameRoutingValue(a:unknown,b:unknown):boolean{
 const canonical=(v:unknown):unknown=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,canonical(x)])):v
 return JSON.stringify(canonical(a))===JSON.stringify(canonical(b))
}
