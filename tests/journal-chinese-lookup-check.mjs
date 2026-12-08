import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { transform } from 'esbuild'
async function load(path){const {code}=await transform(await readFile(new URL(path,import.meta.url),'utf8'),{loader:'ts',format:'esm'});return import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))}
const {lookupJournalMetadata}=await load('../src/lib/journal-lookup.ts')
const {rankFieldSuggestions}=await load('../src/lib/journal-rank.ts')
const realFetch=globalThis.fetch
try{
  const doi='10.12345/j.issn.1006-6616.2026.01.001'
  globalThis.fetch=async url=>String(url).includes('api.crossref.org/works/')?new Response('',{status:404}):String(url).startsWith('https://doi.org/')?new Response(JSON.stringify({DOI:doi,type:'article-journal','container-title':'地质力学学报',ISSN:['1006-6616']})):new Response('',{status:404})
  const found=await lookupJournalMetadata(doi)
  assert.equal(found.name,'地质力学学报');assert.equal(found.issn,'1006-6616')
  const actualDoi='10.12090/j.issn.1006-6616.2022090'
  globalThis.fetch=async url=>String(url).includes('/works/')?new Response(JSON.stringify({message:{DOI:actualDoi,'container-title':['Journal of Geomechanics'],ISSN:['1006-6616']}})):String(url).includes('/journals/')?new Response(JSON.stringify({message:{title:'Journal of Geomechanics',ISSN:['1006-6616']}})):new Response('',{status:404})
  const actual=await lookupJournalMetadata(actualDoi)
  assert.equal(actual.name,'地质力学学报');assert.equal(actual.alternateName,'Journal of Geomechanics');assert.equal(actual.issn,'1006-6616')
  assert.equal((await lookupJournalMetadata('1006-6616')).name,'地质力学学报')
  for(const [issn,name] of [['1000-2383','地球科学'],['1671-2552','地质通报'],['1004-9665','工程地质学报']])assert.equal((await lookupJournalMetadata(issn)).name,name)
  globalThis.fetch=async url=>String(url).includes('/works/')?new Response(JSON.stringify({message:{'container-title':['Nature'],ISSN:['0028-0836'],language:'en'}})):String(url).includes('/journals/')?new Response(JSON.stringify({message:{title:'Nature',ISSN:['0028-0836']}})):new Response(JSON.stringify({type:'journal',issn:['0028-0836'],alternate_titles:['自然']}))
  const english=await lookupJournalMetadata('10.1038/test')
  assert.equal(english.name,'Nature');assert.equal(english.alternateName,'自然')
  globalThis.fetch=async url=>String(url).includes('/journals/1006-6616')?new Response(JSON.stringify({message:{title:'地质力学学报',ISSN:['1006-6616']}})):new Response('',{status:404})
  assert.equal((await lookupJournalMetadata(doi)).name,'地质力学学报')
  globalThis.fetch=async()=>new Response('',{status:404})
  const unknown=await lookupJournalMetadata('10.12345/unknown')
  assert.equal(unknown.name,undefined);assert.match(unknown.note,/未取得/)
  assert.deepEqual(rankFieldSuggestions({pku:'北大核心',cscd:'核心库',cssci:'来源期刊',zhongguokejihexin:'是',sci:'未收录'}).indexing,['CSCD','CSSCI','北大核心','科技核心'])
  console.log('Chinese journal metadata: exact DOI fallback, embedded ISSN and domestic ranks verified with simulated sources.')
}finally{globalThis.fetch=realFetch}
