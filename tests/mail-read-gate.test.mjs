import assert from 'node:assert/strict';
import {createReadGate,deriveMailFilterIds,createCoalescedRefresh,createMailBodyCache,classifyMailUpdate,mailMutationNeedsRefresh} from '../src/lib/mail-read-gate.mjs';
const gate=createReadGate();
const first=gate.begin('owner-a:all:0');assert.ok(gate.owns(first,'owner-a:all:0'));
const second=gate.begin('owner-a:all:0');assert.equal(first.controller.signal.aborted,true);assert.equal(gate.owns(first,first.key),false);assert.ok(gate.owns(second,second.key));
assert.equal(gate.owns(second,'owner-b:all:0'),false);gate.cancel();assert.equal(second.controller.signal.aborted,true);
const newest=gate.begin('owner-b:all:2');assert.ok(gate.owns(newest,newest.key));
const folders=[{id:'z',name:'征稿推广'},{id:'a',name:'论文'},{id:'b',name:'广告'}];
assert.deepEqual(deriveMailFilterIds(folders,['a','z','a','deleted','unfiled']),{typeIds:['a','z'],adIds:['b','z']});
assert.deepEqual(deriveMailFilterIds([...folders].reverse(),['z','a']),deriveMailFilterIds(folders,['a','z']));
console.log('mail request gate: cancellation, owner/filter isolation and stable folder signatures passed');

// Deterministic fake timer: a burst cannot starve or overlap refreshes.
const pendingTimers=new Map();let nextTimer=0,runs=0,errors=0,finish,fail;
const refresh=createCoalescedRefresh(()=>{runs++;return new Promise((resolve,reject)=>{finish=resolve;fail=reject})},()=>{errors++},fn=>{pendingTimers.set(++nextTimer,fn);return nextTimer},id=>pendingTimers.delete(id));
function fire(){const [id,fn]=pendingTimers.entries().next().value;pendingTimers.delete(id);return fn()}
for(let i=0;i<1000;i++)refresh.request();
assert.equal(pendingTimers.size,1);
const firstBatch=fire();assert.equal(runs,1);
for(let i=0;i<1000;i++)refresh.request();
assert.equal(pendingTimers.size,0);finish();await firstBatch;
assert.equal(pendingTimers.size,1);
const secondBatch=fire();assert.equal(runs,2);fail(Error('synthetic'));await secondBatch;assert.equal(errors,1);
refresh.request();assert.equal(pendingTimers.size,1);refresh.dispose();assert.equal(pendingTimers.size,0);
refresh.request();assert.equal(pendingTimers.size,0);
const duringDispose=createCoalescedRefresh(async()=>{throw Error('disposed')},()=>{throw Error('stale callback')},fn=>{pendingTimers.set(++nextTimer,fn);return nextTimer},id=>pendingTimers.delete(id));
duringDispose.request();const lastBatch=fire();duringDispose.dispose();await lastBatch;
assert.equal(pendingTimers.size,0);
console.log('mail refresh batching: bursts, trailing work, failure recovery and disposal passed');

let clock=0;
const bodies=createMailBodyCache({maxEntries:2,maxChars:8,ttl:100,now:()=>clock});
bodies.set('a','aaa');bodies.set('b','bbb');
assert.equal(bodies.get('a'),'aaa');
bodies.set('c','cc');assert.equal(bodies.get('b'),undefined,'evict least recently used body');
assert.equal(bodies.get('a'),'aaa');assert.equal(bodies.get('c'),'cc');
bodies.invalidate('a');assert.equal(bodies.get('a'),undefined);
bodies.set('empty','');assert.equal(bodies.get('empty'),'','empty body is a valid cache hit');
bodies.set('too-large','123456789');assert.equal(bodies.get('too-large'),undefined);
clock=100;assert.equal(bodies.get('c'),undefined,'expired body must be reread');
bodies.set('d','12345678');bodies.set('e','1');assert.equal(bodies.get('d'),undefined,'respect total character budget');
bodies.clear();assert.equal(bodies.get('e'),undefined);
console.log('mail body cache: reuse, LRU, empty bodies, expiry, explicit invalidation and memory bounds passed');

const old=Object.fromEntries(["account_id","subject","sender_name","sender_address","received_at","first_folder","last_folder","storage_tier","category","importance","ai_category","ai_priority","review_response","virtual_folder_id","user_labels"].map(key=>[key,null]));
assert.deepEqual(classifyMailUpdate(old,{...old,user_note:'edited',body_text:'same'},'same'),{body:'same',text:'same',refresh:false});
assert.equal(classifyMailUpdate(old,{...old,body_text:'new'},'same',true).refresh,true);
assert.equal(classifyMailUpdate(old,{...old},'same').body,'unknown');
assert.equal(classifyMailUpdate(old,{...old,body_text:'same',user_labels:['research']},'same').refresh,true);
assert.equal(classifyMailUpdate(undefined,{...old,body_text:'same'},'same').refresh,true);
assert.equal(mailMutationNeedsRefresh({user_note:'note'}),false);
assert.equal(mailMutationNeedsRefresh({user_labels:['review']}),true);
