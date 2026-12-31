import {createClient} from 'npm:@supabase/supabase-js@2.49.4'
import PostalMime from 'npm:postal-mime@4.0.7'
import {buildMailDocument} from '../_shared/mail-document-runtime.ts'
import {DOCUMENT_VERSION,fingerprintDocument} from '../_shared/mail-document.mjs'
import {ownerArchivePath,matchesArchiveBytes} from '../_shared/mail-document-owner.mjs'
import {mailReader} from '../_shared/mail-visible.ts'
const headers={'Content-Type':'application/json','Cache-Control':'no-store',
 'Access-Control-Allow-Origin':'https://qi-i.github.io',
 'Access-Control-Allow-Methods':'POST,OPTIONS',
 'Access-Control-Allow-Headers':'authorization,apikey,content-type'}
const respond=(body:unknown,status=200)=>new Response(status===204?null:JSON.stringify(body),{status,headers})
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return respond(null,204)
 if(req.method!=='POST')return respond({error:'POST required'},405)
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 if(!url||!key)return respond({error:'Service unavailable'},503)
 const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}})
 const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'')
 const auth=await db.auth.getUser(token)
 if(auth.error||!auth.data.user)return respond({error:'Unauthorized'},401)
 const uid=auth.data.user.id
 let p:Record<string,unknown>
 try{p=await req.json()}catch{return respond({error:'Invalid request'},400)}
 if(!p||typeof p!=='object'||Array.isArray(p))return respond({error:'Invalid request'},400)
 if(p.action==='capabilities')return respond({document_version:DOCUMENT_VERSION,inline_png:true,inline_baseline_jpeg:true,node_translation:false})
 if(p.action!=='read_document')return respond({error:'Invalid action'},422)
 const id=String(p.message_id||'')
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))return respond({error:'Invalid message'},422)
 const owned=await db.from('mail_messages').select('id,user_id,account_id,body_text,snippet,cloud_archive_path').eq('id',id).eq('user_id',uid).maybeSingle()
 const mail=owned.data
 if(owned.error||!mail)return respond({error:'Not found'},404)
 const account=await db.from('mail_accounts').select('id').eq('id',mail.account_id).eq('user_id',uid).maybeSingle()
 if(account.error||!account.data)return respond({error:'Not found'},404)
 const fallback=mailReader.read(mail.body_text||mail.snippet||'')
 const path=ownerArchivePath(uid,mail)
 let parsed=null
 if(mail.cloud_archive_path&&!path)return respond({error:'Invalid archive'},422)
 if(path){
  const original=await db.storage.from('mail-originals').download(path)
  if(!original.error&&original.data&&original.data.size<=12*1024*1024)try{
   const bytes=new Uint8Array(await original.data.arrayBuffer())
   // Preserve the index fallback, never expose an integrity-mismatched MIME object.
   if(await matchesArchiveBytes(path,bytes))parsed=await PostalMime.parse(bytes)
  }catch{/* gracefully fall back to already archived index */}
 }
 try{
  const document=await buildMailDocument(parsed,fallback)
  return respond({document,document_hash:await fingerprintDocument(document),original_available:Boolean(parsed),archive_state:parsed?'mime':path?'unavailable':'text_only'})
 }catch{return respond({error:'Document exceeds reading limits'},422)}
})
