import test from 'node:test'
import assert from 'node:assert/strict'
import {applyAcademicDelta,knownAcademicRecords,createAcademicDeltaCache} from '../src/lib/academic-delta.mjs'
const owner='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',entity='papers'
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0')
const row=(n,d='a',who=owner)=>({digest:d.repeat(64),row:{id:id(n),user_id:who,title:'Synthetic '+n}})
const reply=(count,upserts=[],removed=[],extra={})=>({protocol:1,complete:true,owner,entity,count,upserts,removed,...extra})
test('initial, unchanged, new, edited and removed records preserve exact inventory',()=>{
  const initial=applyAcademicDelta(new Map(),reply(2,[row(3),row(4)]),owner,entity)
  assert.equal(knownAcademicRecords(initial)[id(3)],'a'.repeat(64))
  const unchanged=applyAcademicDelta(initial,reply(2),owner,entity)
  assert.equal(unchanged.get(id(3)),initial.get(id(3)))
  const changed=applyAcademicDelta(initial,reply(2,[row(4,'b'),row(5)],[id(3)]),owner,entity)
  assert.equal(changed.has(id(3)),false);assert.equal(changed.get(id(4)).digest,'b'.repeat(64));assert.equal(changed.has(id(5)),true)
  assert.equal(initial.size,2);assert.equal(initial.has(id(3)),true)
})
test('reject partial, duplicate, foreign, malformed and mismatched responses without mutation',()=>{
  const base=applyAcademicDelta(new Map(),reply(1,[row(3)]),owner,entity)
  for(const bad of [reply(0,[],[],{complete:false}),reply(0),reply(0,[],[id(4)]),reply(1,[row(3),row(3)]),reply(1,[row(3)], [id(3)]),reply(2,[row(4,'a',other)]),reply(1,[],[],{owner:other}),reply(1,[],[],{entity:'research_topics'}),reply(1,[row(3,'z')])])assert.throws(()=>applyAcademicDelta(base,bad,owner,entity))
  assert.equal(base.size,1);assert.equal(base.get(id(3)).digest,'a'.repeat(64))
})
test('session switch, out-of-order responses and cache size limit',()=>{
  const cache=createAcademicDeltaCache();cache.activate(owner)
  const first=cache.begin(owner,entity),second=cache.begin(owner,entity)
  const a=applyAcademicDelta(first.base,reply(1,[row(3)]),owner,entity),b=applyAcademicDelta(second.base,reply(1,[row(4)]),owner,entity)
  assert.equal(cache.publish(second,b),true);assert.equal(cache.publish(first,a),false)
  assert.deepEqual(knownAcademicRecords(cache.begin(owner,entity).base),{[id(4)]:'a'.repeat(64)})
  cache.activate(other);assert.equal(cache.owns(second),false);assert.equal(cache.begin(owner,entity),null);assert.equal(cache.publish(second,b),false);assert.equal(cache.begin(other,entity).base.size,0)
  cache.activate(owner);const large=cache.begin(owner,entity);const entry=row(9);entry.row.title='x'.repeat(4*1024*1024)
  assert.equal(cache.publish(large,applyAcademicDelta(large.base,reply(1,[entry]),owner,entity)),true);assert.equal(cache.begin(owner,entity).base.size,0)
})
