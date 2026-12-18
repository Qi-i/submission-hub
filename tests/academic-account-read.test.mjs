import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { transform } from 'esbuild'

// Run the production read logic against the same PostgREST query contract.
const js = await readFile(new URL('../src/lib/academic-account-data.ts',import.meta.url),'utf8')
const compiled=await transform(js.replace("import { supabase } from './supabase'","const supabase=globalThis.__academicFixture"),{loader:'ts',format:'esm',target:'es2022'})
let pages=[],calls=[]
globalThis.__academicFixture={from(table){
  assert.equal(table,'journal_profiles')
  return {select(a,o){assert.equal(a,'*');assert.equal(o.count,'exact');return this},
    eq(k,v){assert.equal(k,'user_id');assert.equal(v,'fixture-owner');return this},
    order(k){assert.equal(k,'id');return this},range(a,b){calls.push([a,b]);return pages.shift()}}
}}
const {readRecentAcademicRows}=await import('data:text/javascript;base64,'+Buffer.from(compiled.code).toString('base64'))
const row=(id,updated_at='2026-01-01')=>({id,updated_at})
const page=(data,count)=>({data,count,error:null})
const run=()=>readRecentAcademicRows('journal_profiles','fixture-owner')
pages=[page([row('a'),row('b')],3),page([row('c','2026-03-01')],3)]
assert.deepEqual((await run()).map(r=>r.id),['c','a','b'])
assert.deepEqual(calls,[[0,249],[2,251]])
for (const next of [2,4]) {
  pages=[page([row('a')],3),page([row('b')],next)]
  await assert.rejects(run(),/发生变化/)
}
pages=[page([row('a')],2),page([row('a')],2)]
await assert.rejects(run(),/发生变化/)
pages=[page([row('a')],2),page([],2)]
await assert.rejects(run(),/不完整/)
pages=[page([row('a')],undefined),page([],undefined)]
assert.equal((await run()).length,1)
console.log('Academic account reads: capped pagination, full re-sort, count changes, repeated IDs, truncated and uncounted pages checked.')
