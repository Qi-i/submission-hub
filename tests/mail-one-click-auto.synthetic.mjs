import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import React,{act} from 'react'
import {createRoot} from 'react-dom/client'
const req=createRequire(import.meta.url),{JSDOM}=req(process.env.JSDOM_PATH||'jsdom')
const dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid/'})
globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.IS_REACT_ACT_ENVIRONMENT=true
const acc={id:'box1',provider:'gmail',enabled:true,cloud_state:'ready',address:'fixture@example.invalid',display_name:'Fixture'}
const make=(id,subject)=>({id,subject,account_id:'box1',sender_name:'Fixture sender',sender_address:'fixture@example.invalid',received_at:'2026-12-29T10:00:00Z',category:'other',storage_tier:'text',snippet:'This is an academic message.',importance:0,user_labels:[]})
const first=make('id-first','Ordinary'),foreign={...make('id-foreign','Foreign important'),importance:2},chinese={...make('id-chinese','Chinese important'),importance:2},cached={...make('id-cached','Cached important'),importance:2},unavailable={...make('id-unavailable','Unavailable important'),importance:2}
const uncertain=make('uncertain','Uncertain dispatch'),retryable=make('retryable','Retryable dispatch')
let list=[first,foreign,chinese,cached,unavailable,uncertain,retryable],realtime=null,bodyReads=[],manualRequests=[],autoRequests=[],completeAuto,manualReady=false,foreignCached=false,genericOwner=false
const hash='a'.repeat(64);const result={status:'translated',complete:true,translation:'Synthetic Translate result',source_hash:hash}
const query=table=>{let selected='',columns='',head=false,single=false;const q=new Proxy({}, {get(_self,k){
 if(k==='then')return resolve=>{
 const data=table==='mail_accounts'?[acc]:table==='mail_messages'?single?{body_text:selected==='id-chinese'?'这是一份需要认真核对的中文学术通知。':'A genuine foreign language academic message.'}:head?[]:list:single?null:[]
 if(table==='mail_messages'&&single)bodyReads.push(selected)
 resolve({data,count:100,error:null})
 }
 return (...a)=>{if(k==='select'){columns=a[0];head=!!a[1]?.head}if(k==='maybeSingle')single=true;if(k==='eq'&&a[0]==='id')selected=a[1];return q}
 }});return q}
