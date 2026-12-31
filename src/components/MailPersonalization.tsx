import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {AlertCircle,ArrowDown,ArrowUp,Plus,Settings2,Sparkles,Trash2,X} from 'lucide-react'
import {supabase} from '../lib/supabase'
import type {MailToastKind} from './MailToast'
import {normalizeEndpoint,authOf,type AiProtocol,type AiAuth,type ChatTokenField} from '../../supabase/functions/_shared/ai-protocol.mjs'
import {modelAllowedForTask,taskPolicy,type AiTask,type AiTaskPolicy} from '../../supabase/functions/_shared/ai-task-policy.mjs'
import {modelBase} from '../../supabase/functions/_shared/ai-model-catalog.mjs'
import {buildRouteOptions,summarizeTask,type Endpoint,type RouteOption} from './mailAiRouting'
import {CompactChoice,MailAiRoutingWorkspace,RoutePicker} from './MailAiRoutingWorkspace'
export type MailViewKind='all'|'important'|'review_invite'|'pending'|'submission_update'|'spam'
export type MailView={id:string;title:string;kind:MailViewKind}
export type MailSettings={
 user_id:string;workspace:{compact?:boolean;show_statistics?:boolean;views?:MailView[]};
 ai_enabled:boolean;ai_model:string;ai_daily_limit:number;ai_analyze_existing:boolean;ai_started_at?:string|null;
 ai_key_ready:boolean;last_ai_error:string|null;ai_endpoint_id?:string|null;ai_system_prompt?:string;ai_allow_paid?:boolean;ai_glm_platform?:'zai'|'bigmodel';
 ai_failover_enabled?:boolean;ai_route_order?:string[];ai_slow_mode?:boolean;ai_max_wait_seconds?:number;ai_glm_probe_ms?:number|null;ai_glm_probe_times?:Record<string,number>;ai_task_routes?:Partial<Record<AiTask,AiTaskPolicy|null>>;ai_shared_disabled?:boolean
}
const protocolLabels:Record<AiProtocol,string>={chat:'OpenAI Chat Completions',messages:'Anthropic Messages',responses:'OpenAI Responses',gemini:'Gemini GenerateContent'}
const presets=[{label:'OpenAI',url:'https://api.openai.com/v1',protocol:'responses'},{label:'Anthropic',url:'https://api.anthropic.com/v1',protocol:'messages'},{label:'Gemini',url:'https://generativelanguage.googleapis.com/v1beta',protocol:'gemini'},{label:'OpenAI 兼容 / 中转',url:'',protocol:'chat'}] as const
export const DEFAULT_MAIL_VIEWS:MailView[]=[
 {id:'all',title:'全部邮件',kind:'all'},
 {id:'important',title:'重要邮件',kind:'important'},
 {id:'submission',title:'投稿往来',kind:'submission_update'},
 {id:'spam',title:'垃圾邮件备份',kind:'spam'}
]
export const MAIL_VIEW_KINDS:Record<MailViewKind,string>={
 all:'全部邮件',important:'重要邮件',review_invite:'审稿邀请',
 pending:'待答复审稿',submission_update:'投稿往来',spam:'垃圾邮件'
}
const DEFAULT_PROMPT='请概述邮件主题、关键事实与待处理事项，并判断重要性、可能的处理期限及与投稿论文的关联。没有依据的信息不要推测。'
type Props={userId:string;settings:MailSettings|null;busy:boolean;
 onUpdate:(changes:Partial<MailSettings>)=>Promise<boolean>;
 onSaveKey:(key:string)=>Promise<void>;onToast:(kind:MailToastKind,message:string)=>void;onRefresh:()=>Promise<void>}
