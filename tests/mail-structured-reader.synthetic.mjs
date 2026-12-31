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
const first=make('id-first','Ordinary'),graphic={...make('id-graphic','Graphic original'),cloud_archive_path:'synthetic-only.eml',storage_tier:'full'},mismatch={...make('id-mismatch','Changed original'),cloud_archive_path:'synthetic-only-2.eml',storage_tier:'full'}
const review={...make('id-review','Unconfirmed original'),cloud_archive_path:'synthetic-review.eml'},retry={...make('id-retry','Recoverable original'),cloud_archive_path:'synthetic-retry.eml'}
let list=[first,graphic,mismatch,review,retry],realtime=null,bodyReads=[],requests=[],retried=false
const hash='a'.repeat(64),sourceHash='b'.repeat(64)
// Synthetic tiny PNG bytes with real 2x2 dimensions. No network requests.
const png='iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAD0lEQVQImWNgQAUYGBgAAAoAAf8a/vAAAAAASUVORK5CYII='
const t=(id,text,translate=true)=>({kind:'text',id,text,translate})
const doc={version:'mail-document-v1',origin:'mime',nodes:[{kind:'element',tag:'p',children:[t('t0','A graphic document: '),{kind:'image',asset_id:'img0',width:2,height:2},t('t1',' after the image')]},{kind:'element',tag:'table',children:[{kind:'element',tag:'tbody',children:[{kind:'element',tag:'tr',children:[{kind:'element',tag:'td',colspan:2,children:[t('t2','A table cell')] }]}]}]},{kind:'link',href:'https://example.org/article',children:[t('t3','Source link',false)]}],assets:[{id:'img0',mime_type:'image/png',base64:png,width:2,height:2}]}
const query=table=>{let selected='',columns='',head=false,single=false;const q=new Proxy({}, {get(_self,k){
 if(k==='then')return resolve=>{
 const data=table==='mail_accounts'?[acc]:table==='mail_messages'?single?{body_text:selected==='id-last'?'Original selected document is English.':'Another ordinary English email.'}:head?[]:list:single?null:[]
 if(table==='mail_messages'&&single)bodyReads.push(selected)
 resolve({data,count:100,error:null})
 }
 return (...a)=>{if(k==='select'){columns=a[0];head=!!a[1]?.head}if(k==='maybeSingle')single=true;if(k==='eq'&&a[0]==='id')selected=a[1];return q}
 }});return q}
