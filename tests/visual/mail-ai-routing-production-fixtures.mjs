// Build actual offline component fixtures against the exact production Vite
// CSS cascade (global index stylesheet + lazy mail chunk, in load order).
// No account, backend, live page or browser profile is accessed.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const [fixtures,dist,out]=process.argv.slice(2);assert.ok(fixtures&&dist&&out)
const assets=path.join(dist,'assets'),indexHtml=fs.readFileSync(path.join(dist,'index.html'),'utf8')
const indexCss=indexHtml.match(/href="(?:\.\/|\/)?assets\/(index-[A-Za-z0-9_-]+\.css)"/)?.[1]
const lazy=fs.readdirSync(assets).filter(n=>/^AcademicMailCenter-.+\.css$/.test(n))
assert.ok(indexCss&&lazy.length===1,'Expected a single global and lazy mail stylesheet')
fs.mkdirSync(out,{recursive:true})
const declarations=[indexCss,lazy[0]].map((n,i)=>{const bytes=fs.readFileSync(path.join(assets,n));fs.writeFileSync(path.join(out,i?'mail.css':'index.css'),bytes);return {name:n,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}})
for(const name of fs.readdirSync(fixtures).filter(n=>n.endsWith('.html')).sort()){
 const base=name.slice(0,-5),view=JSON.parse(fs.readFileSync(path.join(fixtures,base+'.viewport.json'),'utf8'))
 const body=fs.readFileSync(path.join(fixtures,name),'utf8').match(/<body>([\s\S]*)<\/body>/)?.[1]
 assert.ok(body&&body.includes('ma-task-row'),'Missing actual synthetic component tree')
 const dark=base.includes('dark'),large=base.includes('320-large')
 const tree=body.replace('<main class="academic-mail-center">','<main class="academic-mail-center am-mode-personalize">')
 const testOnly=large?'<style>.ma-board *:not(svg){font-size:16px!important;line-height:1.5!important}</style>':''
 fs.writeFileSync(path.join(out,name),'<!doctype html><html lang="zh-CN" data-ui="luminous-x" data-theme="'+(dark?'dark':'light')+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link href="index.css" rel="stylesheet"><link href="mail.css" rel="stylesheet">'+testOnly+'</head><body><div id="root"><div class="app-layout app-layout-mail">'+tree+'</div></div></body></html>')
 fs.writeFileSync(path.join(out,base+'.viewport.json'),JSON.stringify(view))
}
fs.writeFileSync(path.join(out,'actual-css-manifest.json'),JSON.stringify(declarations,null,2))
console.log(JSON.stringify(declarations))
