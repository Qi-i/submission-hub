import {useEffect,useRef,useState} from 'react'
import {supabase} from '../lib/supabase'
import {intakeSchema,intakeTask,parseIntakeRecords} from '../../supabase/functions/_shared/ai-business-intake.mjs'
import {commitReviewedAcademic,reviewedAcademicFields,type AcademicIntakeKind,type ReviewedRow} from '../integrations/reviewedAcademicAi'
import {sendMemoryDraft,type MemoryDraftRequest} from '../lib/memoryDraftHandoff'
import {appendBusinessAiImages} from '../lib/businessAiImages'
import './LedgerAiWorkspace.css'
type Kind=AcademicIntakeKind|'concert'
const kinds:Kind[]=['paper','manuscript','topic','journal']
const read=(file:File)=>new Promise<string>((resolve,reject)=>{
 const reader=new FileReader()
 reader.onerror=()=>reject(Error('图片读取失败'))
 reader.onload=()=>typeof reader.result==='string'?resolve(reader.result.split(',')[1]):reject(Error('图片格式错误'))
 reader.readAsDataURL(file)
})
export default function BusinessAiWorkspace({userId,initialKind,onClose,onCommitted,memoryHandoff}:{userId:string;initialKind:Kind;onClose:()=>void;onCommitted:()=>void;memoryHandoff?:MemoryDraftRequest|null}){
 const dialog=useRef<HTMLDialogElement>(null),request=useRef<AbortController|null>(null)
 const [kind,setKind]=useState(initialKind),[input,setInput]=useState(''),[files,setFiles]=useState<File[]>([])
 const [previews,setPreviews]=useState<string[]>([])
 useEffect(()=>{const urls=files.map(f=>URL.createObjectURL(f));setPreviews(urls);return()=>urls.forEach(url=>URL.revokeObjectURL(url))},[files])
 const [paid,setPaid]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
 const [rows,setRows]=useState<ReviewedRow[]>([]),[model,setModel]=useState('')
 const [identified,setIdentified]=useState<Record<string,string[]>>({})
 const [selected,setSelected]=useState<string[]>([]),[saved,setSaved]=useState<string[]>([]),[pending,setPending]=useState<ReviewedRow[]|null>(null)
 const writing=useRef(false)
 const [memorySent,setMemorySent]=useState(false)
 const [memoryUnconfirmed,setMemoryUnconfirmed]=useState(false)
 const locked=busy||pending!==null||memorySent||memoryUnconfirmed
 const schema=intakeSchema(kind)!
 useEffect(()=>{dialog.current?.showModal();return()=>request.current?.abort()},[])
 const clear=()=>{setRows([]);setIdentified({});setSelected([]);setSaved([]);setModel('');setNotice('')}
 const close=()=>{if(writing.current)return;if(pending&&!window.confirm('写入结果尚未确认。离开后请在业务列表核对，避免重复录入。确定离开？'))return;onClose()}
 const recognize=async()=>{
  if(request.current||writing.current||pending||memorySent||memoryUnconfirmed||(!input.trim()&&!files.length))return
  const controller=new AbortController();request.current=controller
  const timer=setTimeout(()=>controller.abort(),125000)
  setBusy(true);clear();setPaid(false)
  try{
   const {data,error}=await supabase.auth.getSession()
   if(error||data.session?.user.id!==userId)throw Error('请先登录当前账号')
   const images=await Promise.all(files.map(async f=>({mime:f.type,data:await read(f)})))
   const response=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/ledger-ai-recognize',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({kind,text:input,images,allow_paid:paid}),redirect:'error',signal:controller.signal})
   const result=await response.json()
   if((await supabase.auth.getSession()).data.session?.user.id!==userId)throw Error('账号已切换，请重新识别')
   if(controller.signal.aborted)return
   if(!response.ok)throw Error(typeof result.error==='string'?result.error:'识别失败')
   if(result.ok!==true||result.committed!==false||result.kind!==kind||result.task!==intakeTask(kind,images.length>0)||typeof result.model!=='string')throw Error('识别回执不完整')
   const records=parseIntakeRecords(kind,JSON.stringify({records:result.records})).map(values=>({id:crypto.randomUUID(),values}))
   setRows(records);setIdentified(Object.fromEntries(records.map(r=>[r.id,Object.keys(r.values).filter(k=>!!r.values[k])])));setSelected(records.map(r=>r.id));setModel(result.model);setNotice('已生成待核对草稿，尚未写入业务记录')
  }catch(e){setNotice(controller.signal.aborted?'请求已停止；远端可能已经调用模型，请勿立即重试':e instanceof Error?e.message:'识别失败')}
  finally{clearTimeout(timer);if(request.current===controller){request.current=null;setBusy(false)}}
 }
 const edit=(id:string,key:string,value:string|null)=>setRows(old=>old.map(row=>row.id===id?{...row,values:{...row.values,[key]:value}}:row))
 const commit=async()=>{
  if(writing.current||request.current)return
  const batch=pending??rows.filter(r=>selected.includes(r.id)&&!saved.includes(r.id))
  if(!batch.length)return
  if(kind==='concert'){
   if(!memoryHandoff||memorySent||memoryUnconfirmed)return
   writing.current=true;setBusy(true)
   try{if((await supabase.auth.getUser()).data.user?.id!==userId)throw Error('共享 AI 账号已变化');await sendMemoryDraft(memoryHandoff,batch.map(r=>r.values));setMemorySent(true);setSaved(batch.map(r=>r.id));setNotice('演出窗口已接收草稿；请返回该窗口核对并保存，尚未写入档案')}
   catch(e){setMemoryUnconfirmed(true);setNotice(e instanceof Error?e.message:'回传未确认，请返回演出窗口核对')}
   finally{writing.current=false;setBusy(false)}
   return
  }
  if(!pending){try{batch.forEach(r=>reviewedAcademicFields(kind,r.values))}catch(e){setNotice(e instanceof Error?e.message:'请核对字段');return}
   if(!window.confirm('确认新建 '+batch.length+' 条'+schema.label+'？不会更新或删除已有记录。'))return
  }
  writing.current=true;setBusy(true);setPending(batch)
  try{const ids=await commitReviewedAcademic(kind,userId,batch);setSaved(old=>[...old,...ids]);setSelected(old=>old.filter(id=>!ids.includes(id)));setPending(null);setNotice('已确认写入 '+ids.length+' 条，其他设备将通过原有云端同步读取');onCommitted()}
  catch(e){setNotice(e instanceof Error?e.message:'写入未确认，请核对后重试同一批次')}
  finally{writing.current=false;setBusy(false)}
 }
 const copy=async()=>{
  try{if((await supabase.auth.getSession()).data.session?.user.id!==userId)throw Error('账号已切换')
   await navigator.clipboard.writeText(JSON.stringify({kind,records:rows.filter(r=>!saved.includes(r.id)).map(r=>r.values)},null,2));setNotice('已复制核对草稿，尚未写入业务记录')
  }catch{setNotice('复制失败或账号已变化')}
 }
 return <dialog ref={dialog} className="ledger-ai-dialog" onCancel={e=>{e.preventDefault();close()}}>
  <header><strong>AI 智能录入</strong><button className="btn btn-ghost" onClick={close} disabled={busy&&!request.current}>关闭</button></header>
  <main><section><h3>原始资料</h3>
   <label>录入类型 <select disabled={locked||kind==='concert'} value={kind} onChange={e=>{setKind(e.target.value as Kind);setPaid(false);clear()}}>{(kind==='concert'?['concert'] as Kind[]:kinds).map(k=><option value={k} key={k}>{intakeSchema(k)?.label}</option>)}</select></label>
   <p><a href="?view=ai-settings" target="_blank" rel="noopener noreferrer">共享 AI 模型与任务线路</a></p>
   <textarea aria-label="原始资料" rows={7} maxLength={50000} disabled={locked} value={input} placeholder="粘贴文字、邮件、订单或相关信息" onChange={e=>{setInput(e.target.value);setPaid(false);clear()}}/>
   <label className="ledger-ai-file">添加截图（{files.length}/6）<input type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={locked} onChange={e=>{const picked=Array.from(e.currentTarget.files||[]);e.currentTarget.value='';if(!picked.length)return;try{setFiles(appendBusinessAiImages(files,picked));setPaid(false);clear()}catch(error){setNotice(error instanceof Error?error.message:'图片读取失败')}}}/></label>
   {files.length?<div className="ledger-ai-images">{files.map((f,i)=><div key={i+':'+f.name}><img src={previews[i]} alt={f.name} title={f.name}/><button type="button" className="btn btn-ghost btn-sm" disabled={locked} aria-label={'移除 '+f.name} onClick={()=>{setFiles(old=>old.filter((_,index)=>index!==i));setPaid(false);clear()}}>移除</button></div>)}<button type="button" className="btn btn-ghost btn-sm" disabled={locked} onClick={()=>{setFiles([]);setPaid(false);clear()}}>清空图片</button></div>:<p>未选择图片</p>}
   <label><input type="checkbox" checked={paid} disabled={locked} onChange={e=>setPaid(e.target.checked)}/> 允许本次使用已授权的付费模型</label>
   <p><button className="btn btn-primary" disabled={locked||(!input.trim()&&!files.length)} onClick={()=>void recognize()}>{busy?'识别中…':'识别并生成预览'}</button>{busy&&request.current&&<button className="btn btn-ghost" onClick={()=>request.current?.abort()}>停止</button>}</p>
   <p role="status">{notice}</p>
  </section><section><h3>核对草稿 {model&&<small> · {model}</small>}</h3>
   {!rows.length&&<p>识别后可编辑草稿；不会自动新增或修改业务记录。</p>}
   {rows.map((record,i)=>{
    const row=record.values,done=saved.includes(record.id),disabled=locked||done
    const fields=Object.entries(schema.fields)
    const field=([key,label]:[string,string])=>{const date=key==='date'||key==='deadline'||key.endsWith('_date'),time=key==='time';const long=['abstract','outline','notes','note','timeline','followup_log','scope','scope_zh','authors','artists','keywords','methods','data_sources','links','external_links','third_party_links','quartile_zh','subject_tags','selection_tags','indexing','companions','setlist','tags'].includes(key);return <label key={key} className={'business-ai-field'+(long?' business-ai-field-wide':'')}>{label}{long?<textarea rows={3} value={row[key]??''} disabled={disabled} onChange={e=>edit(record.id,key,e.target.value)}/>:<input type={date?'date':time?'time':'text'} value={row[key]??''} disabled={disabled} onChange={e=>edit(record.id,key,e.target.value)}/>}</label>}
    return <article key={record.id} className="business-ai-record">
     <div className="business-ai-record-head"><label><input type="checkbox" checked={selected.includes(record.id)} disabled={disabled} onChange={e=>setSelected(old=>e.target.checked?[...old,record.id]:old.filter(id=>id!==record.id))}/> 核对录入</label>{done&&<small>{kind==='concert'?'已回传':'已保存'}</small>}</div>
     <details open={i===0}><summary>{row.title||row.name||'待核对记录 '+(i+1)}</summary>
      <div className="business-ai-fields">{fields.filter(([key])=>identified[record.id]?.includes(key)||key==='title'||key==='name').map(field)}
      {Object.entries(schema.enums).map(([key,choices])=><label key={key} className="business-ai-field">{({status:'状态',reminder_level:'提醒级别',stage:'写作阶段',priority:'优先级',oa_type:'开放获取',risk_level:'风险标签',category:'演出类型',sourceChannel:'购票渠道'} as Record<string,string>)[key]||key}<select value={row[key]??'__missing'} disabled={disabled} onChange={e=>edit(record.id,key,e.target.value==='__missing'?null:e.target.value)}><option value="__missing">待核对</option>{Object.entries(choices).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>)}</div>
      <details><summary>补充未识别字段</summary><div className="business-ai-fields">{fields.filter(([key])=>!identified[record.id]?.includes(key)&&key!=='title'&&key!=='name').map(field)}</div></details>
     </details></article>
   })}
   {!!rows.length&&<div className="business-ai-actions"><button className="btn btn-primary" disabled={busy||memorySent||memoryUnconfirmed||(!pending&&!selected.some(id=>!saved.includes(id)))} onClick={()=>void commit()}>{kind==='concert'?'回传所选演出草稿':pending?'核对并重试同一批次':'确认录入 '+selected.filter(id=>!saved.includes(id)).length+' 条'}</button><button className="btn btn-ghost" disabled={locked||rows.every(r=>saved.includes(r.id))} onClick={()=>void copy()}>复制核对草稿</button></div>}
  </section></main>
 </dialog>
}
