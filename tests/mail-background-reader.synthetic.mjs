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
const first=make('id-first','First mail'),last=make('id-last','Last mail on page'),incoming=make('id-new','New incoming mail')
let list=[first,last],realtime=null,bodyReads=[],translationCalls=[],completeTranslation
const query=table=>{let selected='',columns='',head=false,single=false;const q=new Proxy({}, {get(_self,k){
 if(k==='then')return resolve=>{
 const data=table==='mail_accounts'?[acc]:table==='mail_messages'?single?{body_text:selected==='id-last'?'Original selected document is English.':'Another ordinary English email.'}:head?[]:list:single?null:[]
 if(table==='mail_messages'&&single)bodyReads.push(selected)
 resolve({data,count:100,error:null})
 }
 return (...a)=>{if(k==='select'){columns=a[0];head=!!a[1]?.head}if(k==='maybeSingle')single=true;if(k==='eq'&&a[0]==='id')selected=a[1];return q}
 }});return q}
globalThis.__mailClient={from:query,rpc:async()=>({data:[]}),channel:()=>({on(_event,_spec,callback){realtime=callback;return this},subscribe(){return this}}),removeChannel:()=>{},auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}}
globalThis.fetch=async(url,init)=>{assert.equal(url,'https://fixture.invalid/functions/v1/mail-translate');const body=JSON.parse(init.body);if(body.action==='capabilities')return Response.json({body_format:'mail-visible-v2',sensitive_mail_gate:true,dedicated_models:true,personal_translate_only:true,plain_recovery:true,translate_only:true,archive_read:true});translationCalls.push(body);return await new Promise(resolve=>{completeTranslation=()=>resolve(Response.json({complete:true,translation:'This is the original selection translated.',model:'Synthetic'}))})}
const bundle=await build({entryPoints:['src/components/AcademicMailCenter.tsx'],bundle:true,platform:'node',format:'cjs',write:false,jsx:'automatic',loader:{'.css':'empty'},external:['react','react-dom','react/jsx-runtime'],define:{'import.meta.env.VITE_SUPABASE_URL':'"https://fixture.invalid"'},plugins:[{name:'fake-client',setup(b){b.onResolve({filter:/lib[\\/]supabase$/},()=>({path:'client',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase=globalThis.__mailClient'}))}}]})
const mod={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(req,mod,mod.exports)
const root=createRoot(document.querySelector('#root'));await act(async()=>root.render(React.createElement(mod.exports.default,{userId:'synthetic-owner'})))
const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text)
const heading=()=>document.querySelector('.am-reader-top h3')?.textContent
await act(async()=>[...document.querySelectorAll('.am-message')].find(x=>x.textContent.includes('Last mail on page')).click())
assert.equal(heading(),'Last mail on page')
assert.match(document.querySelector('.am-original-col').textContent,/Original selected document/)
await act(async()=>button('对照').click())
assert.ok(button('翻译中…').disabled)
await act(async()=>button('对照').click()) // collapse while work is pending
await act(async()=>button('对照').click()) // reopen without calling another model
assert.equal(translationCalls.length,1);assert.equal(translationCalls[0].message_id,'id-last');assert.ok(completeTranslation)
const before=bodyReads.length
list=[incoming,first]
await act(async()=>{assert.ok(realtime);realtime({});await new Promise(resolve=>setTimeout(resolve,900))})
assert.match(document.querySelector('.am-message-list').textContent,/New incoming mail/)
assert.equal(heading(),'Last mail on page')
assert.match(document.querySelector('.am-original-col').textContent,/Original selected document/)
assert.equal(bodyReads.length,before)
assert.equal(translationCalls.length,1)
await act(async()=>completeTranslation())
assert.match(document.querySelector('.am-translation-col').textContent,/original selection translated/)
await act(async()=>button('对照').click())
await act(async()=>button('对照').click())
assert.equal(translationCalls.length,1)
assert.match(document.querySelector('.am-translation-col').textContent,/original selection translated/)
await act(async()=>button('下一页').click())
assert.equal(heading(),'New incoming mail')
assert.equal(translationCalls.length,1)
await act(async()=>root.unmount());dom.window.close()
console.log('Real React: deferred translation and selected last-row snapshot survive realtime page displacement; explicit page change reselects; no additional body or AI request during background refresh.')