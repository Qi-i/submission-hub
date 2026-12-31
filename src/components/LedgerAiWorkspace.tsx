import {useEffect,useRef,useState} from 'react'
import {supabase} from '../lib/supabase'
import {ledgerEvidenceId,type LedgerDraftBatch} from '../../supabase/functions/_shared/ai-ledger-draft.mjs'
import {readLedgerDraftRequest,ledgerDraftMessage,isLedgerDraftReceipt} from '../lib/ledgerDraftHandoff'
import {draftMoney, draftKind} from './ledgerAiPresentation'
import './LedgerAiWorkspace.css'

const fileData=(file:File)=>new Promise<string>((resolve,reject)=>{
 const reader=new FileReader()
 reader.onerror=()=>reject(Error('图片读取失败'))
 reader.onload=()=>typeof reader.result==='string'?resolve(reader.result.split(',')[1]):reject(Error('图片格式错误'))
 reader.readAsDataURL(file)
})
export default function LedgerAiWorkspace({userId,onClose}:{userId:string;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null)
 const [text,setText]=useState(''),[files,setFiles]=useState<File[]>([])
 const [allowPaid,setAllowPaid]=useState(false),[busy,setBusy]=useState(false)
 const [batch,setBatch]=useState<LedgerDraftBatch|null>(null),[model,setModel]=useState(''),[notice,setNotice]=useState('')
 const [previews,setPreviews]=useState<string[]>([])
 const [elapsed,setElapsed]=useState<number|null>(null)
 const [attempts,setAttempts]=useState<Array<{model:string;protocol:string;status:string;elapsedMs:number|null;usage:Record<string,number|null>|null}>>([])
 const [handoff]=useState(()=>readLedgerDraftRequest(window.location.search))
 const [handoffState,setHandoffState]=useState<'idle'|'waiting'|'received'>('idle')
 const sending=useRef(false)
 const evidenceRevision=useRef(0)
 const receiptCleanup=useRef<(()=>void)|null>(null)
 useEffect(()=>()=>{evidenceRevision.current++;sending.current=false;receiptCleanup.current?.()},[])
 const inFlight=useRef<AbortController|null>(null)
 useEffect(()=>()=>inFlight.current?.abort(),[])
 useEffect(()=>{dialog.current?.showModal()},[])
 useEffect(()=>{const urls=files.map(file=>URL.createObjectURL(file));setPreviews(urls);return()=>urls.forEach(url=>URL.revokeObjectURL(url))},[files])
 const clearResult=()=>{evidenceRevision.current++;receiptCleanup.current?.();sending.current=false;setHandoffState('idle');setBatch(null);setModel('');setElapsed(null);setAttempts([]);setNotice('')}
 const addFiles=(incoming:File[])=>{
  if(inFlight.current)return
  const combined=[...files,...incoming]
  if(combined.length>6||combined.some(f=>!['image/png','image/jpeg','image/webp'].includes(f.type)||!f.size||f.size>3*1024*1024)||combined.reduce((n,f)=>n+f.size,0)>6*1024*1024){setNotice('支持 PNG、JPEG、WebP；最多6张，单张3 MiB，合计6 MiB');return}
  setFiles(combined);clearResult()
 }
 const recognize=async()=>{
  if(busy||inFlight.current||(!text.trim()&&!files.length))return
  const controller=new AbortController()
  inFlight.current=controller
  const started=performance.now()
  const timeout=setTimeout(()=>controller.abort(),125000)
  setBusy(true);clearResult();setAllowPaid(false)
  try{
   const {data,error}=await supabase.auth.getSession()
   if(error||data.session?.user.id!==userId)throw Error('请先登录当前账号')
   const images=await Promise.all(files.map(async f=>({mime:f.type,data:await fileData(f)})))
   const expectedBatchId=await ledgerEvidenceId(text,images)
   const res=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/ledger-ai-recognize',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({text,images,allow_paid:allowPaid}),redirect:'error',signal:controller.signal})
   const r=await res.json()
   const sessionAfterCall=await supabase.auth.getSession()
   if(sessionAfterCall.error||sessionAfterCall.data.session?.user.id!==userId)throw Error('账号已变化，请重新识别')
   if(controller.signal.aborted)return
   if(Array.isArray(r.attempts))setAttempts(r.attempts.slice(0,6).filter((a:unknown)=>a&&typeof a==='object').map((a:Record<string,unknown>)=>{
    const usage=a.usage&&typeof a.usage==='object'?a.usage as Record<string,unknown>:null
    const count=(n:unknown)=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null
    return {model:String(a.model||'未知').slice(0,128),protocol:String(a.protocol||''),status:String(a.status||'unconfirmed'),elapsedMs:count(a.elapsedMs),usage:usage?Object.fromEntries(['input','output','total','cached','cacheWrite','reasoning'].map(k=>[k,count(usage[k])])):null}
   }))
   if(!res.ok)throw Error(r.error||'识别失败')
   if(r.ok!==true||r.committed!==false||r.task!==(images.length?'ledger_vision':'ledger_text')||typeof r.model!=='string'||r.batch?.format!=='qi-ledger-import'||r.batch.version!==1||r.batch.batchId!==expectedBatchId||!Array.isArray(r.transactions)||!Array.isArray(r.batch.operations)||!r.batch.operations.length||r.batch.operations.length>50||r.batch.operations.length!==r.transactions.length)throw Error('草稿与本次识别证据不一致')
   const ids=r.batch.operations.map((op:unknown)=>op&&typeof op==='object'&&!Array.isArray(op)?(op as Record<string,unknown>).clientId:null)
   if(ids.some((id:unknown)=>typeof id!=='string'||!/^ai-[a-f0-9]{36}(?:-[2-9]|-[1-4][0-9]|-50)?$/.test(id))||new Set(ids).size!==ids.length||new TextEncoder().encode(JSON.stringify(r.batch)).length>145000)throw Error('草稿操作标识或大小无效')
   const current=await supabase.auth.getSession()
   if(current.data.session?.user.id!==userId)throw Error('账号已变化，请重新识别')
   if(controller.signal.aborted)return
   setBatch(r.batch);setModel(String(r.model||''));setNotice('已生成草稿，尚未入账')
  }catch(e){setNotice(controller.signal.aborted?'请求已停止；远端可能已完成调用，请勿立即重复发起付费识别':e instanceof Error?e.message:'识别失败')}
  finally{clearTimeout(timeout);if(inFlight.current===controller){inFlight.current=null;setElapsed(Math.round(performance.now()-started));setBusy(false)}}
 }
 const copy=async()=>{if(!batch)return;const revision=evidenceRevision.current;try{const {data,error}=await supabase.auth.getSession();if(revision!==evidenceRevision.current)return;if(error||data.session?.user.id!==userId){clearResult();setNotice('账号已变化，请重新识别');return}await navigator.clipboard.writeText(JSON.stringify(batch,null,2));if(revision===evidenceRevision.current)setNotice('已复制 v1 草稿，粘贴到 Qi-Ledger、浏览器扩展或 MCP 导入入口')}catch{if(revision===evidenceRevision.current)setNotice('复制失败，请使用下方 JSON 手动复制')}}
 const sendDraft=async()=>{
  if(!handoff||!batch||busy||sending.current||handoffState==='received')return
  const opener=window.opener
  if(!opener||opener.closed){setNotice('原记账窗口不可用，请改用复制草稿');return}
  sending.current=true
  const revision=evidenceRevision.current
  setHandoffState('waiting')
  try{
   const {data,error}=await supabase.auth.getSession()
   if(revision!==evidenceRevision.current)return
   if(error||data.session?.user.id!==userId){clearResult();setNotice('账号已变化，请重新识别');return}
   const listener=(event:MessageEvent)=>{
    if(event.origin!==handoff.origin||event.source!==opener||!isLedgerDraftReceipt(event.data,handoff.request))return
    receiptCleanup.current?.();sending.current=false;setHandoffState('received')
    setNotice('记账窗口已收到草稿；请返回该窗口核对，尚未入账')
   }
   const timer=window.setTimeout(()=>{receiptCleanup.current?.();sending.current=false;setHandoffState('idle');setNotice('未收到回执；请核对记账窗口，不自动重发')},8000)
   receiptCleanup.current=()=>{window.clearTimeout(timer);window.removeEventListener('message',listener);receiptCleanup.current=null}
   window.addEventListener('message',listener)
   opener.postMessage(ledgerDraftMessage(handoff.request,batch),handoff.origin)
  }catch{receiptCleanup.current?.();sending.current=false;setHandoffState('idle');setNotice('草稿回传未完成，请使用复制方式')}
 }
 const hasResult=Boolean(notice||attempts.length||batch||busy)
 const close=()=>{if(!inFlight.current)onClose()}
 return <dialog ref={dialog} className="ledger-ai-dialog" data-stage={hasResult?'review':'input'} aria-label="账单识别" onCancel={e=>{e.preventDefault();close()}}>
  <header><div><h2>账单识别</h2></div><button className="btn btn-ghost" disabled={busy} onClick={close}>关闭</button></header>
  <main>
   <section aria-label="添加订单"><h3>订单内容</h3><textarea aria-label="订单文字" autoFocus value={text} maxLength={50000} disabled={busy} onChange={e=>{setText(e.target.value);clearResult()}} onPaste={e=>{const images=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith('image/'));if(images.length){e.preventDefault();addFiles(images)}}} placeholder="粘贴订单文字、表格内容或直接粘贴截图（Ctrl+V）" rows={5}/>
    <label className="ledger-ai-file" data-disabled={busy}><span>＋ 选择截图</span><small>PNG、JPEG 或 WebP · 最多 6 张</small><input aria-label="选择账单截图" type="file" accept="image/png,image/jpeg,image/webp" multiple disabled={busy} onChange={e=>{addFiles(Array.from(e.target.files||[]));e.target.value=''}}/></label>
    <div className="ledger-ai-images">{files.map((file,i)=><div key={i}><img src={previews[i]} alt={file.name||'账单截图'} loading="lazy" decoding="async"/><button className="btn btn-ghost btn-sm" disabled={busy} onClick={()=>{setFiles(files.filter((_,j)=>i!==j));clearResult()}}>移除</button></div>)}</div>
    <details className="ledger-ai-options"><summary>识别设置</summary><label><input type="checkbox" checked={allowPaid} disabled={busy} onChange={e=>setAllowPaid(e.target.checked)}/> 本次允许已授权的付费线路</label></details>
    {(text.trim()||files.length>0)&&<p>识别将发送所选内容，不自动入账。</p>}
    <button className="btn btn-primary" disabled={busy||(!text.trim()&&!files.length)} onClick={()=>void recognize()}>{busy?'正在识别…':files.length?'识别截图':'识别文字'}</button>
   </section>
   {hasResult&&<section aria-label="识别结果"><h3>待核对草稿 {batch?'· '+batch.operations.length+' 项':''}</h3>
    {notice&&<p role="status">{notice}{elapsed!==null&&' · 本次端到端耗时 '+(elapsed/1000).toFixed(1)+' 秒'}</p>}
    {!!attempts.length&&<details><summary>本次调用明细 · {attempts.length} 条线路</summary>
      {attempts.map((a,i)=><article key={i} className="ledger-ai-attempt"><strong>{a.model}</strong> · <span className="ledger-ai-attempt-status" data-sh-tone={a.status==='success'?'success':a.status==='timeout'||a.status==='incomplete'?'warning':'danger'}>{a.status==='success'?'成功':a.status==='timeout'?'超时':a.status==='incomplete'?'结果不完整':a.status.startsWith('http_')?'HTTP '+a.status.slice(5):'结果未确认'}</span>{a.elapsedMs!==null?' · '+(a.elapsedMs/1000).toFixed(1)+'秒':''}
        <div>{a.usage?Object.entries({input:'输入',output:'输出',total:'服务商总量',cached:'缓存读取',cacheWrite:'缓存写入',reasoning:'推理'}).filter(([k])=>a.usage?.[k]!=null).map(([k,label])=><span key={k}>{label} {a.usage![k]} tokens · </span>):'服务商未返回用量'}</div>
      </article>)}
      <p>费用以服务商账单为准；无用量回执不代表免费。</p>
    </details>}
    {batch&&<><details><summary>批次信息</summary><p>模型：{model} · 批次：{batch.batchId}</p></details><div className="ledger-ai-results">{batch.operations.map(op=><article key={String(op.clientId)}><strong>{String(op.title||'待核对名称')}</strong><span>{draftKind(op.type)} · {draftMoney(op.amountMinor,op.currency)}</span><small>{String(op.note||'')}</small></article>)}</div>
    {handoff&&<><p>只回传草稿，请核对记账窗口账号。</p><button className="btn btn-primary" disabled={handoffState!=='idle'} onClick={()=>void sendDraft()}>{handoffState==='waiting'?'等待回执':handoffState==='received'?'记账窗口已接收':'回传待核对草稿'}</button></>}
    <button className={handoff?"btn btn-ghost":"btn btn-primary"} onClick={()=>void copy()}>复制导入 JSON</button><details><summary>查看结构化草稿</summary><textarea aria-label="草稿 JSON" readOnly rows={8} value={JSON.stringify(batch,null,2)} /></details></>}
    
   </section>}
  </main>
 </dialog>
}
