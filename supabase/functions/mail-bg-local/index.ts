// No client requests, public origin CORS, device tokens, API keys in output,
// cross-owner joins or new cron jobs. Existing dispatcher must authenticate.
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
import {normalizeEndpoint,routeFields,buildAiRequest,extractAiText} from '../_shared/ai-protocol.mjs';
import {runBatch} from './worker.mjs';
import {pinnedChatPost} from './pinned-https.mjs';
const response=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
Deno.serve(async req=>{
 if(req.method!=='POST')return response({error:'POST required'},405);
 const token=(req.headers.get('authorization')||'').replace(/^Bearer\s+/i,'');
 if(!token)return response({error:'Unauthorized'},401);
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
 const ok=await db.rpc('mail_check_cron_token',{p_token:token});
 if(ok.error||ok.data!==true)return response({error:'Forbidden'},403);
 const rpc=async(name:string,args:Record<string,unknown>={})=>{const r=await db.rpc(name,args);if(r.error)throw Error('Database unavailable');return r.data;};
 const sha256=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
 try {
 const counts=await runBatch({
 claim:()=>rpc('mail_bg_claim'),
 route:async(j:any)=>{
   const settings=await db.from('mail_preferences').select('ai_shared_disabled,ai_task_routes,ai_daily_limit').eq('user_id',j.owner_id).maybeSingle();
   if(settings.error||settings.data?.ai_shared_disabled===true||!(settings.data?.ai_daily_limit>0)||settings.data?.ai_task_routes?.mail_analysis?.routes?.[0]!=='endpoint:'+j.endpoint_id)return null;
   const p=await db.from('mail_bg_policy').select('bg_ai_opt_in,approved_endpoint_sha256').eq('user_id',j.owner_id).eq('enabled',true).eq('model_id',j.endpoint_id).eq('model_revision',j.endpoint_revision).maybeSingle();
   if(p.error||p.data?.bg_ai_opt_in!==true||!p.data.approved_endpoint_sha256)return null;
   const e=await db.from('mail_ai_endpoints').select('id,user_id,model,api_url,config_revision,declared_free,allow_paid,key_ready,last_test_status,api_protocol,auth_scheme,chat_token_field').eq('user_id',j.owner_id).eq('id',j.endpoint_id).eq('config_revision',j.endpoint_revision).maybeSingle();
   if(e.error||!e.data||e.data.allow_paid!==false||e.data.declared_free!==true||typeof e.data.api_url!=='string'||await sha256(e.data.api_url)!==p.data.approved_endpoint_sha256)return null;
   const opts=routeFields(e.data);
   if(opts.protocol!=='chat')return null;
   const url=normalizeEndpoint(e.data.api_url,opts.protocol,e.data.model);
   return {...e.data,...opts,url};
 },
 reserve:(j:any)=>rpc('mail_bg_reserve',{p_owner:j.owner_id,p_message:j.msg_id,p_lease:j.lease_id,p_endpoint:j.endpoint_id,p_revision:j.endpoint_revision}),
 classify:async(c:any,input:unknown,j:any,control:any)=>{
   const data=await pinnedChatPost(c.url,{
     resolve:Deno.resolveDns.bind(Deno),connect:Deno.connect.bind(Deno),startTls:Deno.startTls.bind(Deno)
   },async()=>{
     if(!await control.reserve())return null;
     const key=await rpc('mail_read_endpoint_key_for_config',{p_endpoint_id:c.id,p_revision:c.config_revision});
     if(!key)return null;
     const request=buildAiRequest({...c,key},{system:'Classify academic email workflow signals. Reply only with JSON {"priority":"normal|uncertain|important"}. No actions.',user:JSON.stringify(input),maxTokens:64,temperature:0});
     // Last check after key retrieval and after pinned TLS handshake, immediately before write.
     if(!await rpc('mail_bg_dispatch_allowed',{p_owner:j.owner_id,p_message:j.msg_id,p_lease:j.lease_id,p_endpoint:c.id,p_revision:c.config_revision}))return null;
     return request;
   },10000,control.attempted);
   if(data!==null)control.response();
   const out=data?extractAiText(c.protocol,data):null;return out?JSON.parse(out):null;
 },
 finish:(j:any,lang:string,rank:string,alert:boolean)=>rpc('mail_bg_finish',{p_owner:j.owner_id,p_message:j.msg_id,p_lease:j.lease_id,p_language:lang,p_priority:rank,p_local_alert:alert})
 });
 // Release gate: opt-in one-shot sweep piggybacks this authenticated existing dispatcher.
 // No model in this function is used for translation. Dedicated worker checks fresh owner+route+budget.
 if(Deno.env.get('MAIL_AUTO_TRANSLATE_SWEEP')==='1'){
  try{
   const endpoint=new URL(Deno.env.get('SUPABASE_URL')!);
   if(endpoint.protocol!=='https:'||!endpoint.hostname.endsWith('.supabase.co')||endpoint.username||endpoint.password||endpoint.port)throw Error('unsupported host');
   endpoint.pathname='/functions/v1/mail-auto-translate';endpoint.search='';endpoint.hash='';
   const r=await fetch(endpoint,{method:'POST',redirect:'error',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{"action":"dispatch_due"}',signal:AbortSignal.timeout(82000)});
   return response({...counts,translation_sweep:r.ok?'ok':'unavailable'});
  }catch{return response({...counts,translation_sweep:'unavailable'});}
 }
 return response(counts);
 }catch{return response({error:'Background triage unavailable'},503);}
});