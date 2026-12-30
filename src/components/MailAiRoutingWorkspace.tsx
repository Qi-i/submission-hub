import {useEffect,useId,useMemo,useRef,useState} from 'react'
import {ArrowDown,ArrowUp,Check,ChevronDown,Image,Mail,MessageSquare,ReceiptText,Search,Settings2,X} from 'lucide-react'
import {AI_TASKS,taskPolicy,type AiTask,type AiTaskPolicy} from '../../supabase/functions/_shared/ai-task-policy.mjs'
import {appendBackup,candidateState,changePrimary,filterRoutes,reorderRoutes,routeState,sameRoutingValue,summarizeTask,taskKinds,taskLabels,type RouteOption} from './mailAiRouting'
import './MailAiRoutingWorkspace.css'
type Pref=Parameters<typeof taskPolicy>[0]
const icons={mail_translation:Mail,mail_analysis:MessageSquare,ledger_text:ReceiptText,ledger_vision:Image}
export function CompactChoice<T extends string|number>({label,value,options,onChange,disabled=false}:{label:string;value:T;options:readonly {value:T;label:string}[];onChange:(v:T)=>void;disabled?:boolean}){
 return <fieldset className="ma-choices"><legend>{label}</legend><div role="group" aria-label={label}>{options.map(o=><button key={String(o.value)} type="button" aria-pressed={value===o.value} disabled={disabled} onClick={()=>onChange(o.value)}>{o.label}</button>)}</div></fieldset>
}
export function RoutePicker({task,options,mode,current,onSelect,onClose,disabled,manageModels}:{task:AiTask;options:RouteOption[];mode:'primary'|'backup'|'shared';current:string[];onSelect:(r:RouteOption,confirmedTaskPaid?:boolean)=>void;onClose:()=>void;disabled:boolean;manageModels?:()=>void}){
 const [query,setQuery]=useState(''),[provider,setProvider]=useState(''),[filter,setFilter]=useState<'all'|'available'|'free'>('all')
 const id=useId(),search=useRef<HTMLInputElement>(null)
 useEffect(()=>{search.current?.focus()},[])
 const providers=useMemo(()=>[...new Set(options.map(r=>r.provider))].sort(),[options])
 const list=filterRoutes(options,task,mode,query,provider,filter,current)
 return <section className="ma-picker" role="region" aria-labelledby={id} onKeyDown={e=>{if(e.key==='Escape'&&!disabled){e.stopPropagation();onClose()}}}>
  <header><div><strong id={id}>{mode==='backup'?'添加免费备用':mode==='shared'?'选择公共单线模型':'指定此任务首选'}</strong><small>{mode==='backup'?'只有可用且未重复的免费线路能作为备用。':mode==='shared'?'选中即切换为公共单线；原备用顺序保留。':'替换已配置首选，保留其余备用；已在备用中的选项移到第一位。'}</small></div><button type="button" aria-label="关闭模型选择" className="ma-icon" onClick={onClose} disabled={disabled}><X size={18}/></button></header>
  <label className="ma-search"><Search size={17}/><input ref={search} type="search" placeholder="搜索模型或供应商" aria-label="搜索已配置模型" value={query} onChange={e=>setQuery(e.target.value)}/></label>
  <div className="ma-filters"><div role="group" aria-label="能力与计费筛选">{(['all','available','free'] as const).map(x=><button type="button" aria-pressed={filter===x} key={x} onClick={()=>setFilter(x)}>{x==='all'?'全部':x==='available'?'符合当前能力':'免费标记'}</button>)}</div></div>
  <div className="ma-provider-filter"><small>供应商{providers.length>3?' · 横向滑动查看更多':''}</small><div className="ma-provider-track" role="group" aria-label="提供商筛选"><button type="button" aria-pressed={!provider} onClick={()=>setProvider('')}>所有</button>{providers.map(x=><button type="button" aria-pressed={provider===x} key={x} title={x} onClick={()=>setProvider(x)}>{x}</button>)}</div></div>
  {mode==='primary'&&task!=='mail_translation'&&list.some(r=>candidateState(r,task,mode).kind==='conditional')&&<p className="ma-paid-disclosure">{task==='mail_analysis'?'确认付费单线仅授权邮件分析，替换原备用；价格未配置，手工分析仍需确认，本次不启用后台。':'确认付费单线仅授权此任务，替换原备用；价格未配置，执行时仍需本人确认，不开启后台自动调用。'}</p>}
  <small className="ma-list-hint">{list.length} 个候选{list.length>4?' · 列表可纵向滚动':''}</small>
  <div className="ma-options" role="group" aria-label="模型候选">
   {list.map(r=>{const state=candidateState(r,task,mode),duplicate=mode==='backup'&&current.includes(r.id),full=mode==='backup'&&current.length>=6
    return <div className="ma-option-row" key={r.id} data-option-state={state.kind}>
     <span className="ma-option-name"><strong>{r.label}{current[0]===r.id?' · 已配置首选':current.includes(r.id)?' · 已配置备用':''}</strong><small>{r.model} · {r.provider}</small></span>
     <span className={'ma-state '+state.kind}>{duplicate?'已在候选中':full?'已达6项':state.reason}</span>
     <span className="ma-price">{r.free?'免费标记':'可能收费'}</span>
     <button type="button" className="ma-select-route ma-secondary" aria-label={'选择 '+r.label+(mode==='backup'?' 为备用':!r.free?(mode==='shared'?' 为公共付费单线（不授权）':' 为单一付费线路并授权本任务'):' 为首选')} disabled={disabled||state.kind==='blocked'||duplicate||full} onClick={()=>onSelect(r,mode==='primary'&&!r.free&&state.kind==='conditional')}>{duplicate?'已添加':state.kind==='blocked'?'不可选':!r.free&&mode!=='backup'?(mode==='shared'?'设公共单线（不授权）':'确认此任务付费单线'):mode==='backup'?'添加备用':'选为首选'}</button>
    </div>})}
   {!list.length&&<div className="ma-empty" role="status">没有匹配的已配置模型。<button type="button" onClick={()=>{setQuery('');setProvider('');setFilter('all')}}>清除筛选</button></div>}
  </div>
  <footer><span>{list.length} / {options.length} 个模型 · 只读取已有验证状态，不发起模型测试。</span>{manageModels&&<button type="button" className="ma-text-button" onClick={manageModels}>管理或验证模型</button>}</footer>
 </section>
}
export function MailAiRoutingWorkspace({pref,options,disabled,onUpdate,onReload,manageModels}:{pref:Pref;options:RouteOption[];disabled:boolean;onUpdate:(task:AiTask,value:AiTaskPolicy|null)=>Promise<boolean>;onReload:()=>Promise<void>;manageModels:()=>void}){
 const [picker,setPicker]=useState<{task:AiTask;mode:'primary'|'backup'}|null>(null),[expanded,setExpanded]=useState<AiTask|null>(null)
 const [pending,setPending]=useState<AiTask|null>(null),[notice,setNotice]=useState(''),[failed,setFailed]=useState<{task:AiTask;policy:AiTaskPolicy|null}|null>(null)
 const lock=useRef(false),mounted=useRef(true),returnFocus=useRef<HTMLButtonElement|null>(null),failedFocus=useRef<HTMLButtonElement|null>(null),uid=useId()
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false}},[])
 const writeBusy=disabled||pending!==null
 const blocked=writeBusy||!!failed
 useEffect(()=>{if(!picker&&!writeBusy){if(failed)failedFocus.current?.focus();else returnFocus.current?.focus()}},[picker,writeBusy,failed])
 const closePicker=()=>{setPicker(null);returnFocus.current?.focus()}
 const openPicker=(task:AiTask,mode:'primary'|'backup',trigger:HTMLButtonElement)=>{returnFocus.current=trigger;setPicker({task,mode});setNotice('')}
 const save=async(task:AiTask,policy:AiTaskPolicy|null,retryDraft=false)=>{
  if(writeBusy||lock.current||failed&&(!retryDraft||failed.task!==task||!sameRoutingValue(failed.policy,policy)))return
  lock.current=true;setPending(task);setNotice('')
  try{
   if(!(await onUpdate(task,policy))){if(mounted.current){setFailed({task,policy});setPicker(null);setNotice('未保存：设置可能已变化，请重新载入后核对草稿。')}return}
   if(mounted.current){setFailed(null);setNotice(taskLabels[task]+' · 已保存');closePicker()}
  }catch{if(mounted.current){setFailed({task,policy});setPicker(null);setNotice('未保存：连接或配置发生变化，请重新载入后核对。')}}
  finally{lock.current=false;if(mounted.current)setPending(null)}
 }
 return <section className="am-personal-section ma-board" aria-labelledby={uid}>
  <header className="ma-board-head"><div><h4 id={uid}><Settings2 size={18}/> 按业务分配模型</h4><p>直接指定首选，备用按需展开。文字测试仅代表连通性；截图需独立视觉验证。更改邮件分析/公共线路将暂停后台，不会调用模型。</p></div><span className="ma-board-count">{AI_TASKS.length} 项业务</span></header>
  <div className="ma-task-list">
   {AI_TASKS.map(task=>{const summary=summarizeTask(pref,task,options),{policy,effective,indexed,backupCount,unavailableCount}=summary,Icon=icons[task],isOpen=picker?.task===task
   const currentPaid=policy.routes.length===1&&!!indexed[0]?.route&&!indexed[0].route!.free
   const paidAvailable=currentPaid&&candidateState(indexed[0].route!,task,'primary').kind==='conditional'
   const paidAction=paidAvailable&&(!policy.allowPaid||policy.fallback)
   return <article key={task} className={'ma-task '+(isOpen?'is-open':'')} data-task={task}>
    <div className="ma-task-row">
     <div className="ma-task-identity"><span className="ma-task-icon"><Icon size={18}/></span><div><strong>{taskLabels[task]}</strong><small>{taskKinds[task]}{task==='mail_analysis'?(pref.ai_enabled?' · 后台已启用':' · 后台已关闭'):''}</small></div></div>
     <div className="ma-task-current"><div><span className={'ma-mode '+(policy.inherit?'inherit':'custom')}>{policy.inherit?'继承公共':policy.routes.length?'独立配置':'已停用'}</span>{effective?<strong>{effective.route?.label||effective.id}</strong>:<strong className="ma-unready">{!policy.routes.length?'未配置模型':task==='ledger_vision'?'暂无可用视觉模型':'暂无可用模型'}</strong>}</div>
      <small>{effective?(effective.route?.model&&effective.route.model!==effective.route.label?effective.route.model+' · ':'')+effective.state.reason.replace('文本连通性已验证','文本已验证'):policy.routes.length?((indexed[0]?.route?.label?'已配 '+indexed[0].route.label+' · ':'')+indexed[0]?.state.reason):policy.inherit?'公共方案未启用':'本任务不会请求模型'}{effective&&effective.index>0?' · 跳过不可用前置':''}{unavailableCount>0&&effective?' · '+unavailableCount+' 项不可用':''}</small>
      {paidAction&&<div className="ma-inline-paid"><button type="button" className="ma-text-button" aria-label={taskLabels[task]+'允许此任务手动付费'} disabled={blocked} onClick={()=>void save(task,changePrimary(task,policy,indexed[0].route!,true))}>确认本任务付费单线</button><small>{policy.inherit?'仅为此任务建立独立配置 · ':''}价格未配置 · {task==='mail_analysis'?'手工分析需确认':'每次执行仍需确认'}</small></div>}
      {!policy.inherit&&policy.allowPaid&&<button type="button" className="ma-text-button ma-revoke" aria-label={taskLabels[task]+'撤销此任务付费许可'} disabled={blocked} onClick={()=>void save(task,{routes:[...policy.routes],allowPaid:false})}>撤销本任务付费许可</button>}
     </div>
     <div className="ma-task-actions"><button type="button" className="ma-primary" aria-label={taskLabels[task]+'选择首选模型'} aria-expanded={isOpen&&picker?.mode==='primary'} disabled={blocked} onClick={e=>isOpen&&picker?.mode==='primary'?closePicker():openPicker(task,'primary',e.currentTarget)}>{pending===task?'保存中…':'选模型'}<ChevronDown size={15}/></button>
      <button type="button" className="ma-secondary" aria-expanded={expanded===task} aria-controls={uid+'-'+task+'-routes'} disabled={blocked} onClick={()=>setExpanded(expanded===task?null:task)}>{backupCount?('备用 '+backupCount):'候选设置'}<ChevronDown size={14}/></button></div>
    </div>
    {expanded===task&&<section className="ma-task-detail" id={uid+'-'+task+'-routes'} aria-label={taskLabels[task]+'有序候选'}>
     <div className="ma-detail-heading"><strong>已配置顺序 · {policy.routes.length}/6</strong><small>实际只尝试符合授权与能力的线路。</small></div>
     {indexed.map(x=><div key={x.id} className="ma-candidate"><span className="ma-order">{x.index+1}</span><div><strong>{x.route?.label||'已移除的模型'}</strong><small>{x.route?.model||'保留的配置引用'} · {x.state.reason}</small></div>{!policy.inherit&&<div className="ma-reorder"><button type="button" className="ma-icon" aria-label={'上移 '+(x.route?.label||'已移除模型')} disabled={blocked||x.index===0} onClick={()=>void save(task,reorderRoutes(policy,x.index,-1))}><ArrowUp size={16}/></button><button type="button" className="ma-icon" aria-label={'下移 '+(x.route?.label||'已移除模型')} disabled={blocked||x.index===indexed.length-1} onClick={()=>void save(task,reorderRoutes(policy,x.index,1))}><ArrowDown size={16}/></button><button type="button" className="ma-icon" aria-label={'移除 '+(x.route?.label||'已移除模型')} disabled={blocked} onClick={()=>void save(task,{routes:policy.routes.filter(id=>id!==x.id),allowPaid:false})}><X size={16}/></button></div>}</div>)}
     <div className="ma-detail-actions">
      {policy.inherit&&<button type="button" className="ma-secondary" disabled={blocked} onClick={()=>void save(task,{routes:[...policy.routes],allowPaid:false})}>复制公共顺序为独立</button>}
      {!policy.inherit&&<button type="button" className="ma-secondary" disabled={blocked||policy.routes.length>=6||currentPaid} onClick={e=>openPicker(task,'backup',e.currentTarget)}>＋ 免费备用</button>}
      {!policy.inherit&&<button type="button" className="ma-secondary" disabled={blocked} onClick={()=>void save(task,null)}>恢复继承</button>}
      {(policy.inherit||policy.routes.length>0)&&<button type="button" className="ma-text-button" disabled={blocked} onClick={()=>void save(task,{routes:[],allowPaid:false})}>停用此任务</button>}
     </div>
     {(policy.allowPaid||paidAvailable)&&!policy.inherit&&task!=='mail_translation'&&<label className="ma-check"><input type="checkbox" checked={policy.allowPaid} disabled={blocked||(!policy.allowPaid&&(!paidAvailable||policy.fallback))} onChange={e=>void save(task,{routes:[...policy.routes],allowPaid:e.target.checked})}/> 明确允许此任务使用付费单线（{task==='mail_analysis'?'手工分析仍需确认，后台保持关闭':'每次执行仍需确认'}）</label>}
     {currentPaid&&<small className="ma-hint">付费线路不能自动备用。选择免费首选后可以继续增加备用模型。</small>}
    </section>}
    {isOpen&&<RoutePicker key={task+picker.mode} task={task} options={options} mode={picker.mode} current={policy.routes} disabled={blocked} onClose={closePicker} manageModels={manageModels} onSelect={(r,consent)=>{try{void save(task,picker.mode==='primary'?changePrimary(task,policy,r,consent===true):appendBackup(task,policy,r))}catch(e){setNotice(e instanceof Error?e.message:'无法更改线路')}}}/>}
   </article>})}
  </div>
  <div className="ma-board-footer"><span><Check size={15}/> 保留原设置；仅明确确认的单一任务可使用付费线路。</span>{notice&&<span role={failed?'alert':'status'} className={failed?'ma-error':'ma-success'}>{notice}</span>}</div>
  {failed&&<div className="ma-failed"><div><strong>保留未保存的草稿 · {taskLabels[failed.task]}</strong><small>{failed.policy===null?'恢复继承':failed.policy.routes.length?failed.policy.routes.map(id=>options.find(r=>r.id===id)?.label||'已移除模型').join(' → '):'停用此任务'}{failed.policy?.allowPaid?' · 明确付费许可':failed.policy?.routes.some(id=>options.find(r=>r.id===id)?.free===false)?' · 付费许可默认关闭':''}</small><small>请先处理此草稿，再编辑其它业务；原配置未被覆盖。</small></div><button ref={failedFocus} type="button" className="ma-secondary" disabled={writeBusy} onClick={()=>void onReload()}>重新载入</button><button type="button" className="ma-primary" disabled={writeBusy} onClick={()=>void save(failed.task,failed.policy,true)}>核对后保存草稿</button><button type="button" className="ma-text-button" disabled={writeBusy} onClick={()=>{setFailed(null);setNotice('')}}>放弃草稿</button></div>}
 </section>
}