export default function MailPersonalization({userId,settings,busy,onUpdate,onSaveKey,onToast,onRefresh}:Props){
 const [newTitle,setNewTitle]=useState('')
 const [newKind,setNewKind]=useState<MailViewKind>('review_invite')
 const [apiKey,setApiKey]=useState('')
 const [prompt,setPrompt]=useState(DEFAULT_PROMPT)
 const [endpoints,setEndpoints]=useState<Endpoint[]>([])
 const [editId,setEditId]=useState<string|null>(null)
 const [showApiEditor,setShowApiEditor]=useState(false)
 const [label,setLabel]=useState('')
 const [url,setUrl]=useState('')
 const [model,setModel]=useState('')
 const [protocol,setProtocol]=useState<AiProtocol>('chat')
 const [auth,setAuth]=useState<AiAuth>('bearer')
 const [tokenField,setTokenField]=useState<ChatTokenField>('max_tokens')
 const [free,setFree]=useState(false)
 const [paid,setPaid]=useState(false)
 const [endpointKey,setEndpointKey]=useState('')
 const [testing,setTesting]=useState<string|null>(null)
 const [testResult,setTestResult]=useState('')
 const [localError,setLocalError]=useState('')
 const [saving,setSaving]=useState(false)
 const [catalogSource,setCatalogSource]=useState<string|null>(null)
 const [catalog,setCatalog]=useState<{id:string;label:string}[]>([])
 const [catalogCursor,setCatalogCursor]=useState<string|null>(null)
 const [catalogQuery,setCatalogQuery]=useState('')
 const [newSharedModel,setNewSharedModel]=useState('')
 const [catalogBusy,setCatalogBusy]=useState(false)
 const [catalogNotice,setCatalogNotice]=useState('')
 const [analyzing,setAnalyzing]=useState(false)
 const [sharedPicker,setSharedPicker]=useState(false)
 const [modelScope,setModelScope]=useState<{owner:string,dedicated:boolean}|null>(null)
 const scopeReady=modelScope?.owner===userId
 const dedicatedModels=scopeReady&&modelScope.dedicated
 const [libraryQuery,setLibraryQuery]=useState('')
 const [libraryFilter,setLibraryFilter]=useState<'all'|'text'|'vision'|'pending'>('all')
 const libraryRef=useRef<HTMLElement>(null),librarySearch=useRef<HTMLInputElement>(null),editorRef=useRef<HTMLDetailsElement>(null)
 useEffect(()=>{if(showApiEditor){editorRef.current?.scrollIntoView({block:'nearest'});editorRef.current?.querySelector<HTMLInputElement>('input:not([type=password])')?.focus({preventScroll:true})}},[showApiEditor,editId])
 const endpointLoadSequence=useRef(0)
 const manageModels=()=>{libraryRef.current?.scrollIntoView({block:'start'});librarySearch.current?.focus({preventScroll:true})}
 useEffect(()=>setPrompt(settings?.ai_system_prompt||DEFAULT_PROMPT),[settings?.ai_system_prompt])
 useEffect(()=>{if(localError)onToast('error',localError)},[localError,onToast])
 useEffect(()=>{if(testResult){
   const kind:MailToastKind=testResult.startsWith('连接失败')?'error':
     testResult.startsWith('连接已响应')?'warning':'success'
   onToast(kind,testResult)
 }},[testResult,onToast])
 const reload=useCallback(async()=>{
  const sequence=++endpointLoadSequence.current
  const r=await (supabase.from('mail_ai_endpoints') as any).select('id,label,api_url,model,declared_free,allow_paid,key_ready,last_test_at,last_test_status,last_test_latency_ms,api_protocol,auth_scheme,chat_token_field,config_revision,vision_test_status,credential_source_id').eq('user_id',userId).order('created_at',{ascending:true})
  if(sequence!==endpointLoadSequence.current)return
  if(r.error)setLocalError(r.error.message)
  else setEndpoints((r.data||[]) as Endpoint[])
 },[userId])
 useEffect(()=>{void reload();return()=>{endpointLoadSequence.current++}},[reload])
 // The model assignment contract comes from the authenticated server, never endpoint IDs or a guessed username.
 const loadModelScope=useCallback(async(signal?:AbortSignal)=>{
  try{
   const {data,error}=await supabase.auth.getSession()
   if(error||!data.session?.access_token||data.session.user.id!==userId||signal?.aborted)return
   const r=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/mail-translate',{
    method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'capabilities'}),redirect:'error',signal
   })
   if(!r.ok||signal?.aborted)return
   const v=await r.json()
   if(signal?.aborted)return
   if(v.dedicated_models===true&&v.personal_translate_only===true&&v.translate_only===true)setModelScope({owner:userId,dedicated:true})
   else if(v.dedicated_models===false&&v.personal_translate_only===false&&v.translate_only===false)setModelScope({owner:userId,dedicated:false})
  }catch{/* keep task assignment locked until the authenticated policy is known */}
 },[userId])
 useEffect(()=>{const controller=new AbortController();void loadModelScope(controller.signal);return()=>controller.abort()},[loadModelScope])
 const call=async(action:string,details:Record<string,unknown>={})=>{
  const {data,error}=await supabase.auth.getSession()
  if(error||!data.session?.access_token||data.session.user.id!==userId)throw Error('请先重新登录当前账号')
  const response=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/mail-ai-settings',{
   method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},
   body:JSON.stringify({action,...details})
  })
  const result=await response.json()
  if(!response.ok||result.error)throw Error(result.error||result.message||'操作失败')
  return result
 }
 const views=(settings?.workspace?.views?.length?settings.workspace.views:DEFAULT_MAIL_VIEWS).filter(v=>v&&MAIL_VIEW_KINDS[v.kind])
 const updateViews=(next:MailView[])=>onUpdate({workspace:{...(settings?.workspace||{}),views:next}})
 const updateWorkspace=(fields:Partial<MailSettings['workspace']>)=>onUpdate({workspace:{...(settings?.workspace||{}),...fields}})
 const resetDraft=()=>{setEditId(null);setLabel('');setUrl('');setModel('');setProtocol('chat');setAuth('bearer');setTokenField('max_tokens');setFree(false);setPaid(false);setEndpointKey('');setShowApiEditor(false)}
 const fillGarden=()=>{
  setEditId(null)
  setLabel('MagicZotero GPT 翻译')
  setUrl('https://gpt.magiczotero.top/v1/chat/completions')
  setModel('magic-translate-gpt')
  setProtocol('chat');setAuth('bearer');setTokenField('max_tokens')
  setFree(true)
  setPaid(false)
  setEndpointKey('')
  setShowApiEditor(true)
  setLocalError('')
  setTestResult('')
 }
 const chooseProtocol=(p:AiProtocol)=>{setProtocol(p);setAuth(authOf(p));setTokenField('max_tokens')}
 const choosePreset=(index:string)=>{if(!index)return;const preset=presets[Number(index)];if(!preset)return;setLabel(preset.label);setUrl(preset.url);setModel('');chooseProtocol(preset.protocol);setFree(false);setPaid(false);setEndpointKey('')}
 let requestAddress=''
 try{if(url.trim())requestAddress=normalizeEndpoint(url,protocol,model.trim())}catch{}
 const saveEndpoint=async()=>{
  setLocalError('');setTestResult('')
  let candidate=''
  try{
   if(!label.trim()||!model.trim())throw Error('请填写服务名称与模型 ID')
   candidate=normalizeEndpoint(url,protocol,model.trim())
   authOf(protocol,auth)
   const old=endpoints.find(e=>e.id===editId)
   if(old&&(modelBase(old)!==modelBase({api_url:candidate,api_protocol:protocol,model:model.trim()})||(old.api_protocol||'chat')!==protocol||(old.auth_scheme||'bearer')!==auth)&&!endpointKey.trim())throw Error('服务地址或认证协议已改变，请重新填写 Key 后保存')
  }catch(e){setLocalError(e instanceof Error?e.message:String(e));return}
  setSaving(true)
  try{
   let id=editId,revision:string
   const fields={label:label.trim().slice(0,80),api_url:candidate,model:model.trim().slice(0,128),declared_free:free,allow_paid:free?false:paid,api_protocol:protocol,auth_scheme:auth,chat_token_field:tokenField}
   if(id){const old=endpoints.find(e=>e.id===id);const r=await (supabase.from('mail_ai_endpoints') as any).update({...fields,updated_at:new Date().toISOString()}).eq('id',id).eq('user_id',userId).eq('config_revision',old?.config_revision).select('id,config_revision').maybeSingle();if(r.error)throw r.error;if(!r.data)throw Error('配置已改变，请刷新后编辑');revision=r.data.config_revision}
   else{const r=await (supabase.from('mail_ai_endpoints') as any).insert({user_id:userId,...fields}).select('id,config_revision').single();if(r.error)throw r.error;id=r.data.id;revision=r.data.config_revision;setEditId(id)}
   if(endpointKey.trim())await call('save_endpoint_key',{endpoint_id:id,config_revision:revision,api_key:endpointKey.trim()})
   await reload();await onRefresh();resetDraft()
   setTestResult('模型接口已更新')
  }catch(e){setLocalError(e instanceof Error?e.message:String(e));await reload()}
  finally{setSaving(false)}
 }
 const startEdit=(e:Endpoint)=>{setEditId(e.id);setLabel(e.label);setUrl(e.api_protocol==='gemini'?modelBase(e):e.api_url);setModel(e.model);setProtocol(e.api_protocol||'chat');setAuth(e.auth_scheme||'bearer');setTokenField(e.chat_token_field||'max_tokens');setFree(e.declared_free);setPaid(e.allow_paid);setEndpointKey('');setTestResult('');setLocalError('');setShowApiEditor(true)}
 const test=async(id:string|null,autoDetect=false,modelOverride?:string,vision=false)=>{
  const endpoint=id?endpoints.find(e=>e.id===id):null
  const paidTest=!!endpoint&&!endpoint.declared_free
  if(paidTest&&!confirm('该接口可能产生费用。是否发送一次连接测试？'))return
  setTesting(id||'default');setLocalError('');setTestResult('')
  try{
   const r=await call(id?(vision?'test_vision':'test_endpoint'):'test',id?{endpoint_id:id,allow_paid_test:paidTest}:{auto_detect:autoDetect,model:modelOverride||settings?.ai_model})
   setTestResult((r.ok?'连接成功：':r.reachable?'连接已响应但模型未就绪：':'连接失败：')+
    (r.message||'未知响应')+(r.code?' · 业务码 '+r.code:'')+
    (r.retry_after_seconds?' · 建议 '+r.retry_after_seconds+' 秒后重试':'')+
    (r.latency_ms?' · '+r.latency_ms+'ms':''))
   if(id)await reload()
   await onRefresh()
   // Auto-detection already saved its platform on the server; do not write stale preferences.
  }catch(e){setLocalError(e instanceof Error?e.message:String(e))}
  finally{setTesting(null)}
 }
 const remove=async(id:string)=>{
  if(!confirm('删除这个模型接口？'))return
  setSaving(true)
  try{
   await call('delete_endpoint',{endpoint_id:id,config_revision:endpoints.find(e=>e.id===id)?.config_revision})
   if(editId===id)resetDraft()
   await reload();await onRefresh()
  }catch(e){setLocalError(e instanceof Error?e.message:String(e))}
  finally{setSaving(false)}
 }
 const openCatalog=(id:string)=>{setCatalogSource(id);setCatalog([]);setCatalogCursor(null);setCatalogQuery('');setNewSharedModel('');setCatalogNotice('')}
 const root=endpoints.find(e=>e.id===catalogSource&&!e.credential_source_id&&e.key_ready)
 const discover=async(more=false)=>{
  if(!root||catalogBusy)return
  setCatalogBusy(true);setCatalogNotice('')
  try{
   const r=await call('discover_models',{endpoint_id:root.id,config_revision:root.config_revision,...(more?{cursor:catalogCursor}:{})})
   if(!Array.isArray(r.models))throw Error('未取得模型目录')
   setCatalog(previous=>Array.from(new Map([...(more?previous:[]),...r.models as {id:string;label:string}[]].map(m=>[m.id,m])).values()).slice(0,1000))
   setCatalogCursor(typeof r.next==='string'&&r.next!==catalogCursor?r.next:null)
   setCatalogNotice(r.truncated?'本页模型过多，仅显示前500项，也可手动添加。':'模型目录不代表已通过调用测试或免费。')
  }catch(e){setCatalogNotice(e instanceof Error?e.message:String(e))}
  finally{setCatalogBusy(false)}
 }
 const addShared=async()=>{
  if(!root||catalogBusy||!newSharedModel.trim())return
  setCatalogBusy(true);setCatalogNotice('')
  try{
   await call('add_shared_model',{endpoint_id:root.id,config_revision:root.config_revision,model:newSharedModel.trim(),label:root.label+' · '+newSharedModel.trim()})
   setNewSharedModel('');await reload();await onRefresh();setCatalogNotice('模型已添加，共用原 Key；请单独确认计费并进行文本/视觉测试。')
  }catch(e){setCatalogNotice(e instanceof Error?e.message:String(e))}
  finally{setCatalogBusy(false)}
 }
 const analyzePending=async()=>{
  if(analyzing||busy||!scopeReady)return
  const p=taskPolicy(settings||{},'mail_analysis')
  if(!p.routes.length){setLocalError('请先配置邮件分析任务线路');return}
  const paidRoute=p.allowPaid&&!p.fallback&&p.routes.some(id=>endpoints.some(e=>'endpoint:'+e.id===id&&!e.declared_free&&e.allow_paid))
  if(!confirm('分析当前待处理邮件（最多2封），将使用配置的模型'+(paidRoute?'，可能产生费用':'')+'。是否执行？'))return
  setAnalyzing(true);setLocalError('');setTestResult('')
  try{
   const {data,error}=await supabase.auth.getSession()
   if(error||data.session?.user.id!==userId)throw Error('请先重新登录当前账号')
   const res=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/mail-ai-analyze',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({manual:true,allow_paid:paidRoute}),redirect:'error',signal:AbortSignal.timeout(130000)})
   const r=await res.json()
   if(!res.ok)throw Error(r.error||'分析失败')
   setTestResult('本次完成 '+r.analyzed+' 封，失败 '+r.errors+' 封，模型请求 '+r.attempts+' 次。'+(r.eligibleRoutes===0?' 无可用线路、额度为零或仍处于冷却期。':''))
   await onRefresh()
  }catch(e){setLocalError(e instanceof Error?e.message:String(e))}
  finally{setAnalyzing(false)}
 }
 const availableRoutes=useMemo(()=>buildRouteOptions(settings||{},endpoints,dedicatedModels),[settings,endpoints,dedicatedModels])
 const routeOrder=Array.from(new Set(settings?.ai_route_order??['glm:glm-4.7-flash','glm:glm-4.5-flash'])).slice(0,6)
 const updateOrder=(ids:string[])=>scopeReady&&void onUpdate({ai_route_order:ids.slice(0,6),ai_enabled:false})
 const eligibleCount=routeOrder.filter(id=>{const r=availableRoutes.find(v=>v.id===id);return !!r?.free&&!!r?.keyReady&&modelAllowedForTask(r.model,'ledger_text',dedicatedModels)&&(id.startsWith('glm:')||!!r?.tested)}).length
 const chosen=endpoints.find(e=>e.id===settings?.ai_endpoint_id)
 const paidWarning=!!chosen&&!chosen.declared_free
 const sharedPolicy=summarizeTask({...settings,ai_task_routes:{}},'ledger_text',availableRoutes)
 const updateTask=(task:AiTask,policy:AiTaskPolicy|null)=>!scopeReady?Promise.resolve(false):onUpdate({ai_task_routes:{...settings?.ai_task_routes,[task]:policy},...(task==='mail_analysis'?{ai_enabled:false}:{})})
 const setShared=async(r:RouteOption)=>{
  if(!scopeReady||!modelAllowedForTask(r.model,'ledger_text',dedicatedModels))return
  const change:Partial<MailSettings>={ai_shared_disabled:false,ai_endpoint_id:r.kind==='endpoint'?r.id.slice(9):null,ai_enabled:false,ai_allow_paid:false,ai_failover_enabled:false}
  if(r.kind==='glm')change.ai_model=r.model
  if(await onUpdate(change))setSharedPicker(false)
 }
 const glmVisible=libraryFilter!=='vision'&&(libraryFilter==='all'||(libraryFilter==='text'?availableRoutes.some(r=>r.kind==='glm'&&r.keyReady&&r.tested):availableRoutes.some(r=>r.kind==='glm'&&(!r.keyReady||!r.tested))))&&availableRoutes.some(r=>r.kind==='glm'&&[r.label,r.model,r.provider].join(' ').toLowerCase().includes(libraryQuery.toLowerCase().trim()))
 const filteredEndpoints=endpoints.filter(e=>[e.label,e.model,e.api_url].join(' ').toLowerCase().includes(libraryQuery.toLowerCase().trim())&&(libraryFilter==='all'||(libraryFilter==='text'?e.key_ready&&e.last_test_status==='ok':libraryFilter==='vision'?e.key_ready&&e.vision_test_status==='ok':!e.key_ready||e.last_test_status!=='ok'||e.vision_test_status!=='ok')))
 return <section className="am-personalization mail-settings-shell ms-ai-settings">
  <header className="mail-settings-top"><h3>邮件与 AI 工作台设置</h3></header>
  {!scopeReady&&<p role="status" className="ma-hint">正在确认模型线路 <button type="button" className="ma-text-button" onClick={()=>void loadModelScope()}>重新确认</button></p>}
  <MailAiRoutingWorkspace key={userId} pref={settings||{}} options={availableRoutes} disabled={busy||saving||!!testing||!scopeReady} onUpdate={updateTask} onReload={async()=>{await loadModelScope();await reload();await onRefresh()}} manageModels={manageModels}/>
  <section className="am-personal-section ma-shared" aria-label="公共方案">
   <header className="ma-board-head"><div><h4><Settings2 size={18}/> 公共方案</h4></div></header>
   <div className="ma-shared-summary"><div><span className="ma-summary-label">{settings?.ai_shared_disabled?'已暂停':sharedPolicy.policy.fallback?'免费备用链':'单一模型'}</span><strong>{sharedPolicy.effective?.route?.label||'暂无可用模型'}</strong><small>{sharedPolicy.effective?.state.reason||sharedPolicy.indexed[0]?.state.reason||'未配置公共线路'}{sharedPolicy.backupCount?' · 备用 '+sharedPolicy.backupCount+' 项':''}{sharedPolicy.unavailableCount?' · '+sharedPolicy.unavailableCount+' 项不可用':''}</small></div><button type="button" className="ma-primary" disabled={busy||saving||!scopeReady} aria-expanded={sharedPicker} onClick={()=>setSharedPicker(x=>!x)}>更换公共单线</button><button type="button" className="ma-secondary" disabled={busy||saving||settings?.ai_shared_disabled} onClick={()=>void onUpdate({ai_shared_disabled:true,ai_enabled:false})}>暂停公共方案</button></div>
   {sharedPicker&&<RoutePicker task="ledger_text" mode="shared" options={availableRoutes} current={sharedPolicy.policy.routes} disabled={busy||saving||!scopeReady} onSelect={r=>void setShared(r)} onClose={()=>setSharedPicker(false)} manageModels={manageModels}/>}
   <details className="ma-subsection"><summary>内建 GLM 接口 · {settings?.ai_key_ready?'已授权':'未授权'}</summary>
    <div className="ma-config-row"><CompactChoice label="GLM 平台" value={settings?.ai_glm_platform||'zai'} options={[{value:'bigmodel' as const,label:'智谱 BigModel（中国）'},{value:'zai' as const,label:'Z.AI（国际）'}]} disabled={busy||!!testing} onChange={v=>void onUpdate({ai_glm_platform:v,ai_enabled:false})}/>
    <div className="am-add-form"><label>GLM API Key<input type="password" autoComplete="new-password" value={apiKey} onChange={e=>setApiKey(e.target.value)} placeholder={settings?.ai_key_ready?'Key 已保存，留空不修改':'填写 API Key'}/></label><button type="button" className="ma-primary" disabled={!apiKey.trim()||busy} onClick={()=>void onSaveKey(apiKey.trim()).then(()=>setApiKey('')).catch(()=>{})}>保存 Key</button><button type="button" className="ma-secondary" disabled={!settings?.ai_key_ready||!!testing||busy} onClick={()=>void test(null)}>{testing==='default'?'测试中…':'测试当前平台'}</button><button type="button" className="ma-secondary" disabled={!settings?.ai_key_ready||!!testing||busy} onClick={()=>void test(null,true)}>自动检测官方平台</button></div></div>
   </details>
  </section>
  <section ref={libraryRef} className="am-personal-section ma-library" aria-label="共享 AI 模型库">
   <header className="ma-library-head"><div><h4><Sparkles size={18}/> 共享 AI 模型库</h4></div><button type="button" className="ma-primary" disabled={busy||saving} onClick={()=>{resetDraft();setShowApiEditor(true)}}><Plus size={15}/> 新增接口</button></header>
   <div className="ms-library-toolbar"><label className="ma-search"><input ref={librarySearch} type="search" aria-label="搜索模型库" placeholder="搜索服务、模型 ID 或提供商" value={libraryQuery} onChange={e=>setLibraryQuery(e.target.value)}/></label>
   <div className="ma-filters"><div role="group" aria-label="模型库能力筛选">{(['all','text','vision','pending'] as const).map(x=><button type="button" key={x} aria-pressed={libraryFilter===x} onClick={()=>setLibraryFilter(x)}>{x==='all'?'全部':x==='text'?'文本已验证':x==='vision'?'视觉已验证':'待验证'}</button>)}</div><button type="button" className="ma-secondary" onClick={fillGarden} disabled={busy||saving}>预填 MagicZotero 翻译 API</button></div></div>
   <div className="ma-library-list">
    {glmVisible&&<div className="ma-library-row"><div className="ma-library-name"><strong>{settings?.ai_glm_platform==='bigmodel'?'智谱 BigModel':'Z.AI'} · GLM Flash</strong><small>GLM-4.7 / 4.5 · 内建文字模型</small></div><div className="ma-library-state">{settings?.ai_key_ready?'已授权':'未授权'} · 免费标记<br/>不接收账单图片</div><div className="ma-library-actions">{availableRoutes.filter(r=>r.kind==='glm').map(r=><button type="button" className="ma-secondary" key={r.id} disabled={busy||!!testing||!r.keyReady} onClick={()=>void test(null,false,r.model)}>{r.label} 测速</button>)}</div></div>}
    {filteredEndpoints.map(e=><div key={e.id} className="ma-library-row">
     <div className="ma-library-name"><strong>{e.label}</strong><small>{e.model} · {protocolLabels[e.api_protocol||'chat']}</small><small>{e.credential_source_id?'共享授权：'+(endpoints.find(r=>r.id===e.credential_source_id)?.label||'原服务不可见'):'独立授权'+(endpoints.some(r=>r.credential_source_id===e.id)?' · '+endpoints.filter(r=>r.credential_source_id===e.id).length+' 个关联模型':'')}</small></div>
     <div className="ma-library-state">{e.declared_free?'免费标记':'可能收费'+(e.allow_paid?' · 接口已许可':' · 未许可')} · {e.key_ready?'已授权':'未授权'}<br/>{e.last_test_status==='ok'?'文本已验证':e.last_test_status?'文本未通过':'文本未测试'} · {e.vision_test_status==='ok'?'视觉已验证':e.vision_test_status?'视觉未通过':'视觉未测试'}{e.last_test_latency_ms!=null?' · '+(e.last_test_latency_ms/1000).toFixed(1)+'s':''}</div>
     <div className="ma-library-actions"><button type="button" className="ma-secondary" disabled={busy||saving} onClick={()=>startEdit(e)}>编辑</button>
     <button type="button" className="ma-secondary" disabled={!e.key_ready||!!testing||busy} onClick={()=>void test(e.id)}>{testing===e.id?'测试中…':'文本测试'}</button>
     <button type="button" className="ma-secondary" disabled={!e.key_ready||!!testing||busy} onClick={()=>void test(e.id,false,undefined,true)}>{e.vision_test_status==='ok'?'复测视觉':'视觉测试'}</button>
     {!e.credential_source_id&&<button type="button" className="ma-secondary" disabled={!e.key_ready||busy||saving||catalogBusy} onClick={()=>openCatalog(e.id)}>添加同源模型</button>}
     {e.declared_free&&e.key_ready&&e.last_test_status==='ok'&&<button type="button" className="ma-secondary" disabled={busy||saving||(!settings?.ai_failover_enabled&&!settings?.ai_shared_disabled&&settings?.ai_endpoint_id===e.id)} onClick={()=>void onUpdate({ai_endpoint_id:e.id,ai_shared_disabled:false,ai_enabled:false,ai_allow_paid:false,ai_failover_enabled:false})}>{!settings?.ai_failover_enabled&&!settings?.ai_shared_disabled&&settings?.ai_endpoint_id===e.id?'当前公共线路':'设为公共默认'}</button>}
     <button type="button" className="ma-icon" disabled={busy||saving} onClick={()=>void remove(e.id)} aria-label={e.label+'删除接口'}><Trash2 size={14}/></button></div>
    </div>)}
    {!filteredEndpoints.length&&!glmVisible&&<p className="ma-empty">无匹配模型，请调整搜索或能力筛选。</p>}
   </div>
   {catalogSource&&<div className="ma-subsection">
    <div className="am-section-heading"><strong>共享授权 · {root?.label||'服务已失效'}</strong><button type="button" className="ma-secondary" disabled={catalogBusy} onClick={()=>setCatalogSource(null)}>关闭</button></div>
    {root&&<><div className="am-add-form"><button type="button" className="ma-secondary" disabled={catalogBusy} onClick={()=>void discover()}>{catalogBusy?'处理中…':'获取服务商模型列表'}</button><label>手动填写模型 ID<input value={newSharedModel} onChange={e=>setNewSharedModel(e.target.value)} disabled={catalogBusy} maxLength={128}/></label><button type="button" className="ma-primary" disabled={catalogBusy||!newSharedModel.trim()} onClick={()=>void addShared()}>添加并复用授权</button></div>
    {catalog.length>0&&<><label className="ma-search"><input aria-label="筛选目录模型" value={catalogQuery} onChange={e=>setCatalogQuery(e.target.value)} placeholder="从目录筛选模型"/></label><div className="ma-catalog-results" role="group" aria-label="服务商模型目录">{catalog.filter(m=>!endpoints.some(e=>e.model===m.id&&(e.id===root.id||e.credential_source_id===root.id))&&(m.id+' '+m.label).toLowerCase().includes(catalogQuery.toLowerCase())).slice(0,50).map(m=><button type="button" className="ma-secondary" key={m.id} disabled={catalogBusy} aria-pressed={newSharedModel===m.id} onClick={()=>setNewSharedModel(m.id)}>{m.label===m.id?m.id:m.label+' · '+m.id}</button>)}</div>{catalogCursor&&<button type="button" disabled={catalogBusy||catalog.length>=1000} onClick={()=>void discover(true)}>加载更多</button>}</>}
    </>}{catalogNotice&&<small role="status">{catalogNotice}</small>}
   </div>}
   <details ref={editorRef} className="ma-subsection" open={showApiEditor} onToggle={e=>setShowApiEditor(e.currentTarget.open)}><summary>{editId?'编辑自定义 API':'新增自定义 API'}</summary>
    <div className="ma-config-row">
     {!editId&&<CompactChoice label="服务商预设" value={presets.findIndex(p=>p.label===label&&p.url===url&&p.protocol===protocol)} options={presets.map((p,i)=>({value:i,label:p.label}))} onChange={v=>choosePreset(String(v))}/>}
     <CompactChoice label="接口协议" value={protocol} options={Object.entries(protocolLabels).map(([id,name])=>({value:id as AiProtocol,label:name}))} onChange={chooseProtocol}/>
    </div>
    <div className="am-add-form"><label>服务名称<input value={label} onChange={e=>setLabel(e.target.value)} placeholder="例如：OpenRouter"/></label><label>模型 ID<input value={model} onChange={e=>setModel(e.target.value)} placeholder="例如：provider/model-id"/></label><label className="am-full-field">API Base URL 或完整请求地址<input value={url} onChange={e=>setUrl(e.target.value)} placeholder="https://api.example.com/v1"/><small>{requestAddress?'实际请求：'+requestAddress:'请填写与所选协议匹配的 HTTPS 地址'}</small></label></div>
    <div className="ma-config-row"><CompactChoice label="认证方式" value={auth} options={[{value:'bearer' as AiAuth,label:'Bearer'},...(protocol==='messages'?[{value:'x-api-key' as AiAuth,label:'x-api-key'}]:protocol==='gemini'?[{value:'x-goog-api-key' as AiAuth,label:'x-goog-api-key'}]:[])]} onChange={setAuth}/>{protocol==='chat'&&<CompactChoice label="输出 Token 参数" value={tokenField} options={[{value:'max_tokens' as const,label:'max_tokens'},{value:'max_completion_tokens' as const,label:'max_completion_tokens'}]} onChange={setTokenField}/>}</div>
    <div className="am-add-form"><label>API Key<input type="password" autoComplete="new-password" value={endpointKey} onChange={e=>setEndpointKey(e.target.value)} placeholder={editId?'留空保持原授权':'填写接口授权 Key'}/><small>{endpoints.find(e=>e.id===editId)?.credential_source_id?'输入新 Key 会解除共享，转为独立授权。':'轮换共享 Key 后关联模型需重新测试。'}</small></label></div>
    <label className="ma-check"><input type="checkbox" checked={free} onChange={e=>{setFree(e.target.checked);if(e.target.checked)setPaid(false)}}/> 已确认免费接口（服务商实际计费由用户核对）</label>
    <label className="ma-check"><input type="checkbox" checked={paid&&!free} disabled={free} onChange={e=>setPaid(e.target.checked)}/> 允许付费分析调用（仍需任务及执行授权）</label>
    <small className="ma-hint">与 Android 同步；翻译仅用免费线路。</small>
    <div className="ma-detail-actions"><button type="button" className="ma-primary" disabled={saving||busy||!url||!model||!label} onClick={()=>void saveEndpoint()}>{saving?'保存中…':'保存接口'}</button><button type="button" className="ma-secondary" disabled={saving} onClick={resetDraft}>取消编辑</button></div>
   </details>
  </section>
  <details className="am-personal-section am-advanced-models ma-library">
   <summary>公共免费备用顺序与运行参数</summary>
   <div className="ma-library-list">
    {routeOrder.filter(id=>!availableRoutes.some(r=>r.id===id)).map(id=><div className="ma-library-row" key={id}><div><strong>已移除的模型</strong><small>保留历史配置引用</small></div><button type="button" className="ma-secondary" disabled={busy} onClick={()=>updateOrder(routeOrder.filter(x=>x!==id))}>移除引用</button></div>)}
    {[...availableRoutes].sort((a,b)=>(routeOrder.indexOf(a.id)<0?999:routeOrder.indexOf(a.id))-(routeOrder.indexOf(b.id)<0?999:routeOrder.indexOf(b.id))).map(route=>{const index=routeOrder.indexOf(route.id),active=index>=0;return <div className="ma-library-row" key={route.id}>
      <div className="ma-library-name"><label className="ma-check"><input type="checkbox" checked={active} disabled={busy||!scopeReady||(!active&&(!modelAllowedForTask(route.model,'ledger_text',dedicatedModels)||!route.free||!route.keyReady||(route.kind!=='glm'&&!route.tested)||routeOrder.length>=6))} onChange={e=>updateOrder(e.target.checked?[...routeOrder,route.id]:routeOrder.filter(id=>id!==route.id))}/><strong>{route.label}</strong></label><small>{route.model} · {route.provider}</small></div>
      <div className="ma-library-state">{route.free?'免费标记':'可能收费，不得作为自动备用'} · {!route.keyReady?'尚未授权':route.tested?'已验证/测速':'尚未验证或测速'}{route.latency!=null?' · '+(route.latency/1000).toFixed(1)+'秒':''}</div>
      <div className="ma-library-actions">{active&&<><span>第 {index+1} 位</span><button type="button" className="ma-icon" aria-label={route.label+'上移'} disabled={busy||index===0} onClick={()=>{const x=[...routeOrder];[x[index-1],x[index]]=[x[index],x[index-1]];updateOrder(x)}}><ArrowUp size={14}/></button><button type="button" className="ma-icon" aria-label={route.label+'下移'} disabled={busy||index===routeOrder.length-1} onClick={()=>{const x=[...routeOrder];[x[index+1],x[index]]=[x[index],x[index+1]];updateOrder(x)}}><ArrowDown size={14}/></button></>}
      <button type="button" className="ma-secondary" disabled={busy||!!testing||!route.keyReady} onClick={()=>route.id.startsWith('glm:')?void test(null,false,route.id.slice(4)):void test(route.id.slice(9))}>测速度</button></div>
    </div>})}
   </div>
   <label className="ma-check"><input type="checkbox" checked={!!settings?.ai_failover_enabled} disabled={busy||!scopeReady||eligibleCount===0} onChange={e=>void onUpdate({ai_failover_enabled:e.target.checked,ai_enabled:false})}/> 模型失败时切换到已授权的免费备用模型</label>
   <label className="ma-check"><input type="checkbox" checked={settings?.ai_slow_mode!==false} disabled={busy} onChange={e=>void onUpdate({ai_slow_mode:e.target.checked})}/> 容忍免费接口慢速响应，按最近实测耗时调整等待时间</label>
   <div className="ma-config-row"><CompactChoice label="每次模型请求最长等待" value={settings?.ai_max_wait_seconds??65} disabled={busy} options={[30,45,65,90].map(x=>({value:x,label:x+' 秒'}))} onChange={x=>void onUpdate({ai_max_wait_seconds:x})}/></div>
  </details>
  <details className="am-personal-section am-analysis-settings ma-library">
   <summary>分析指令与调用额度</summary>
   <div className="ma-config-row"><CompactChoice label="分析每日请求额度" value={settings?.ai_daily_limit??20} disabled={busy||analyzing} onChange={v=>void onUpdate({ai_daily_limit:v})} options={[0,5,10,20,30,50].map(n=>({value:n,label:n+' 次'}))}/><button type="button" className="ma-primary" disabled={analyzing||busy||!scopeReady||settings?.ai_daily_limit===0} onClick={()=>void analyzePending()}>{analyzing?'分析中…':'立即分析待处理邮件'}</button></div>
   <label className="am-choice-label">分析系统指令<textarea rows={5} maxLength={6000} value={prompt} onChange={e=>setPrompt(e.target.value)} /></label><div className="ma-detail-actions"><button type="button" className="ma-primary" disabled={!prompt.trim()||busy||prompt===settings?.ai_system_prompt} onClick={()=>void onUpdate({ai_system_prompt:prompt.trim()})}>保存分析指令</button><button type="button" className="ma-secondary" onClick={()=>setPrompt(DEFAULT_PROMPT)}>恢复默认文本</button></div>
   {paidWarning&&<label className="ma-check"><input type="checkbox" checked={!!settings?.ai_allow_paid} disabled={busy} onChange={e=>void onUpdate({ai_allow_paid:e.target.checked,ai_enabled:false})}/> 明确允许公共单一模型进行付费分析调用（不会自动开启后台）</label>}
   {settings?.last_ai_error&&<p className="am-account-error"><AlertCircle size={14}/>{settings.last_ai_error}</p>}
  </details>
  <details className="am-personal-section am-advanced-models ma-library"><summary>邮件快捷分类</summary>
   <div className="am-view-editor">{views.map((v,i)=><div className="am-view-row" key={v.id}>
    <input key={v.id+v.title} aria-label={v.title+'名称'} defaultValue={v.title} onBlur={e=>{const name=e.target.value.trim().slice(0,16);if(name&&name!==v.title)void updateViews(views.map(x=>x.id===v.id?{...x,title:name}:x))}}/>
    <span>{MAIL_VIEW_KINDS[v.kind]}</span><button type="button" aria-label="上移" disabled={busy||i===0} onClick={()=>{const x=[...views];[x[i-1],x[i]]=[x[i],x[i-1]];void updateViews(x)}}><ArrowUp size={15}/></button><button type="button" aria-label="下移" disabled={busy||i===views.length-1} onClick={()=>{const x=[...views];[x[i+1],x[i]]=[x[i],x[i+1]];void updateViews(x)}}><ArrowDown size={15}/></button><button type="button" aria-label="删除" disabled={busy} onClick={()=>void updateViews(views.filter(x=>x.id!==v.id))}><X size={15}/></button>
   </div>)}</div>
   <div className="am-add-form"><label>入口名称<input value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder="例如：审稿邀请"/></label><CompactChoice label="分类类型" value={newKind} options={Object.entries(MAIL_VIEW_KINDS).map(([key,name])=>({value:key as MailViewKind,label:name}))} onChange={setNewKind}/><button type="button" className="ma-primary" disabled={!newTitle.trim()||views.length>=8||busy} onClick={()=>{void updateViews([...views,{id:crypto.randomUUID(),title:newTitle.trim().slice(0,16),kind:newKind}]);setNewTitle('')}}><Plus size={14}/> 添加入口</button></div>
   <label className="ma-check"><input type="checkbox" checked={settings?.workspace?.show_statistics!==false} disabled={busy} onChange={e=>void updateWorkspace({show_statistics:e.target.checked})}/> 显示快捷分类</label><label className="ma-check"><input type="checkbox" checked={!!settings?.workspace?.compact} disabled={busy} onChange={e=>void updateWorkspace({compact:e.target.checked})}/> 紧凑型邮件列表</label>
  </details>
 </section>
}
