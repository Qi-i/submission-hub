import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
const js=ts.transpileModule(readFileSync(new URL('../src/lib/ledgerDraftHandoff.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {readLedgerDraftRequest,ledgerDraftMessage,isLedgerDraftReceipt}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
test('draft handoff pins origin and nonce and does not claim commitment',()=>{
 const request='a'.repeat(32)
 const query='?ledger_bridge=1&origin=https%3A%2F%2Fqiledger.pages.dev&request='+request
 assert.deepEqual(readLedgerDraftRequest(query),{request,origin:'https://qiledger.pages.dev'})
 assert.equal(readLedgerDraftRequest(query.replace('qiledger.pages.dev','example.com')),null)
 assert.equal(readLedgerDraftRequest(query.replace(request,'short')),null)
 const batch={format:'qi-ledger-import',version:1,operations:[]}
 assert.deepEqual(JSON.parse(ledgerDraftMessage(request,batch)),{type:'submission-hub:ledger-draft:v1',request,committed:false,batch})
 assert.throws(()=>ledgerDraftMessage(request,{text:'x'.repeat(160001)}))
 assert.equal(isLedgerDraftReceipt(JSON.stringify({type:'qi-ledger:draft-received:v1',request}),request),true)
 assert.equal(isLedgerDraftReceipt(JSON.stringify({type:'qi-ledger:draft-received:v1',request:'different'}),request),false)
})
