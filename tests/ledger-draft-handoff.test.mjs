import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import ts from 'typescript'
const js=ts.transpileModule(readFileSync(new URL('../src/lib/ledgerDraftHandoff.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText
const {readLedgerDraftRequest,ledgerDraftMessage,ledgerDraftDigest,isLedgerDraftReceipt}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
test('draft handoff pins origin, nonce and exact delivery bytes without claiming commitment',async()=>{
 const request='a'.repeat(32)
 const query='?ledger_bridge=1&origin=https%3A%2F%2Fqiledger.pages.dev&request='+request
 assert.deepEqual(readLedgerDraftRequest(query),{request,origin:'https://qiledger.pages.dev',verifiedReceipt:false})
 assert.deepEqual(readLedgerDraftRequest(query+'&receipt=sha256'),{request,origin:'https://qiledger.pages.dev',verifiedReceipt:true})
 assert.equal(readLedgerDraftRequest(query+'&receipt=unknown').verifiedReceipt,false)
 assert.equal(readLedgerDraftRequest(query.replace('qiledger.pages.dev','example.com')),null)
 assert.equal(readLedgerDraftRequest(query.replace(request,'short')),null)
 const batch={format:'qi-ledger-import',version:1,operations:[]}
 const deliveryId='11111111-1111-4111-8111-111111111111'
 const message=ledgerDraftMessage(request,batch,deliveryId)
 assert.deepEqual(JSON.parse(message),{type:'submission-hub:ledger-draft:v1',request,deliveryId,committed:false,batch})
 const digest=await ledgerDraftDigest(message)
 const nextDigest=await ledgerDraftDigest(ledgerDraftMessage(request,batch,'22222222-2222-4222-8222-222222222222'))
 assert.notEqual(digest,nextDigest)
 assert.throws(()=>ledgerDraftMessage(request,{text:'x'.repeat(160001)}))
 const receipt=JSON.stringify({type:'qi-ledger:draft-received:v1',request,digest})
 assert.equal(isLedgerDraftReceipt(receipt,request,digest),true)
 assert.equal(isLedgerDraftReceipt(receipt,request,nextDigest),false)
 assert.equal(isLedgerDraftReceipt(receipt,'different',digest),false)
 assert.equal(isLedgerDraftReceipt(JSON.stringify({type:'qi-ledger:draft-received:v1',request}),request,digest),false)
 assert.equal(isLedgerDraftReceipt(receipt,request,''),false)
})

import {ledgerDraftAmount,ledgerDraftType,ledgerDraftDetails} from '../src/lib/ledger-draft-display.mjs'
test('draft preview displays currency units without inventing unknown amounts',()=>{
 assert.match(ledgerDraftAmount(12500,'CNY'),/125\.00/)
 assert.match(ledgerDraftAmount(12500,'JPY'),/12,500/)
 assert.match(ledgerDraftAmount(12500,'KWD'),/12\.500/)
 assert.equal(ledgerDraftAmount(null,'CNY'),'待核对金额')
 assert.match(ledgerDraftAmount(12500,null),/最小货币单位/)
 assert.match(ledgerDraftAmount(12500,'ZZZ'),/币种待核对/)
 assert.equal(ledgerDraftType('credit.repay'),'信用卡还款')
 assert.equal(ledgerDraftType('unknown'),'待核对类型')
 assert.deepEqual(ledgerDraftDetails({account:{institution:'银行',last4:'1234'},items:[{},{}],paymentLegs:[{}]}),['银行 1234','2 项商品','1 路支付'])
})
