import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../supabase/functions/mail-cloud-collector/index.ts',import.meta.url),'utf8')
const begin=source.indexOf(' const prior=rows.data')
const end=source.indexOf(' try{\n  const result=account.provider',begin)
assert.ok(begin>=0&&end>begin)
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor
const claim=new AsyncFunction('rows','admin','apiResponse',source.slice(begin,end)+'\nreturn {claimed:true,account:account.id}')
function fixture(overrides={}){
 const db={id:'a',user_id:'u',enabled:true,cloud_state:'ready',last_checked_at:null,...overrides}
 let writes=0
 const admin={from(name){assert.equal(name,'mail_accounts');let cond=[],patch={}
  const q={update(p){patch=p;return q},eq(k,v){cond.push(x=>x[k]===v);return q},is(k,v){cond.push(x=>x[k]===v);return q},select(){return q},async maybeSingle(){if(cond.every(x=>x(db))){Object.assign(db,patch);writes++;return {data:{id:db.id}}}return {data:null}}}
  return q}}
 const run=(rows)=>claim({data:rows},admin,x=>x)
 return {db,run,writes:()=>writes}
}
test('two callers with identical stale snapshot claim exactly once',async()=>{
 const f=fixture(),old={...f.db}
 const outcomes=await Promise.all([f.run([old]),f.run([old])])
 assert.equal(outcomes.filter(x=>x.claimed).length,1)
 assert.equal(outcomes.filter(x=>x.recently_checked).length,1)
 assert.equal(f.writes(),1)
 assert.equal((await f.run([{...f.db}])).recently_checked,true)
})
test('stale ownership or state can never claim',async()=>{
 const f=fixture()
 assert.equal((await f.run([{...f.db,user_id:'other'}])).recently_checked,true)
 f.db.enabled=false
 assert.equal((await f.run([{...f.db,enabled:true}])).recently_checked,true)
 assert.equal(f.writes(),0)
})
test('old scan permits explicit new collection without replaying an active scan',async()=>{
 const f=fixture({last_checked_at:new Date(Date.now()-361000).toISOString()})
 assert.equal((await f.run([{...f.db}])).claimed,true)
 assert.equal((await f.run([{...f.db}])).recently_checked,true)
 assert.equal(f.writes(),1)
})
test('empty selection never writes',async()=>{
 const f=fixture()
 assert.deepEqual(await f.run([]),{checked:0,processed:0,recently_checked:false})
 assert.equal(f.writes(),0)
})
