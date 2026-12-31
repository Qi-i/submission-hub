import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dedicatedRoute,allowedPayload,runTranslation} from '../supabase/functions/_shared/mail-auto-policy.mjs';
const id='01234567-0123-4123-8123-0123456789ab',rev='11234567-0123-4123-8123-0123456789ab',owner='owner';
const pref={ai_task_routes:{mail_translation:{routes:['endpoint:'+id]}}};
const row={id,config_revision:rev,user_id:owner,model:'magic-translate-gpt',key_ready:true,last_test_status:'ok',declared_free:true,allow_paid:false,api_protocol:'chat'};
test('Translate is exact, tested, private, explicitly selected and free; no inherited/alternate route',()=>{
 assert.ok(dedicatedRoute(owner,pref,row));for(const delta of [{user_id:'other'},{model:'DeepSeek-V4.1'},{model:'magic-thinking-gpt'},{declared_free:false},{allow_paid:true},{last_test_status:'failed'},{config_revision:''},{api_protocol:'vision'},{key_ready:false}])assert.equal(dedicatedRoute(owner,pref,{...row,...delta}),false);
 assert.equal(dedicatedRoute(owner,{ai_task_routes:{}},row),false);
});
function setup(extra={}){
 let parts=[],sends=0,claims=0;const ctx={key:'hash',documentHash:'doc',batches:[[{id:'t1',text:'Review the revision.'}]],route:row,mode:'structured',opted:true,important:true,language:'en',...extra};
 const deps={context:async()=>ctx,read:async()=>structuredClone(parts),claim:async(c,i)=>{if(parts.some(r=>r.part===i))return null;claims++;parts.push({part:i,state:'working'});return 'lease';},send:async()=>{sends++;return '[{"id":"t1","text":"请审阅修订稿。"}]';},validate:(_,v)=>Object.fromEntries(JSON.parse(v).map(x=>[x.id,x.text])),finish:async(c,i,l,m)=>{parts[i]={part:i,state:'done',mapping:m};return true;}};
 const go=(action='auto_important',d=deps)=>runTranslation({action,message_id:id,target_language:'zh'},d);
 return {ctx,deps,go,stats:()=>[claims,sends]};
}
test('cache-only miss makes zero claims and zero requests',async()=>{const x=setup();assert.deepEqual(await x.go('cached_translation'),{status:'miss',complete:false,eligible:true});assert.deepEqual(x.stats(),[0,0]);});
test('no sends: Chinese, unknown, normal, disabled, wrong route',async()=>{for(const delta of [{language:'zh'},{language:'und'},{important:false},{opted:false},{route:null}]){const x=setup(delta);assert.equal((await x.go()).status,'ineligible');assert.deepEqual(x.stats(),[0,0]);}});
test('Japanese/other/mixed: signed budget claim and hash-bound result, subsequent cache read silent',async()=>{for(const language of ['en','ja','other','mixed']){const x=setup({language});assert.equal((await x.go()).status,'translated');let cached=await x.go('cached_translation');assert.equal(cached.status,'cached');assert.equal(cached.document_hash,'doc');assert.equal(cached.translation_map.t1,'请审阅修订稿。');assert.deepEqual(x.stats(),[1,1]);}});
test('parallel tabs, cron and manual share one part',async()=>{const x=setup();await Promise.all([x.go(),x.go(),x.go('manual_document')]);assert.deepEqual(x.stats(),[1,1]);});
test('lost response cannot silently spend twice',async()=>{const x=setup();let n=0;await assert.rejects(()=>x.go('auto_important',{...x.deps,send:async()=>{n++;throw Error('timeout');}}));assert.equal((await x.go()).status,'pending');assert.equal(n,1);});
test('budget refusal prevents provider request',async()=>{let x=setup();assert.equal((await x.go('auto_important',{...x.deps,claim:async()=>null})).status,'pending');assert.equal(x.stats()[1],0);});
test('spoofed owner, text, route, mode and free flags rejected',()=>{for(const k of ['user_id','owner_id','text','html','model','paid','important','document_hash'])assert.ok(!allowedPayload({action:'auto_important',message_id:id,target_language:'zh',[k]:'spoof'}));});
test('explicit Compare can translate non-important foreign mail but automatic cannot',async()=>{let x=setup({opted:false,important:false});assert.equal((await x.go()).status,'ineligible');assert.equal((await x.go('manual_document')).status,'translated');});
