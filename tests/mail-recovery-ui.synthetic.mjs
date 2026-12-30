// Run with JSDOM_PATH pointing to an offline jsdom installation if not installed locally.
// Instantiate the real screen, dispatch DOM click events, and fake every backend dependency.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import React,{act} from 'react';
import {createRoot} from 'react-dom/client';
const req=createRequire(import.meta.url),{JSDOM}=req(process.env.JSDOM_PATH||'jsdom');
const dom=new JSDOM('<div id="root"></div>',{url:'https://fixture.invalid/'});
globalThis.window=dom.window;globalThis.document=dom.window.document;globalThis.IS_REACT_ACT_ENVIRONMENT=true;
const records=[{id:'demo01',provider:'gmail',enabled:true,cloud_state:'error',last_error:'IMAP LOGIN command timed out',last_sync_at:'2026-11-07T00:00:00Z',last_checked_at:'2026-11-07T01:00:00Z',imap_host:'imap.example.org',consecutive_failures:1},{id:'manual',cloud_state:'not_configured',provider:'outlook',enabled:true,last_sync_at:'2026-10-01T00:00:00Z'}].map(a=>({...a,address:a.id+'@example.org',display_name:a.id}));
let reads=0;let waiting=null,fail=false,collectorFail=true;const calls=[];
const query=(table)=>{reads++;let single=false;const wrapped=new Proxy({}, {get:(_self,k)=>{
 if(k==='then')return (resolve,reject)=>{const finish=()=>resolve({data:table==='mail_accounts'?records:single?null:[],error:fail?{message:'synthetic offline'}:null,count:0});
 if(waiting&&table==='mail_accounts')waiting.push(finish);else finish()};
 if(k==='maybeSingle')return ()=>{single=true;return wrapped};return ()=>wrapped;}});
 return wrapped};
globalThis.__mailClient={from:query,rpc:async()=>({data:[]}),channel:()=>({on(){return this},subscribe(){return this}}),removeChannel:()=>{},auth:{getSession:async()=>({data:{session:{access_token:'fixture'}}})}};
globalThis.fetch=async(url,init)=>{assert.equal(url,'https://fixture.invalid/functions/v1/mail-cloud-collector');calls.push(JSON.parse(init.body));if(collectorFail)return Response.json({checked:1,error:'IMAP LOGIN command timed out private-fixture'});records[0].cloud_state='ready';records[0].last_error=null;return Response.json({checked:1,processed:0,folders:2})};
const bundle=await build({entryPoints:['src/components/AcademicMailCenter.tsx'],bundle:true,platform:'node',format:'cjs',write:false,jsx:'automatic',loader:{'.css':'empty'},external:['react','react-dom','react/jsx-runtime'],define:{'import.meta.env.VITE_SUPABASE_URL':'"https://fixture.invalid"'},plugins:[{name:'fake-client',setup(b){b.onResolve({filter:/lib\/supabase$/},()=>({path:'client',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:'export const supabase=globalThis.__mailClient'}));}}]});
const mod={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(req,mod,mod.exports);
const root=createRoot(document.querySelector('#root'));await act(async()=>root.render(React.createElement(mod.exports.default,{userId:'worker-fixture'})));
const beforeFocus=reads;await act(async()=>{window.dispatchEvent(new window.Event('focus'));document.dispatchEvent(new window.Event('visibilitychange'))});assert.equal(reads,beforeFocus);
const button=label=>Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===label);
await act(async()=>button('邮箱与同步').click());
const ref=document.querySelector('button[aria-label="刷新数据"]');assert.ok(ref);waiting=[];
await act(async()=>ref.click());assert.equal(ref.disabled,true);assert.match(document.body.textContent,/正在刷新/);assert.equal(calls.length,0);
await act(async()=>{const list=waiting;waiting=null;list.forEach(f=>f())});assert.equal(ref.disabled,false);assert.match(document.body.textContent,/已刷新连接状态/);
fail=true;await act(async()=>ref.click());fail=false;assert.match(document.body.textContent,/读取失败|刷新失败/);
assert.equal(button('修改连接 / 授权码'),undefined)
await act(async()=>button('设置').click());assert.equal(document.querySelector('[role=dialog] input[type=password]'),null);assert.equal(button('编辑连接'),undefined);assert.equal(calls.length,0);
await act(async()=>document.querySelector('button[aria-label="关闭邮箱设置"]').click());
await act(async()=>button('重连并收取').click());assert.deepEqual(calls,[{account_id:'demo01'}]);assert.match(document.body.textContent,/未完成/);assert.doesNotMatch(document.body.textContent,/private-fixture/);
collectorFail=false
await act(async()=>button('重连并收取').click());assert.deepEqual(calls,[{account_id:'demo01'},{account_id:'demo01'}]);assert.match(document.body.textContent,/已收取：新增 0 封，检查 2 个文件夹/);
assert.ok(button('Microsoft 授权'));assert.equal(calls.length,2);
await act(async()=>root.unmount());dom.window.close();console.log('Synthetic DOM: refresh pending, success, failure; unchanged-secret reconnect, existing-account reset held, independent manual Outlook all passed; no real network.');
