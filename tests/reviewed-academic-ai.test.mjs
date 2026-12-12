import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
import * as schema from '../supabase/functions/_shared/ai-business-intake.mjs'
const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222'
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
let actor=owner,writes=0,loseAck=false,records=[]
const db={auth:{getUser:async()=>({data:{user:{id:actor}},error:null})},from(table){return {
 select(){let scope;return {eq(key,v){assert.equal(key,'user_id');scope=v;return this},in(key,ids){assert.equal(key,'id');return Promise.resolve({data:records.filter(r=>r.table===table&&r.user_id===scope&&ids.includes(r.id)),error:null})}}},
 insert(rows){return {async select(){writes++;assert.ok(rows.every(r=>r.user_id===actor));records.push(...rows.map(r=>({...r,table})));if(loseAck)throw Error('network lost after insert');return {data:rows,error:null}}}}
}}}
const cache=new Map()
function load(name){
 if(cache.has(name))return cache.get(name)
 const module={exports:{}}
 cache.set(name,module.exports)
 const path=new URL('../src/'+name+'.ts',import.meta.url)
 const source=readFileSync(path,'utf8')
 new Function('module','exports','require',ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(module,module.exports,dep=>{
  if(dep==='../lib/supabase')return {supabase:db}
  if(dep.endsWith('ai-business-intake.mjs'))return schema
  if(dep==='../lib/preparation')return load('lib/preparation')
  if(dep.startsWith('./qihub'))return load('integrations/'+dep.slice(2))
  throw Error('Unexpected import '+dep)
 })
 cache.set(name,module.exports)
 return module.exports
}
const {reviewedAcademicFields,commitReviewedAcademic}=load('integrations/reviewedAcademicAi')
const {appendBusinessAiImages}=load('lib/businessAiImages')
const mib=1024*1024,first={type:'image/png',size:3*mib},second={type:'image/jpeg',size:3*mib},small={type:'image/webp',size:1}
const original=[first]
assert.deepEqual(appendBusinessAiImages(original,[second]),[first,second])
assert.deepEqual(appendBusinessAiImages(original,[]),original)
assert.throws(()=>appendBusinessAiImages([first,second],[small]))
assert.throws(()=>appendBusinessAiImages(original,[{type:'image/png',size:3*mib+1}]))
assert.throws(()=>appendBusinessAiImages(original,[{type:'image/gif',size:1}]))
assert.throws(()=>appendBusinessAiImages(original,[{type:'image/png',size:0}]))
assert.equal(appendBusinessAiImages([],Array(6).fill(small)).length,6)
assert.throws(()=>appendBusinessAiImages(Array(6).fill(small),[small]))
assert.deepEqual(original,[first])
const paper={title:'Sample',status:'submitted',reminder_level:'none',authors:'A\nB',revision_round:'1',apc_amount:'12.50',submitted_date:'2026-12-10',id:'forged',user_id:other}
const p=reviewedAcademicFields('paper',paper)
assert.deepEqual(p.authors,['A','B']);assert.equal(p.revision_round,1);assert.equal(p.apc_amount,12.5);assert.equal(p.prev_id,null);assert.equal(p.id,undefined);assert.equal(p.user_id,undefined)
assert.throws(()=>reviewedAcademicFields('paper',{...paper,submitted_date:'2026-02-31'}))
assert.throws(()=>reviewedAcademicFields('paper',{...paper,status:null}))
assert.throws(()=>reviewedAcademicFields('paper',{...paper,revision_round:'1.5'}))
const topic=reviewedAcademicFields('topic',{title:'Topic',status:'idea',priority:'medium',links:'Ref | https://example.com'})
assert.deepEqual(topic.links,[{label:'Ref',url:'https://example.com'}])
const journal=reviewedAcademicFields('journal',{name:'Journal',oa_type:'unknown',risk_level:'normal',priority:'medium',acceptance_rate:'20',impact_factor:'3.5'})
assert.equal(journal.acceptance_rate,20);assert.equal(journal.is_favorite,false)
const manuscript=reviewedAcademicFields('manuscript',{title:'Draft',stage:'writing',article_type:'Research Article',language:'en',current_word_count:'100'})
assert.equal(manuscript.current_word_count,100);assert.ok(manuscript.checklist.length>0);assert.equal(manuscript.submitted_paper_id,null)
assert.throws(()=>reviewedAcademicFields('manuscript',{title:'Draft',stage:'submitted'}))
const batch=[{id,values:paper}]
loseAck=true
assert.deepEqual(await commitReviewedAcademic('paper',owner,batch),[id]);assert.equal(writes,1)
assert.deepEqual(await commitReviewedAcademic('paper',owner,batch),[id]);assert.equal(writes,1)
actor=other;await assert.rejects(()=>commitReviewedAcademic('paper',owner,batch));assert.equal(writes,1)
actor=owner;await assert.rejects(()=>commitReviewedAcademic('paper',owner,[{id,values:{...paper,title:'Changed'}}]));assert.equal(writes,1)
await assert.rejects(()=>commitReviewedAcademic('paper',owner,[{id,values:{...paper,revision_round:'2'}}]));assert.equal(writes,1)
console.log('Reviewed academic AI: four domain validators, owner, malformed fields and uncertain receipt replay passed')
