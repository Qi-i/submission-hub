import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { build } from 'esbuild'
import React from 'react'
import { renderToStaticMarkup as render } from 'react-dom/server'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import Module from 'node:module'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require=createRequire(path.join(root,'package.json'))
// Build the actual React components in memory. Stub only boundary transports/auth.
// Never launch a browser, read an account, fetch assets or send requests.
globalThis.fetch=()=>{throw Error('unexpected network activity')}
globalThis.window={location:{search:'',origin:'http://localhost'},addEventListener(){},removeEventListener(){}}
async function compile(entry,rules=[]) {
 const out=await build({absWorkingDir:root,entryPoints:[entry],write:false,bundle:true,format:'cjs',
   platform:'node',packages:'external',loader:{'.css':'empty'},jsx:'automatic',
   define:{'import.meta.env':'{}'},logLevel:'silent',plugins:[{name:'boundary-fixtures',setup(b){
    for(const [filter,contents] of rules){b.onResolve({filter},args=>({path:args.path,namespace:'fixture'}));b.onLoad({filter,namespace:'fixture'},()=>({contents,loader:'js'}))}
   }}]})
 const filename=path.join(root,'__secondary_ssr_fixture__.cjs')
 const mod=new Module(filename); mod.filename=filename; mod.paths=require.resolve.paths('react'); mod._compile(out.outputFiles[0].text,filename)
 return mod.exports
}
const h=React.createElement
const auth=[/\.\.\/lib\/auth$/, "export const useAuth=()=>({user:{id:'fixture',display_name:'示例'}})"]
const api=[/\.\.\/lib\/supabase$/, "export const supabase={}"]
const pathSafe=p=>fs.readFileSync(path.join(root,p),'utf8')
test('input-only recognition has one compact workspace and no empty results panel',async()=>{
 const {default:C}=await compile('src/components/LedgerAiWorkspace.tsx',[api])
 const html=render(h(C,{userId:'fixture',onClose(){}}))
 assert.match(html,/data-stage="input"/);assert.match(html,/aria-label="订单文字"/);assert.match(html,/aria-label="选择账单截图"/)
 assert.doesNotMatch(html,/aria-label="识别结果"|复制导入 JSON/);assert.match(html,/<details[^>]*><summary>识别设置/)
})
test('account opens on profile; no credential form or duplicate footer close forced into the first view',async()=>{
 const {default:C}=await compile('src/components/AccountSettingsModal.tsx',[auth,api])
 const html=render(h(C,{onClose(){}}))
 assert.match(html,/<dialog/);assert.match(html,/aria-pressed="true"[^>]*>个人资料/);assert.match(html,/aria-pressed="false"[^>]*>登录与安全/)
 assert.equal((html.match(/aria-label="关闭个人设置"/g)||[]).length,1)
 assert.doesNotMatch(html,/type="password"|account-settings-footer-identity/);assert.match(html,/account-display-name/)
})
test('upload remains keyboard reachable; bounded mobile geometry and reduced-motion are explicit',()=>{
 const css=pathSafe('src/components/LedgerAiWorkspace.css')
 assert.match(css,/\.ledger-ai-file:focus-within/);assert.match(css,/pointer:coarse/);assert.match(css,/prefers-reduced-motion:reduce/)
 const src=pathSafe('src/components/FilePreviewModal.tsx');assert.match(src,/aria-pressed=\{index === activeSheet\}/);assert.match(src,/file-preview-loading" role="status"/)
})

test('CNY amounts use precise minor units including zero; unknown currency never guessed and types have readable names',async()=>{
 const {draftMoney,draftKind}=await compile('src/components/ledgerAiPresentation.ts')
 assert.equal(draftMoney(1,'CNY'),'¥0.01');assert.equal(draftMoney(0,'CNY'),'¥0.00');assert.equal(draftMoney(123456789001,'CNY'),'¥1234567890.01')
 assert.equal(draftMoney(8.6,'CNY'),'待核对金额');assert.match(draftMoney(1234,null),/币种待核/);assert.doesNotMatch(draftMoney(1234,'JPY'),/¥12.34/)
 assert.equal(draftKind('refund.create'),'退款');assert.equal(draftKind('toString'),'待核对类型')
})

test('recognition does not navigate modules; only the existing correlated draft/receipt channel remains',()=>{
 const page=pathSafe('src/components/LedgerAiWorkspace.tsx');assert.doesNotMatch(page,/<a\s[^>]*href=|window\.open\(/)
 assert.match(page,/ledgerDraftMessage/);assert.match(page,/isLedgerDraftReceipt/);assert.match(page,/setNotice\('支持 PNG、JPEG、WebP/)
})
