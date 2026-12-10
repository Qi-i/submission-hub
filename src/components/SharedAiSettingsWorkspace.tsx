import {useCallback,useEffect,useRef,useState} from 'react'
import {supabase} from '../lib/supabase'
import MailPersonalization,{type MailSettings} from './MailPersonalization'
import MailToast,{type MailToastKind} from './MailToast'
import './AcademicMailCenter.css'
import './SharedAiSettingsWorkspace.css'

// The same owner-scoped settings rows and Vault-backed function as mail and Android.
// Never fetch unrelated mail messages/accounts just to manage AI.
export default function SharedAiSettingsWorkspace({userId}:{userId:string}){
 const [settings,setSettings]=useState<MailSettings|null>(null)
 const [loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false)
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[warning,setWarning]=useState('')
 const running=useRef(false),epoch=useRef(0),alive=useRef(true)
 const toast=useCallback((kind:MailToastKind,msg:string)=>{
  if(kind==='error')setError(msg);else if(kind==='warning')setWarning(msg);else setNotice(msg)
 },[])
 const owner=useCallback(async()=>{
  const {data,error}=await supabase.auth.getUser()
  if(error||data.user?.id!==userId)throw Error('账号已变化，请重新登录')
 },[userId])
 const read=useCallback(async()=>{
  if(running.current)return
  const seq=++epoch.current
  try{
   await owner()
   const result=await (supabase.from('mail_preferences') as any).select('*').eq('user_id',userId).maybeSingle()
   if(result.error)throw result.error
   if(alive.current&&epoch.current===seq){setSettings(result.data||null);setLoaded(true)}
  }catch(e){if(alive.current&&epoch.current===seq)setError(e instanceof Error?e.message:'共享设置读取失败')}
 },[owner,userId])
 useEffect(()=>{
  alive.current=true;void read()
  const resume=()=>{if(document.visibilityState==='visible'&&!document.activeElement?.matches('input,textarea,select,[contenteditable]'))void read()}
  window.addEventListener('focus',resume);document.addEventListener('visibilitychange',resume)
  return()=>{alive.current=false;epoch.current++;window.removeEventListener('focus',resume);document.removeEventListener('visibilitychange',resume)}
 },[read])
 const save=async(change:Partial<MailSettings>)=>{
  if(running.current||!loaded)return
  running.current=true;epoch.current++;setBusy(true);setError('')
  try{
   await owner()
   let query=(supabase.from('mail_preferences') as any).update(change).eq('user_id',userId)
   if(change.ai_task_routes!==undefined)query=query.eq('ai_task_routes',JSON.stringify(settings?.ai_task_routes||{}))
   const updated=await query.select('*').maybeSingle()
   if(updated.error)throw updated.error
   let row=updated.data
   if(!row){
    if(settings)throw Error('设置已在其他端修改。请重新读取后再保存；本次未覆盖其他端配置。')
    const inserted=await (supabase.from('mail_preferences') as any).insert({user_id:userId,...change}).select('*').single()
    if(inserted.error)throw inserted.error
    row=inserted.data
   }
   await owner()
   if(!row||row.user_id!==userId)throw Error('未取得当前账号设置回执')
   if(alive.current){setSettings(row);setNotice('已保存共享设置，其他端下一次调用使用新配置')}
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'保存未确认，请重新读取云端设置')}
  finally{running.current=false;if(alive.current)setBusy(false)}
 }
 const saveKey=async(key:string)=>{
  if(running.current)throw Error('正在保存')
  running.current=true;epoch.current++;setBusy(true)
  try{
   const {data,error}=await supabase.auth.getSession()
   if(error||data.session?.user.id!==userId)throw Error('请重新登录当前账号')
   const res=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/mail-ai-settings',{method:'POST',headers:{Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'save_key',api_key:key}),redirect:'error'})
   const result=await res.json()
   if(!res.ok||result.error)throw Error(result.error||'授权失败')
   await owner()
   if(alive.current)setNotice('API Key 已加密保存至云端')
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'授权未确认');throw e}
  finally{running.current=false;if(alive.current){setBusy(false);void read()}}
 }
 return <main className="academic-mail-center shared-ai-settings-workspace">
  <div className="shared-ai-settings-inner">
   {loaded?<MailPersonalization aiOnly userId={userId} settings={settings} busy={busy} onUpdate={save} onSaveKey={saveKey} onToast={toast} onRefresh={read}/>:<p role="status">正在读取当前账号的共享 AI 设置。 <button className="btn btn-ghost" onClick={()=>void read()}>重新读取</button></p>}
  </div>
  <MailToast error={error} notice={notice} warning={warning} onDismissError={()=>setError('')} onDismissNotice={()=>setNotice('')} onDismissWarning={()=>setWarning('')}/>
 </main>
}
