import {useEffect,useRef,useState} from 'react'
import {supabase} from '../lib/supabase'
import {intakeSchema,intakeTask,parseIntakeRecords} from '../../supabase/functions/_shared/ai-business-intake.mjs'
import './LedgerAiWorkspace.css'
type Kind='paper'|'manuscript'|'topic'|'journal'|'concert'
const kinds:Kind[]=['paper','manuscript','topic','journal','concert']
const read=(file:File)=>new Promise<string>((resolve,reject)=>{
 const reader=new FileReader()
 reader.onerror=()=>reject(Error('图片读取失败'))
 reader.onload=()=>typeof reader.result==='string'?resolve(reader.result.split(',')[1]):reject(Error('图片格式错误'))
 reader.readAsDataURL(file)
})
export default function BusinessAiWorkspace({userId,initialKind,onClose}:{userId:string;initialKind:Kind;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),request=useRef<AbortController|null>(null)
 const [kind,setKind]=useState(initialKind),[input,setInput]=useState(''),[files,setFiles]=useState<File[]>([])
 const [paid,setPaid]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('')
 const [rows,setRows]=useState<Record<string,string|null>[]>([]),[model,setModel]=useState('')
 const schema=intakeSchema(kind)!
 useEffect(()=>{dialog.current?.showModal();return()=>request.current?.abort()},[])
 const clear=()=>{setRows([]);setModel('');setNotice('')}
 const recognize=async()=>{
  if(request.current||(!input.trim()&&!files.length))return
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
   setRows(parseIntakeRecords(kind,JSON.stringify({records:result.records})));setModel(result.model);setNotice('已生成待核对草稿，尚未写入业务记录')
  }catch(e){setNotice(controller.signal.aborted?'请求已停止；远端可能已经调用模型，请勿立即重试':e instanceof Error?e.message:'识别失败')}
  finally{clearTimeout(timer);if(request.current===controller){request.current=null;setBusy(false)}}
 }
 const edit=(index:number,key:string,value:string)=>setRows(old=>old.map((row,i)=>i===index?{...row,[key]:value}:row))
 const copy=async()=>{
  try{if((await supabase.auth.getSession()).data.session?.user.id!==userId)throw Error('账号已切换')
   await navigator.clipboard.writeText(JSON.stringify({kind,records:rows},null,2));setNotice('已复制核对草稿，尚未写入业务记录')
  }catch{setNotice('复制失败或账号已变化')}
 }
 return <dialog ref={dialog} className="ledger-ai-dialog" onCancel={e=>{e.preventDefault();onClose()}}>
  <header><strong>AI 智能录入</strong><button className="btn btn-ghost" onClick={onClose}>关闭</button></header>
  <main><section><h3>原始资料</h3>
   <label>录入类型 <select disabled={busy} value={kind} onChange={e=>{setKind(e.target.value as Kind);clear()}}>{kinds.map(k=><option value={k} key={k}>{intakeSchema(k)?.label}</option>)}</select></label>
   <p><a href="?view=ai-settings" target="_blank" rel="noopener noreferrer">共享 AI 模型与任务线路</a></p>
   <textarea aria-label="原始资料" rows={7} maxLength={50000} disabled={busy} value={input} placeholder="粘贴文字、邮件、订单或相关信息" onChange={e=>{setInput(e.target.value);clear()}}/>
   <label className="ledger-ai-file">截图（最多6张）<input type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy} onChange={e=>{const next=Array.from(e.target.files||[]);if(next.length>6||next.some(f=>!['image/png','image/jpeg','image/webp'].includes(f.type)||!f.size||f.size>3*1024*1024)||next.reduce((n,f)=>n+f.size,0)>6*1024*1024){setNotice('图片最多6张，单张3 MiB，合计6 MiB');e.target.value='';return}setFiles(next);clear()}}/></label>
   <p>{files.length?files.map(f=>f.name).join('、'):'未选择图片'}</p>
   <label><input type="checkbox" checked={paid} disabled={busy} onChange={e=>setPaid(e.target.checked)}/> 允许本次使用已授权的付费模型</label>
   <p><button className="btn btn-primary" disabled={busy||(!input.trim()&&!files.length)} onClick={()=>void recognize()}>{busy?'识别中…':'识别并生成预览'}</button>{busy&&<button className="btn btn-ghost" onClick={()=>request.current?.abort()}>停止</button>}</p>
   <p role="status">{notice}</p>
  </section><section><h3>核对草稿 {model&&<small> · {model}</small>}</h3>
   {!rows.length&&<p>识别后可编辑草稿；不会自动新增或修改业务记录。</p>}
   {rows.map((row,i)=><details key={i} open={i===0}><summary>{row.title||row.name||'待核对记录 '+(i+1)}</summary>{Object.entries(schema.fields).map(([key,label])=><label key={key} style={{display:'block',margin:'8px 0'}}>{label}<textarea rows={2} value={row[key]??''} disabled={busy} onChange={e=>edit(i,key,e.target.value)}/></label>)}{Object.entries(schema.enums).map(([key,choices])=><label key={key} style={{display:'block',margin:'8px 0'}}>{key} <select value={row[key]??'__missing'} disabled={busy} onChange={e=>edit(i,key,e.target.value==='__missing'?'':e.target.value)}><option value="__missing">待核对</option>{Object.entries(choices).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>)}</details>)}
   {!!rows.length&&<button className="btn btn-primary" disabled={busy} onClick={()=>void copy()}>复制核对草稿</button>}
  </section></main>
 </dialog>
}