globalThis.__mailClient={from:query,rpc:async()=>({data:[]}),channel:()=>({on(_event,_spec,callback){realtime=callback;return this},subscribe(){return this}}),removeChannel:()=>{},auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}}
globalThis.fetch=async(url,init)=>{
 const body=JSON.parse(init.body)
 if(url==='https://fixture.invalid/functions/v1/mail-translate'){
  if(body.action==='capabilities')return Response.json({body_format:'mail-visible-v2',sensitive_mail_gate:true,dedicated_models:!genericOwner,personal_translate_only:!genericOwner,plain_recovery:!genericOwner,translate_only:!genericOwner&&manualReady})
  manualRequests.push(body)
  if(body.message_id==='uncertain'){
   if(body.action==='cached_plain')return Response.json({status:'needs_review',complete:false})
   assert.equal(body.action,undefined);return Response.json({status:'needs_review',complete:false})
  }
  if(body.message_id==='retryable'){
   if(body.action==='retry_plain'){assert.equal(body.chunk_index,0);return Response.json({ok:true,complete:false,next_index:1})}
   if(body.chunk_index===0)return Response.json({status:'retry_required',complete:false})
   assert.equal(body.chunk_index,1);assert.equal(body.action,undefined)
  }
  return Response.json({complete:true,translation:'Manual Translate',model:'Translate'})
 }
 assert.equal(url,'https://fixture.invalid/functions/v1/mail-auto-translate')
 autoRequests.push(body)
 if(body.action==='capabilities')return Response.json({schema:1,cache_lookup:!genericOwner,auto_important:!genericOwner,dedicated_models:!genericOwner,personal_translate_only:!genericOwner,translate_only:!genericOwner})
 if(body.action==='cached_translation'){
  if(body.message_id==='id-cached'||body.message_id==='id-foreign'&&foreignCached)return Response.json({...result,status:'cached'})
  if(body.message_id==='id-unavailable')return Response.json({status:'unavailable',complete:false})
  return Response.json({status:'miss',complete:false,eligible:true})
 }
 assert.equal(body.action,'auto_important');assert.equal(body.message_id,'id-foreign')
 return await new Promise(resolve=>{completeAuto=()=>{foreignCached=true;resolve(Response.json(result))}})
}
const bundle=await build({entryPoints:['src/components/AcademicMailCenter.tsx'],bundle:true,platform:'node',format:'cjs',write:false,jsx:'automatic',loader:{'.css':'empty'},external:['react','react-dom','react/jsx-runtime'],define:{'import.meta.env.VITE_SUPABASE_URL':'"https://fixture.invalid"'},plugins:[{name:'fake-client',setup(b){b.onResolve({filter:/lib[\\/]supabase$/},()=>({path:'client',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase=globalThis.__mailClient'}))}}]})
const mod={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(req,mod,mod.exports)
const root=createRoot(document.querySelector('#root'));await act(async()=>root.render(React.createElement(mod.exports.default,{userId:'synthetic-owner'})))
const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text)
const select=subject=>act(async()=>[...document.querySelectorAll('.am-message')].find(x=>x.textContent.includes(subject)).click())
const wait=()=>act(async()=>{await new Promise(resolve=>setTimeout(resolve,40))})
assert.equal(autoRequests.length,0)
await act(async()=>button('对照').click())
assert.equal(manualRequests.length,0)
assert.match(document.querySelector('.am-translation-col').textContent,/Translate 翻译线路暂不可用/)
await act(async()=>button('对照').click());await act(async()=>button('对照').click())
assert.equal(manualRequests.length,0)
manualReady=true;await act(async()=>button('重试翻译').click())
assert.equal(manualRequests.length,1);assert.match(document.querySelector('.am-translation-col').textContent,/Manual Translate/)
await act(async()=>button('对照').click());await act(async()=>button('对照').click())
assert.equal(manualRequests.length,1)
await select('Chinese important');await wait()
assert.equal(autoRequests.length,0)
await act(async()=>button('对照').click());assert.equal(manualRequests.length,1)
assert.match(document.querySelector('.am-translation-col').textContent,/原文已是中文/)
await select('Cached important');await wait()
assert.match(document.querySelector('.am-translation-col').textContent,/Synthetic Translate result/)
assert.equal(autoRequests.filter(x=>x.action==='auto_important').length,0)
await select('Unavailable important');await wait()
assert.equal(document.querySelector('.am-translation-col'),null)
assert.equal(manualRequests.length,1)
await select('Foreign important');await wait()
assert.equal(autoRequests.filter(x=>x.action==='auto_important').length,1)
assert.match(document.querySelector('.am-translation-col').textContent,/正在翻译邮件/)
await select('Ordinary');await wait()
assert.equal(document.querySelector('.am-translation-col'),null)
await act(async()=>completeAuto())
assert.equal(document.querySelector('.am-translation-col'),null)
await select('Foreign important');await wait()
assert.match(document.querySelector('.am-translation-col').textContent,/Synthetic Translate result/)
assert.equal(autoRequests.filter(x=>x.action==='auto_important').length,1)
assert.equal(manualRequests.length,1)
await select('Uncertain dispatch');await wait()
await act(async()=>button('对照').click())
assert.equal(manualRequests.length,2)
assert.match(document.querySelector('.am-translation-col').textContent,/翻译结果未确认/)
await act(async()=>button('查看译文').click())
assert.equal(manualRequests.at(-1).action,'cached_plain');assert.equal(manualRequests.length,3)
assert.equal(manualRequests.at(-1).chunk_index,0);assert.equal(button('重试翻译'),undefined)
await act(async()=>button('对照').click());await act(async()=>button('对照').click())
assert.equal(manualRequests.length,3)
await select('Retryable dispatch');await wait();await act(async()=>button('对照').click())
assert.equal(manualRequests.length,4);assert.match(document.querySelector('.am-translation-col').textContent,/翻译未发送/)
await act(async()=>button('重试翻译').click());assert.equal(manualRequests.length,5)
assert.equal(manualRequests.at(-1).action,'retry_plain');assert.equal(manualRequests.at(-1).chunk_index,0);assert.ok(button('继续翻译'))
await act(async()=>button('继续翻译').click());assert.equal(manualRequests.length,6);assert.equal(manualRequests.at(-1).chunk_index,1);assert.equal(manualRequests.at(-1).action,undefined)
assert.match(document.querySelector('.am-translation-col').textContent,/Manual Translate/)
await act(async()=>root.unmount())
genericOwner=true;const genericRoot=createRoot(document.querySelector('#root'));await act(async()=>genericRoot.render(React.createElement(mod.exports.default,{userId:'different-owner'})))
await select('Foreign important');await wait();assert.equal(document.querySelector('.am-translation-col'),null)
await act(async()=>button('对照').click());assert.equal(manualRequests.length,7);assert.match(document.querySelector('.am-translation-col').textContent,/Manual Translate/);assert.equal(autoRequests.filter(x=>x.action==='auto_important').length,1)
await act(async()=>genericRoot.unmount());dom.window.close()
console.log('Real React: single click, Translate-only gate, cached auto, Chinese skip, unavailable fail-closed, stale request isolation, cache-only ambiguous dispatch and explicit safe retry passed (synthetic only).')
