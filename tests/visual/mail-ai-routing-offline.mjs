// Offline synthetic React interaction + static HTML. Optional dev-only react-test-renderer@18.3.1;
// no DOM/browser UI automation, no model or account transport.
import React from 'react'
import Renderer,{act} from 'react-test-renderer'
import {renderToStaticMarkup} from 'react-dom/server'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import postcss from 'postcss'
import {compile,endpoints,inherited,mixed,routeIds} from '../mail-ai-routing-workspace.test.mjs'
const out=process.argv[2];if(!out)throw Error('Specify an output directory')
fs.mkdirSync(out,{recursive:true})
const h=React.createElement,focusEvents=[]
globalThis.fetch=()=>{throw Error('No real network allowed in fixture')}
globalThis.__routingEndpoints=endpoints
const H=await compile('src/components/mailAiRouting.ts')
const W=await compile('src/components/MailAiRoutingWorkspace.tsx')
const P=await compile('src/components/MailPersonalization.tsx',[[/\.\.\/lib\/supabase$/, 'export const supabase={from:()=>({select:()=>({eq:()=>({order:async()=>({data:globalThis.__routingEndpoints,error:null})})})})};']])
const routeOptions=H.buildRouteOptions(inherited,endpoints)
const presses=[],focusMock={focus:()=>focusEvents.push('focus'),scrollIntoView:()=>{},querySelector:()=>null}
const text=n=>typeof n==='string'?n:(n?.children||[]).map(text).join('')
const find=(r,p)=>r.root.findAll(x=>typeof x.type==='string'&&p(x))[0]
const click=async(r,p)=>{const n=find(r,p);assert.ok(n,'button not found');assert.ok(!n.props.disabled,'button disabled');await act(async()=>{n.props.onClick({currentTarget:focusMock,stopPropagation(){}});await Promise.resolve()})}
const contains=(r,value)=>text({children:[r.toJSON()]}).includes(value)
const label=(r,l)=>find(r,x=>x.type==='button'&&x.props['aria-label']===l)
const buttonText=(r,t)=>find(r,x=>x.type==='button'&&text(x)===t)
function host(n){
 if(n==null)return null;if(typeof n==='string')return n;if(Array.isArray(n))return n.map(host)
 const props=Object.fromEntries(Object.entries(n.props||{}).filter(([k,v])=>k!=='children'&&k!=='ref'&&!k.startsWith('on')&&typeof v!=='function'&&k!=='key'))
 if((n.type==='input'||n.type==='textarea')&&'value' in props){props.defaultValue=props.value;delete props.value}
 if(n.type==='input'&&'checked' in props){props.defaultChecked=props.checked;delete props.checked}
 const children=n.type==='details'&&!props.open?(n.children||[]).filter(x=>x?.type==='summary'):(n.children||[])
 return h(n.type,props,...children.map(host))
}
const cssInputs=['src/components/AcademicMailCenter.css','src/mail-navigation-card-layout.css','src/components/MailAiRoutingWorkspace.css']
function stylesheet(width,{coarse=false,reduced=false}={}){
 const ast=postcss.parse(cssInputs.map(p=>fs.readFileSync(p,'utf8')).join('\n'))
 ast.walkAtRules('media',r=>{
  const parts=r.params.split(',');const enabled=parts.some(part=>{
   if(/print/.test(part))return false
   for(const m of part.matchAll(/(min|max)-width:\s*([\d.]+)px/g))if(m[1]==='min'?width<+m[2]:width>+m[2])return false
   if(/pointer:\s*coarse/.test(part)&&!coarse)return false
   if(/prefers-reduced-motion:\s*reduce/.test(part)&&!reduced)return false
   return true
  });if(enabled)r.replaceWith(...r.nodes);else r.remove()
 })
 return ast.toString()
}
function snapshot(name,r,width,height,{dark=false,large=false,coarse=false}={}){
 const base=dark?{ink:'#e5edf7',muted:'#abb8cd',surface:'#1e293b',soft:'#26364c',line:'#45556e',blue:'#80b5ff',bg:'#101827'}:{ink:'#182737',muted:'#526477',surface:'#ffffff',soft:'#f3f6fa',line:'#dce4ed',blue:'#2761be',bg:'#f3f6fa'}
 const markup=renderToStaticMarkup(h('main',{className:'academic-mail-center'},host(r.toJSON())))
 const vars=Object.entries(base).map(([k,v])=>'--am-'+k+':'+v).join(';')
 const css=stylesheet(width,{coarse,reduced:large})+'\n@page{size:'+width+'px '+Math.max(height,3200)+'px;margin:0}html,body{margin:0;padding:0;width:'+width+'px;background:'+base.bg+';color:'+base.ink+';font-family:"Noto Sans CJK SC","Noto Sans",sans-serif}details:not([open])>*:not(summary){display:none!important}*{box-sizing:border-box}html[data-ui] body .academic-mail-center{padding:12px!important;max-width:none!important;min-height:0;width:100%!important;margin:0!important;'+vars+';background:none!important;color:'+base.ink+'}html[data-ui] body .am-personalization{width:100%;margin:auto}'+(large?'html[data-ui] body .ma-board *:not(svg){font-size:16px!important;line-height:1.5!important}':'')+'\n.academic-mail-center .ma-board,.academic-mail-center .ma-shared,.academic-mail-center .ma-library{--ma-accent:'+base.blue+';--ma-soft:'+base.soft+';--ma-good:'+(dark?'#8ddcc4':'#286d58')+';--ma-warn:'+(dark?'#ffce89':'#9a651b')+';--ma-bad:'+(dark?'#ffadad':'#a94040')+'}'
 fs.writeFileSync(path.join(out,name+'.viewport.json'),JSON.stringify({width,height}));fs.writeFileSync(path.join(out,name+'.html'),'<!doctype html><html lang="zh-CN" data-ui="fixture"><head><meta charset="utf-8"><style>'+css+'</style></head><body>'+markup+'</body></html>')
}
let full
await act(async()=>{full=Renderer.create(h(P.default,{userId:'fixture',settings:{...inherited,user_id:'fixture',workspace:{}},busy:false,onUpdate:async()=>false,onSaveKey:async()=>{throw Error('must not save key')},onToast(){},onRefresh:async()=>{} }),{createNodeMock:()=>focusMock});await Promise.resolve()})
assert.equal(full.root.findAllByType('select').length,0)
assert.ok(contains(full,'示例翻译模型'))
assert.ok(contains(full,'暂无可用视觉模型'))
snapshot('01-desktop-inherited',full,1440,1120)
snapshot('02-dark-inherited',full,1440,1120,{dark:true})
await act(async()=>{full.unmount()})
function Controlled({initial,fail=false}){
 const [pref,setPref]=React.useState(initial)
 return h(W.MailAiRoutingWorkspace,{pref,options:routeOptions,disabled:false,onUpdate:async(task,policy)=>{presses.push({task,policy});if(fail)return false;setPref(p=>({...p,ai_task_routes:{...p.ai_task_routes,[task]:policy}}));return true},onReload:async()=>{},manageModels:()=>{} })
}
let mobile
await act(async()=>{mobile=Renderer.create(h(Controlled,{initial:inherited}),{createNodeMock:()=>focusMock})})
await click(mobile,x=>x.type==='button'&&x.props['aria-label']==='账单截图识别选择首选模型')
assert.equal(presses.length,0);assert.ok(contains(mobile,'视觉测试未通过'))
assert.ok(find(mobile,x=>x.type==='button'&&x.props.className==='ma-select-route ma-secondary'&&x.props['aria-label'].includes('示例翻译模型')).props.disabled)
snapshot('03-mobile-vision-picker',mobile,390,1320,{coarse:true})
const input=find(mobile,x=>x.type==='input'&&x.props['aria-label']==='搜索已配置模型')
await act(async()=>{input.props.onChange({target:{value:'no-such-model'}})})
assert.ok(contains(mobile,'没有匹配的已配置模型'));snapshot('04-mobile-search-empty',mobile,390,1060,{coarse:true})
await act(async()=>{input.props.onChange({target:{value:'示例视觉'}})})
await click(mobile,x=>x.type==='button'&&x.props.className==='ma-select-route ma-secondary'&&x.props['aria-label'].includes('示例视觉模型'))
assert.deepEqual(presses[0],{task:'ledger_vision',policy:{routes:[routeIds[1]],allowPaid:false}})
assert.ok(contains(mobile,'账单截图识别 · 已保存'))
const taskArticle=mobile.root.findAllByType('article').find(x=>x.props['data-task']==='ledger_vision')
const detail=taskArticle.findAllByType('button').find(x=>text(x).includes('候选设置'))
await act(async()=>{detail.props.onClick({currentTarget:focusMock})})
await click(mobile,x=>x.type==='button'&&text(x)==='恢复继承')
assert.deepEqual(presses.at(-1),{task:'ledger_vision',policy:null})
assert.ok(contains(mobile,'暂无可用视觉模型'))
await click(mobile,x=>x.type==='button'&&text(x)==='停用此任务')
assert.deepEqual(presses.at(-1),{task:'ledger_vision',policy:{routes:[],allowPaid:false}})
await act(async()=>mobile.unmount())
let failure
await act(async()=>{failure=Renderer.create(h(Controlled,{initial:mixed,fail:true}),{createNodeMock:()=>focusMock})})
snapshot('05-320-large-mixed',failure,320,1480,{large:true,coarse:true})
await click(failure,x=>x.type==='button'&&x.props['aria-label']==='账单文字智能导入选择首选模型')
const openPicker=failure.root.findAllByType('section').find(x=>x.props.className==='ma-picker')
await act(async()=>{openPicker.props.onKeyDown({key:'Escape',stopPropagation(){}})})
assert.ok(!failure.root.findAllByType('section').some(x=>x.props.className==='ma-picker'));assert.ok(focusEvents.length>0)
await click(failure,x=>x.type==='button'&&x.props['aria-label']==='账单文字智能导入选择首选模型')
await click(failure,x=>x.type==='button'&&x.props.className==='ma-select-route ma-secondary'&&x.props['aria-label'].includes('示例付费模型'))
assert.deepEqual(presses.at(-1),{task:'ledger_text',policy:{routes:[routeIds[2]],allowPaid:true}})
assert.ok(contains(failure,'保留未保存的草稿'));assert.ok(!contains(failure,'账单文字智能导入 · 已保存'))
assert.ok(contains(failure,'明确付费许可'))
const another=label(failure,'邮件翻译选择首选模型')
assert.ok(another.props.disabled,'failed draft must block unrelated writes')
assert.ok(!buttonText(failure,'核对后保存草稿').props.disabled)
const beforeRetry=presses.length
snapshot('06-dark-save-failed',failure,1440,1200,{dark:true})
await act(async()=>failure.update(h(Controlled,{initial:mixed,fail:false})))
await click(failure,x=>x.type==='button'&&text(x)==='核对后保存草稿')
assert.equal(presses.length,beforeRetry+1)
assert.deepEqual(presses.at(-1),{task:'ledger_text',policy:{routes:[routeIds[2]],allowPaid:true}})
assert.ok(!contains(failure,'保留未保存的草稿'));assert.ok(contains(failure,'账单文字智能导入 · 已保存'))
assert.ok(!label(failure,'邮件翻译选择首选模型').props.disabled)
await act(async()=>failure.unmount())
let paid
const paidPreset={...inherited,ai_task_routes:{...inherited.ai_task_routes,ledger_vision:{routes:[routeIds[2]],allowPaid:false}}}
await act(async()=>{paid=Renderer.create(h(Controlled,{initial:paidPreset}),{createNodeMock:()=>focusMock})})
assert.ok(contains(paid,'尚未明确允许此任务付费'))
const paidBefore=presses.length
snapshot('07-mobile-paid-preset-unlicensed',paid,390,1280,{coarse:true})
await click(paid,x=>x.type==='button'&&x.props['aria-label']==='账单截图识别允许此任务手动付费')
assert.deepEqual(presses.at(-1),{task:'ledger_vision',policy:{routes:[routeIds[2]],allowPaid:true}});assert.equal(presses.length,paidBefore+1)
assert.ok(contains(paid,'需本次执行明确授权付费'))
snapshot('08-mobile-paid-preset-authorized',paid,390,1280,{coarse:true})
await click(paid,x=>x.type==='button'&&x.props['aria-label']==='账单截图识别撤销此任务付费许可')
assert.deepEqual(presses.at(-1),{task:'ledger_vision',policy:{routes:[routeIds[2]],allowPaid:false}})
await act(async()=>paid.unmount())
const missing = {...paidPreset, ai_task_routes:{...paidPreset.ai_task_routes,ledger_vision:{routes:['endpoint:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],allowPaid:true}}}
let lost
await act(async()=>{lost=Renderer.create(h(Controlled,{initial:missing}),{createNodeMock:()=>focusMock})})
assert.ok(contains(lost,'模型已移除'))
await click(lost,x=>x.type==='button'&&x.props['aria-label']==='账单截图识别撤销此任务付费许可')
assert.deepEqual(presses.at(-1),{task:'ledger_vision',policy:{routes:missing.ai_task_routes.ledger_vision.routes,allowPaid:false}})
await act(async()=>lost.unmount())
let backup
await act(async()=>{backup=Renderer.create(h(Controlled,{initial:mixed}),{createNodeMock:()=>focusMock})})
const analyzeArticle=backup.root.findAllByType('article').find(x=>x.props['data-task']==='mail_analysis')
const backupToggle=analyzeArticle.findAllByType('button').find(x=>text(x).includes('备用 1'))
await act(async()=>backupToggle.props.onClick({currentTarget:focusMock}))
snapshot('09-desktop-backup-expanded',backup,1440,1040)
await click(backup,x=>x.type==='button'&&x.props['aria-label']==='上移 示例备用模型')
assert.deepEqual(presses.at(-1),{task:'mail_analysis',policy:{routes:[routeIds[5],routeIds[0]],allowPaid:false}})
await click(backup,x=>x.type==='button'&&x.props['aria-label']==='移除 示例翻译模型')
assert.deepEqual(presses.at(-1),{task:'mail_analysis',policy:{routes:[routeIds[5]],allowPaid:false}})
await click(backup,x=>x.type==='button'&&text(x)==='＋ 免费备用')
await click(backup,x=>x.type==='button'&&x.props.className==='ma-select-route ma-secondary'&&x.props['aria-label'].includes('示例视觉模型'))
assert.deepEqual(presses.at(-1),{task:'mail_analysis',policy:{routes:[routeIds[5],routeIds[1]],allowPaid:false}})
const translation=backup.root.findAllByType('article').find(x=>x.props['data-task']==='mail_translation')
await act(async()=>translation.findAllByType('button').find(x=>text(x).includes('候选设置')).props.onClick({currentTarget:focusMock}))
await click(backup,x=>x.type==='button'&&text(x)==='复制公共顺序为独立')
assert.deepEqual(presses.at(-1),{task:'mail_translation',policy:{routes:[routeIds[0]],allowPaid:false}})
await act(async()=>backup.unmount())
console.log('ACTUAL_SYNTHETIC_INTERACTIONS_OK',JSON.stringify({requests:presses.length,focusEvents:focusEvents.length,snapshots:9}))