globalThis.__mailClient={from:query,rpc:async()=>({data:[]}),channel:()=>({on(_event,_spec,callback){realtime=callback;return this},subscribe(){return this}}),removeChannel:()=>{},auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}}
globalThis.fetch=async(url,init)=>{
 const body=JSON.parse(init.body);requests.push([url,body])
 if(url.endsWith('/mail-document')){
  if(body.action==='capabilities')return Response.json({document_version:'mail-document-v1',inline_png:true,node_translation:false})
  assert.equal(body.action,'read_document')
  return Response.json({document:doc,document_hash:hash,archive_state:'mime',original_available:true})
 }
 assert.equal(url,'https://fixture.invalid/functions/v1/mail-auto-translate')
 if(body.action==='capabilities')return Response.json({schema:1,dedicated_models:true,personal_translate_only:true,translate_only:true,manual_document:true,retry_document:true})
 if(body.action==='cached_document'){assert.equal(body.message_id,'id-review');return Response.json({status:'needs_review',complete:false})}
 if(body.action==='retry_document'){assert.equal(body.message_id,'id-retry');retried=true;return Response.json({status:'pending',complete:false,more:true})}
 assert.equal(body.action,'manual_document')
 if(body.message_id==='id-review')return Response.json({status:'needs_review',complete:false})
 if(body.message_id==='id-retry'&&!retried)return Response.json({status:'retry_required',complete:false})
 return Response.json({status:'translated',complete:true,source_hash:sourceHash,document_hash:body.message_id==='id-graphic'?hash:'c'.repeat(64),translation:'Safe flat translation',translation_map:{t0:'图文报告：',t1:'图后文字',t2:'表格单元'}})
}
const bundle=await build({entryPoints:['src/components/AcademicMailCenter.tsx'],bundle:true,platform:'node',format:'cjs',write:false,jsx:'automatic',loader:{'.css':'empty'},external:['react','react-dom','react/jsx-runtime'],define:{'import.meta.env.VITE_SUPABASE_URL':'"https://fixture.invalid"'},plugins:[{name:'fake-client',setup(b){b.onResolve({filter:/lib[\\/]supabase$/},()=>({path:'client',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase=globalThis.__mailClient'}))}}]})
const mod={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(req,mod,mod.exports)
const root=createRoot(document.querySelector('#root'));await act(async()=>root.render(React.createElement(mod.exports.default,{userId:'synthetic-owner'})))
const button=text=>[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===text)
const select=subject=>act(async()=>[...document.querySelectorAll('.am-message')].find(x=>x.textContent.includes(subject)).click())
await select('Graphic original');await act(async()=>new Promise(resolve=>setTimeout(resolve,30)))
assert.equal(document.querySelectorAll('.am-original-col img').length,1)
assert.equal(document.querySelector('.am-original-col img').getAttribute('src'),'data:image/png;base64,'+png)
assert.equal(document.querySelector('.am-original-col td').colSpan,2)
await act(async()=>button('对照').click())
assert.match(document.querySelector('.am-translation-col').textContent,/图文报告/)
assert.match(document.querySelector('.am-translation-col td').textContent,/表格单元/)
assert.equal(document.querySelector('.am-translation-col img').getAttribute('src'),'data:image/png;base64,'+png)
assert.equal(document.querySelector('.am-translation-col a').getAttribute('href'),'https://example.org/article')
assert.match(document.querySelector('.am-translation-col a').textContent,/Source link/)
assert.equal(requests.filter(([u,b])=>b.action==='manual_document').length,1)
await act(async()=>button('对照').click());await act(async()=>button('对照').click())
assert.equal(requests.filter(([u,b])=>b.action==='manual_document').length,1)
await select('Changed original');await act(async()=>new Promise(resolve=>setTimeout(resolve,30)))
await act(async()=>button('对照').click())
assert.match(document.querySelector('.am-translation-col').textContent,/Safe flat translation/)
assert.equal(document.querySelectorAll('.am-translation-col img').length,0)
assert.equal(document.querySelectorAll('.am-original-col img').length,1)
await select('Unconfirmed original');await act(async()=>new Promise(resolve=>setTimeout(resolve,30)))
await act(async()=>button('对照').click())
assert.match(document.querySelector('.am-translation-col').textContent,/翻译结果未确认/)
const reviewSent=requests.filter(([u,b])=>b.action==='manual_document').length
await act(async()=>button('查看译文').click())
assert.equal(requests.filter(([u,b])=>b.action==='manual_document').length,reviewSent)
assert.equal(requests.filter(([u,b])=>b.action==='cached_document').length,1)
await select('Recoverable original');await act(async()=>new Promise(resolve=>setTimeout(resolve,30)))
await act(async()=>button('对照').click());assert.match(document.querySelector('.am-translation-col').textContent,/翻译未发送/)
const retrySent=requests.filter(([u,b])=>b.action==='manual_document').length
await act(async()=>button('重试翻译').click())
assert.ok(button('继续翻译'));assert.equal(requests.filter(([u,b])=>b.action==='manual_document').length,retrySent)
assert.equal(requests.filter(([u,b])=>b.action==='retry_document').length,1)
await act(async()=>button('继续翻译').click())
assert.match(document.querySelector('.am-translation-col').textContent,/Safe flat translation/)
assert.ok(requests.every(([url])=>/fixture\.invalid\/functions\/v1\/(mail-document|mail-auto-translate)$/.test(url)))
await act(async()=>root.unmount());dom.window.close()
console.log('React structured email: same inline image and table, mapped source text, original links preserved; mismatched document hash falls back to flat translation. No real network.')
