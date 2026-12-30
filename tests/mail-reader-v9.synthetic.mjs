import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import {makeMailReader, BODY_FORMAT} from '../supabase/functions/_shared/mail-readable.mjs'
const req=createRequire(resolve('package.json')), {build}=req('esbuild'), {parse}=req('parse5')
if(!globalThis.crypto)globalThis.crypto=webcrypto
const owner='0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f'
const account='1a1a1a1a-1a1a-4a1a-8a1a-1a1a1a1a1a1a'
const id='2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b'
const provider='3c3c3c3c-3c3c-4c3c-8c3c-3c3c3c3c3c3c'
const html='<html><head><style>@media all {.mb_rule{display:none}}</style><script>INVISIBLE_FIXTURE</script></head><body><p>请核对降雨量 12 mm。</p><div aria-hidden="true">HIDDEN_FIXTURE</div><img src="https://tracking.invalid/test" width="1" alt="TRACKING_FIXTURE"><p>Revision requested.</p></body></html>'
let handler, mail, cached, rows, calls, fixtureMIME, pref, foreign=false
const write=[]
const database={
 auth:{getUser:async(token)=>{calls.push(['auth',token]);return {error:null,data:{user:token==='owner-fixture'?{id:owner}:null}}}},
 from(table){
  calls.push(['from',table]);const filters={}, q={}
  for(const k of ['select','order','limit','in'])q[k]=()=>q
  q.eq=(k,v)=>{filters[k]=v;return q}
  q.maybeSingle=()=>{const data=table==='mail_messages'?(foreign?null:mail):table==='mail_preferences'?pref:table==='mail_translations'?cached:rows.find(r=>r.chunk_index===filters.chunk_index&&r.source_hash===filters.source_hash);if(['mail_messages','mail_preferences','mail_translations','mail_translation_chunks'].includes(table))assert.equal(filters.user_id,owner)
   if(table==='mail_messages')assert.equal(filters.id,id)
   return Promise.resolve({data,error:null})}
  q.upsert=(row)=>{write.push([table,row]);assert.notEqual(table,'mail_messages');if(table==='mail_translation_chunks')rows.push(row);else cached=row;return Promise.resolve({error:null})}
  q.update=()=>{throw Error('No source mail rows may be changed')}
  q.then=(done)=>{assert.equal(filters.user_id,owner);done({error:null,data:table==='mail_ai_endpoints'?[{id:provider,declared_free:false,key_ready:true,allow_paid:true,last_test_status:'ok'}]:rows.filter(r=>r.source_hash===filters.source_hash)})}
  return q
 },
 rpc:async(name,args)=>{calls.push(['rpc',name]);assert.equal(name,'mail_read_ai_key');assert.equal(args.p_user_id,owner);return {data:'fixture-no-real-token'}},
 storage:{from(name){assert.equal(name,'mail-originals');return {download:async(path)=>{calls.push(['archive',path]);assert.match(path,/^[a-f\d-]+\/[a-f\d-]+\/a{64}\.eml$/i);return {data:new Blob(['fixture MIME only']),error:null}}}}}
}
globalThis.__translateDb=database
globalThis.__mimeFixture=()=>fixtureMIME
globalThis.__parserFixture=parse
globalThis.Deno={serve:fn=>{handler=fn},env:{get:()=> 'fixture-only'},resolveDns:()=>{throw Error('fixture no DNS')}}
globalThis.fetch=async(url,options)=>{
 assert.equal(url,'https://api.z.ai/api/paas/v4/chat/completions');
 calls.push(['mock-model',JSON.parse(options.body)]);
 return Response.json({choices:[{finish_reason:'stop',message:{content:'合成译文'}}]})
}
const fixtures=new Map([
 ['npm:@supabase/supabase-js@2.49.4','export const createClient=()=>globalThis.__translateDb'],
 ['npm:postal-mime@4.0.7','export default {parse:async()=>globalThis.__mimeFixture()}'],
 ['npm:parse5@7.3.0','export const parse=globalThis.__parserFixture']
])
const bundle=await build({entryPoints:['supabase/functions/mail-translate/index.ts'],bundle:true,platform:'node',write:false,format:'cjs',plugins:[{name:'local-fixtures-no-network',setup(b){b.onResolve({filter:/^npm:/},({path})=>{assert.ok(fixtures.has(path));return {namespace:'fixture',path}});b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({contents:fixtures.get(path)}))}}]})
new Function(bundle.outputFiles[0].text)()
const send=async(payload,token='owner-fixture')=>{const r=await handler(new Request('https://candidate.invalid/',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify(payload)}));return [r.status,await r.json()]}
const payload={message_id:id,target_language:'zh'}
const start=(body,subject='期刊编辑通知')=>{mail={id,account_id:account,user_id:owner,subject,body_text:body};rows=[];calls=[];write.length=0;cached=null;foreign=false;pref={ai_key_ready:true,ai_task_routes:{mail_translation:{routes:['glm:glm-4.7-flash'],allowPaid:false}}}}
const noModel=()=>assert.equal(calls.some(([k])=>k==='mock-model'),false)
function modelBody(){const request=calls.find(([k])=>k==='mock-model')?.[1];assert.ok(request,'need genuine synthetic translation request');return request.messages.find(m=>m.role==='user').content}
start(html);assert.equal((await send({action:'capabilities'},'anonymous'))[0],401);assert.deepEqual(calls,[['auth','anonymous']])
calls=[];assert.deepEqual(await send({action:'capabilities'}),[200,{body_format:BODY_FORMAT,sensitive_mail_gate:true,archive_read:true}]);assert.deepEqual(calls,[['auth','owner-fixture']]);assert.equal(write.length,0)
calls=[];assert.equal((await send(null))[0],400);assert.deepEqual(calls,[['auth','owner-fixture']]);
calls=[];foreign=true;assert.equal((await send(payload))[0],404);noModel();assert.equal(write.length,0)
start(html)
const [status,result]=await send(payload);assert.equal(status,200);assert.equal(result.translation,'合成译文');assert.match(modelBody(),/请核对降雨量 12 mm/);assert.doesNotMatch(modelBody(),/@media|INVISIBLE|HIDDEN|TRACKING|tracking.invalid/)
const mailText=makeMailReader(parse).read(html)
const hash=async x=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))).toString('hex')
assert.equal(write[0][1].source_hash,await hash(BODY_FORMAT+'\n'+mailText));assert.notEqual(write[0][1].source_hash,await hash(mailText))
calls=[];assert.equal((await send(payload))[1].cached,true);noModel()
start('原文含地质术语与原有换行。\nNumerical sample 17.2');cached={source_hash:await hash(mail.body_text),translated_text:'OLD DIRTY LEGACY CACHE'}
assert.equal((await send(payload))[1].translation,'合成译文');assert.match(modelBody(),/Numerical sample 17.2/)
start('通知预览 @media all and (max-width:480px) { .mb_ { display:none } } Review the attached manuscript.')
assert.equal((await send(payload))[0],200);assert.doesNotMatch(modelBody(),/@media/);assert.match(modelBody(),/通知预览/)
start('fixture security content','ログイン用の確認コード')
assert.equal((await send(payload))[0],422);noModel();assert.equal(write.length,0);assert.equal(calls.some(x=>x[0]==='rpc'),false)
start('A'.repeat(3000)+' verification code expires soon.','Ordinary title');assert.equal((await send(payload))[0],422);noModel();
start('A'.repeat(59000));mail.cloud_archive_path=owner+'/'+account+'/'+'a'.repeat(64)+'.eml';fixtureMIME={html:'<p>完整原文</p><style>p { color: red }</style>'}
assert.equal((await send(payload))[0],200);assert.equal(calls.filter(x=>x[0]==='archive').length,1);assert.match(modelBody(),/完整原文/);assert.doesNotMatch(modelBody(),/color/)
start('A'.repeat(59000));mail.cloud_archive_path='other/'+account+'/'+'a'.repeat(64)+'.eml'
assert.equal((await send(payload))[0],422);noModel();assert.equal(calls.some(x=>x[0]==='archive'),false)
start('Plain test');pref.ai_task_routes.mail_translation={routes:['endpoint:'+provider],allowPaid:true}
assert.equal((await send(payload))[0],422);noModel();assert.equal(calls.some(x=>x[0]==='rpc'),false)
start('请您核对本文提供的地质工程研究资料，并反馈审稿意见。');assert.equal((await send(payload))[0],200);noModel();assert.equal(write.length,0)
start('Review the manuscript at https://track.example.org/path?campaign=fixture');assert.equal((await send(payload))[0],200);assert.doesNotMatch(modelBody(),/https|campaign|fixture/)
start('Legacy visible snippet');mail.cloud_archive_path=owner+'/'+account+'/'+'a'.repeat(64)+'.eml';fixtureMIME={html:'<p>Actual HTML source: <a href="https://article.example.org/v?x=fixture">read here</a></p><img src="https://track.example.org"><iframe src="https://track.example.org"></iframe>'}
let opened=await send({action:'read_body',message_id:id});assert.equal(opened[0],200);assert.match(opened[1].document.text,/Actual HTML source/);assert.equal(opened[1].document.links.length,1);noModel();assert.equal(write.length,0)
calls=[];assert.equal((await send({action:'read_body',message_id:id},'anonymous'))[0],401);noModel()
calls=[];foreign=true;assert.equal((await send({action:'read_body',message_id:id}))[0],404);noModel();assert.equal(calls.some(x=>x[0]==='archive'),false)
const credentialExamples=['Your code is 123456. It expires in 10 minutes.','Your OTP is 345678','Use 875421 to verify your identity','Your Apple Account code is 882223','Password: example123','登录授权码','登錄授權碼','認証番号','코드 456789 인증','Código de verificación','Bestätigungscode','security notice: We noticed a new sign-in to your account. Was this you?','https://x.example/path?code=123456']
for(const example of credentialExamples){
 for(const body of [example,'<html><body><p>'+example+'</p></body></html>']){
  for(const target_language of ['zh','en']){start(body,'Synthetic message');assert.equal((await send({...payload,target_language}))[0],422);noModel();assert.equal(write.length,0)}
 }
}
start('A'.repeat(59000));mail.cloud_archive_path=owner+'/'+account+'/'+'a'.repeat(64)+'.eml';fixtureMIME={html:'<p>Your OTP is 345678.</p>'};assert.equal((await send({...payload,target_language:'en'}))[0],422);noModel();assert.equal(write.length,0)
for(const tail of ['nested/'+'a'.repeat(64)+'.eml','../'+'a'.repeat(64)+'.eml','%2e%2e/'+'a'.repeat(64)+'.eml']){start('A'.repeat(59000));mail.cloud_archive_path=owner+'/'+account+'/'+tail;assert.equal((await send(payload))[0],422);noModel();assert.equal(calls.some(x=>x[0]==='archive'),false)}
console.log('Reader v9 actual Edge synthetic: original auth/owner/cache/privacy checks plus no model for Chinese, URL redaction, owner archive view, no remote tracking, unauthorized and cross-owner archive rejection PASS.')
