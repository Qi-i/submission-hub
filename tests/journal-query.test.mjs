import assert from 'node:assert/strict';
import {buildJournalIndex,selectJournalIndex,readAllById,catalogPage} from '../src/lib/journal-query.mjs';
const rows=[{id:'2',name:'Earth Science',publisher:'Wiley',issn:'1234-567X',selection_tags:['滑坡'],priority:'low'},{id:'1',name:'地质学报',name_zh:'地质学报',priority:'high',is_favorite:true,subject_tags:['滑坡']},{id:'3',name:'EARTH SCIENCE',priority:'critical'}];
const index=buildJournalIndex(rows);assert.deepEqual(selectJournalIndex(index,'Ｅａｒｔｈ 滑坡').map(x=>x.id),['2']);assert.deepEqual(selectJournalIndex(index,'1234567x').map(x=>x.id),['2']);assert.deepEqual(selectJournalIndex(index,'滑坡',true).map(x=>x.id),['1']);assert.deepEqual(selectJournalIndex(index,'').map(x=>x.id),['1','3','2']);assert.equal(rows[0].id,'2');
const many=Array.from({length:1251},(_,i)=>({id:String(i).padStart(5,'0')}));let calls=0;const result=await readAllById(async(cursor,size)=>{calls++;return many.filter(x=>cursor===null||x.id>cursor).slice(0,Math.min(size,200))});assert.deepEqual(result,many);assert.equal(calls,8);
await assert.rejects(readAllById(async()=>[{id:'1'}]),/Non-monotonic/);
await assert.rejects(readAllById(async()=>{throw Error('offline')}),/offline/);
console.log('journal query: multi-token search, ISSN, stable sorting, 1251 capped-page rows and failed reads passed');

for(const n of [0,1,59,60,61,1251]){const rows=Array.from({length:n},(_,i)=>i);const first=catalogPage(rows,0);const combined=Array.from({length:first.pages},(_,p)=>catalogPage(rows,p).items).flat();assert.deepEqual(combined,rows);assert.equal(catalogPage(rows,9999).page,first.pages-1);assert.ok(first.items.length<=60);}
console.log('catalog render window: no omissions, stable order and clamped page');

import {reconcilePendingCatalog,definitiveLegacySchemaError} from '../src/lib/journal-query.mjs';
const candidate={id:'pending-id',name:' Earth Science '};const identity=name=>name.trim().toLowerCase();
assert.deepEqual(reconcilePendingCatalog([], [candidate],identity),[candidate]);
assert.deepEqual(reconcilePendingCatalog([{id:'other',name:'EARTH SCIENCE'}],[candidate],identity),[]);
assert.deepEqual(reconcilePendingCatalog([{id:'pending-id',name:'Renamed'}],[candidate],identity),[]);
assert.equal(definitiveLegacySchemaError({code:'PGRST204'}),true);assert.equal(definitiveLegacySchemaError({code:'23505'}),false);assert.equal(definitiveLegacySchemaError({message:'timeout'}),false);
console.log('pending automatic catalogue identities and definitive schema error checks passed');

import {automaticJournalId,automaticJournalIntentStore} from '../src/lib/journal-query.mjs';
import {webcrypto} from 'node:crypto';
const stableId=await automaticJournalId('owner-a','earth science',webcrypto.subtle);
assert.match(stableId,/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
assert.equal(await automaticJournalId('owner-a','earth science',webcrypto.subtle),stableId);
assert.notEqual(await automaticJournalId('owner-b','earth science',webcrypto.subtle),stableId);
assert.notEqual(await automaticJournalId('owner-a','earth sciences',webcrypto.subtle),stableId);
const backing=new Map();const storage={getItem:k=>backing.get(k)??null,setItem:(k,v)=>backing.set(k,v),removeItem:k=>backing.delete(k)};
const firstStore=automaticJournalIntentStore('owner-a',storage);assert.equal(firstStore.mark(stableId),true);
assert.equal(automaticJournalIntentStore('owner-a',storage).has(stableId),true);
assert.equal(automaticJournalIntentStore('owner-b',storage).has(stableId),false);
assert.equal([...backing.values()][0],'pending');assert.ok(!JSON.stringify([...backing]).includes('earth science'));
firstStore.clear(stableId);assert.equal(firstStore.has(stableId),false);
assert.equal(automaticJournalIntentStore('owner-a',{...storage,setItem(){throw Error('quota')}}).mark(stableId),false);
console.log('Stable automatic journal identity, owner-scoped durable intent and storage-failure checks passed');
