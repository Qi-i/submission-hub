import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { test } from 'node:test'

const moduleUrl=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64')
async function loadTs(name,replacements={}){
  const source=await readFile(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8')
  let code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
  for(const [key,value] of Object.entries(replacements))code=code.replaceAll('"'+key+'"',JSON.stringify(value)).replaceAll("'"+key+"'",JSON.stringify(value))
  return moduleUrl(code)
}
const mockUrl=moduleUrl('export const supabase={from:(...args)=>globalThis.__academicTestFrom(...args)}')
const queryUrl=new URL('../src/lib/journal-query.mjs',import.meta.url).href
const autoUrl=await loadTs('journal-auto-catalog')
const {readAcademicRows}=await import(await loadTs('academic-read',{'./supabase':mockUrl,'./journal-query.mjs':queryUrl}))
const {reconcileAcademicCatalog}=await import(await loadTs('academic-catalog',{'./supabase':mockUrl,'./journal-auto-catalog':autoUrl,'./journal-query.mjs':queryUrl}))

test('owner-filtered read continues past a short server-capped page',async()=>{
  const records=Array.from({length:7},(_,i)=>({id:'id-'+i,user_id:'owner-a'}))
  let count=0
  globalThis.__academicTestFrom=table=>{
    assert.equal(table,'papers')
    let cursor=null,owner
    const q={select(){return q},eq(k,v){assert.equal(k,'user_id');owner=v;return q},order(k,v){assert.equal(k,'id');assert.equal(v.ascending,true);return q},limit(){return q},gt(k,v){cursor=v;return q},then(ok){count++;return Promise.resolve({data:records.filter(row=>row.user_id===owner&&(!cursor||row.id>cursor)).slice(0,2),error:null}).then(ok)}}
    return q
  }
  assert.deepEqual(await readAcademicRows('papers','owner-a'),records)
  assert.equal(count,5)
})
test('owner mismatch, superseded read and failed page reject',async()=>{
  function install(result,onRead=()=>{}){globalThis.__academicTestFrom=()=>{const q={select(){return q},eq(){return q},order(){return q},limit(){return q},then(ok){onRead();return Promise.resolve(result).then(ok)}};return q}}
  install({data:[{id:'id-1',user_id:'owner-b'}]})
  await assert.rejects(readAcademicRows('papers','owner-a'),/owner mismatch/)
  let current=true
  install({data:[]},()=>{current=false})
  await assert.rejects(readAcademicRows('papers','owner-a','*',()=>current),/superseded/)
  install({data:null,error:Error('synthetic page failure')})
  await assert.rejects(readAcademicRows('papers','owner-a'),/synthetic page failure/)
})
test('two workspaces share stable automatic IDs and durable ambiguous-write intent',async()=>{
  const items=new Map()
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)}})
  let writes=0
  globalThis.__academicTestFrom=table=>{assert.equal(table,'journal_profiles');return{insert(rows){writes++;assert.equal(rows.length,1);return{select:async()=>({error:{code:'NETWORK_LOST'}})}}}}
  const paper={id:'p',user_id:'owner-a',journal:'Synthetic Journal',status:'submitted'}
  let first
  const a=await reconcileAcademicCatalog('owner-a',[],[paper],new Map(),()=>true,v=>{first=v},true)
  assert.equal(writes,1);assert.equal(a.pending.size,1);assert.equal(first.size,1)
  const b=await reconcileAcademicCatalog('owner-a',[],[paper],new Map(),()=>true,()=>{},true)
  assert.equal(writes,1);assert.equal(a.rows[0].id,b.rows[0].id)
  const confirmed=await reconcileAcademicCatalog('owner-a',a.rows,[paper],b.pending,()=>true,()=>{},true)
  assert.equal(confirmed.pending.size,0);assert.equal(items.size,0);assert.equal(writes,1)
  const readOnly=await reconcileAcademicCatalog('owner-a',[],[paper],new Map(),()=>true,()=>{},false)
  assert.equal(readOnly.rows.length,0);assert.equal(writes,1)
  delete globalThis.localStorage
})
