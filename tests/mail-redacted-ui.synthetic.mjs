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
let list=[first,last],realtime=null,bodyReads=[],translationCalls=[],completeTranslation;let redactionAvailable=false,capabilityCalls=0
const query=table=>{let selected='',columns='',head=false,single=false;const q=new Proxy({}, {get(_self,k){
 if(k==='then')return resolve=>{
 const data=table==='mail_accounts'?[acc]:table==='mail_messages'?single?{body_text:selected==='id-last'?'Your code is 123456. This is a sensitive synthetic notification. [image: Google]':'Another ordinary English email.'}:head?[]:list:single?null:[]
 if(table==='mail_messages'&&single)bodyReads.push(selected)
 resolve({data,count:100,error:null})
 }
 return (...a)=>{if(k==='select'){columns=a[0];head=!!a[1]?.head}if(k==='maybeSingle')single=true;if(k==='eq'&&a[0]==='id')selected=a[1];return q}
 }});return q}
globalThis.__mailClient={from:query,rpc:async()=>({data:[]}),channel:()=>({on(_event,_spec,callback){realtime=callback;return this},subscribe(){return this}}),removeChannel:()=>{},auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}}
globalThis.fetch=async(url,init)=>{assert.equal(url,'https://fixture.invalid/functions/v1/mail-translate');const body=JSON.parse(init.body);if(body.action==='capabilities'){capabilityCalls++;return Response.json({body_format:'mail-visible-v2',sensitive_mail_gate:true,dedicated_models:true,personal_translate_only:true,plain_recovery:true,translate_only:true,archive_read:true,sensitive_mail_redaction:redactionAvailable})};translationCalls.push(body);return Response.json({complete:true,translation:'Synthetic safe body [removed]',model:'Synthetic',redacted:true,omitted_segments:1})}
const bundle=await build({entryPoints:['src/components/AcademicMailCenter.tsx'],bundle:true,platform:'node',format:'cjs',write:false,jsx:'automatic',loader:{'.css':'empty'},external:['react','react-dom','react/jsx-runtime'],define:{'import.meta.env.VITE_SUPABASE_URL':'"https://fixture.invalid"'},plugins:[{name:'fake-client',setup(b){b.onResolve({filter:/lib[\\/]supabase$/},()=>({path:'client',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase=globalThis.__mailClient'}))}}]})
const mod={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(req,mod,mod.exports)
const root=createRoot(document.querySelector('#root'));await act(async()=>root.render(React.createElement(mod.exports.default,{userId:'synthetic-owner'})))
const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text)
const heading=()=>document.querySelector('.am-reader-top h3')?.textContent
await act(async()=>[...document.querySelectorAll('.am-message')].find(x=>x.textContent.includes('Last mail on page')).click())
assert.equal(heading(),'Last mail on page')
assert.doesNotMatch(document.querySelector('.am-original-col').textContent,/\[image: Google\]/i)
await act(async()=>button('对照').click())
assert.ok(button('重试翻译'))
assert.equal(capabilityCalls,1);assert.equal(translationCalls.length,0)
assert.match(document.body.textContent,/当前服务尚未支持敏感字段遮蔽/)
assert.doesNotMatch(document.querySelector('.am-translation-col').textContent,/已隐藏敏感信息/)
redactionAvailable=true
await act(async()=>button('重试翻译').click())
assert.equal(capabilityCalls,2);assert.equal(translationCalls.length,1)
assert.equal(translationCalls[0].message_id,'id-last')
assert.doesNotMatch(JSON.stringify(translationCalls[0]),/123456/)
assert.match(document.querySelector('.am-translation-col').textContent,/已隐藏敏感信息/)
assert.match(document.querySelector('.am-translation-col').textContent,/Synthetic safe body/)
await act(async()=>root.unmount());dom.window.close()
console.log('React privacy gate: v9 refuses suspected sensitive mail without new capability; v10 explicit action accepts real redaction receipt and strips image placeholders. No actual model data.')