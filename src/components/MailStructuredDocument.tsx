import {createElement, type ReactNode} from 'react'
import {safeMailUrl} from '../../supabase/functions/_shared/mail-readable.mjs'

const tags = new Set('p div blockquote h1 h2 h3 h4 h5 h6 table tbody thead tfoot tr td th ul ol li b strong i em u s code pre hr br'.split(' '))
type TextNode = {kind:'text',id:string,text:string,translate:boolean}
type ElementNode = {kind:'element',tag:string,children:MailNode[],rowspan?:number,colspan?:number}
type LinkNode = {kind:'link',href:string,children:MailNode[]}
type ImageNode = {kind:'image',asset_id:string,width:number,height:number}
type MailNode = TextNode|ElementNode|LinkNode|ImageNode
type PngAsset = {id:string,mime_type:'image/png',base64:string,width:number,height:number}
export type SemanticMailDocument = {version:'mail-document-v1',origin:'mime'|'text',nodes:MailNode[],assets:PngAsset[],omitted_images?:number}
const rec=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)
const dim=(value:unknown):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=2&&value<=4096
const span=(value:unknown):number|undefined=>typeof value==='number'&&Number.isInteger(value)&&value>0&&value<=20?value:undefined
const png=(value:unknown):value is string=>typeof value==='string'&&value.startsWith('iVBORw0KGgo')&&value.length<=1398104&&/^[A-Za-z0-9+/]+={0,2}$/.test(value)&&value.length%4===0
function dimensionsMatch(data:string,width:number,height:number){
 try{
  const p=atob(data.slice(0,32)),n=(i:number)=>p.charCodeAt(i)*16777216+p.charCodeAt(i+1)*65536+p.charCodeAt(i+2)*256+p.charCodeAt(i+3)
  return p.slice(12,16)==='IHDR'&&n(16)===width&&n(20)===height
 }catch{return false}
}
// Reject unsupported semantic data at the rendering boundary; never render
// raw HTML, caller-provided CSS, URLs as image sources, or model-provided tags.
export function parseSemanticMailDocument(raw:unknown):SemanticMailDocument|null{
 if(!rec(raw)||raw.version!=='mail-document-v1'||(raw.origin!=='mime'&&raw.origin!=='text')||!Array.isArray(raw.nodes)||!Array.isArray(raw.assets)||raw.assets.length>8)return null
 const assets:PngAsset[]=[]
 let imageChars=0,pixels=0
 for(const a of raw.assets){
  if(!rec(a)||typeof a.id!=='string'||!/^img\d+$/.test(a.id)||assets.some(x=>x.id===a.id)||a.mime_type!=='image/png'||!png(a.base64)||!dim(a.width)||!dim(a.height)||a.width*a.height>4000000||!dimensionsMatch(a.base64,a.width,a.height))return null
  imageChars+=a.base64.length;pixels+=a.width*a.height
  if(imageChars>2796216||pixels>8000000)return null
  assets.push({id:a.id,mime_type:'image/png',base64:a.base64,width:a.width,height:a.height})
 }
 const byId=new Map(assets.map(a=>[a.id,a])),ids=new Set<string>()
 let count=0,textCount=0
 const visit=(items:unknown[],depth:number):MailNode[]=>{
  if(depth>48)throw Error('depth')
  return items.map((n):MailNode=>{
   if(++count>6000||!rec(n))throw Error('node')
   if(n.kind==='text'){
    if(typeof n.id!=='string'||!/^t\d+$/.test(n.id)||ids.has(n.id)||typeof n.text!=='string'||typeof n.translate!=='boolean')throw Error('text')
    textCount+=n.text.length;if(textCount>100000)throw Error('text length')
    ids.add(n.id);return {kind:'text',id:n.id,text:n.text,translate:n.translate}
   }
   if(n.kind==='image'){
    if(typeof n.asset_id!=='string')throw Error('asset')
    const a=byId.get(n.asset_id);if(!a||n.width!==a.width||n.height!==a.height)throw Error('asset')
    return {kind:'image',asset_id:a.id,width:a.width,height:a.height}
   }
   if(!Array.isArray(n.children))throw Error('children')
   if(n.kind==='link'){
    const link=typeof n.href==='string'?safeMailUrl(n.href):null
    if(!link)throw Error('link')
    return {kind:'link',href:link.href,children:visit(n.children,depth+1)}
   }
   if(n.kind==='element'&&typeof n.tag==='string'&&tags.has(n.tag)){
    const children=visit(n.children,depth+1)
    if(['br','hr'].includes(n.tag)&&children.length)throw Error('void')
    return {kind:'element',tag:n.tag,children,...(['td','th'].includes(n.tag)?{rowspan:span(n.rowspan),colspan:span(n.colspan)}:{})}
   }
   throw Error('tag')
  })
 }
 try{return {version:'mail-document-v1',origin:raw.origin,nodes:visit(raw.nodes,0),assets,omitted_images:typeof raw.omitted_images==='number'&&Number.isInteger(raw.omitted_images)&&raw.omitted_images>0&&raw.omitted_images<=6000?raw.omitted_images:undefined}}catch{return null}
}

export function semanticMailText(doc:SemanticMailDocument):string{
 const parts:string[]=[]
 const walk=(nodes:MailNode[])=>nodes.forEach(n=>{if(n.kind==='text')parts.push(n.text);else if('children' in n){walk(n.children);if(n.kind==='element'&&['p','div','li','tr','h1','h2','h3','blockquote','br'].includes(n.tag))parts.push('\n')}})
 walk(doc.nodes);return parts.join('')
}
export function safeMappedMailText(doc:SemanticMailDocument,map:unknown):Record<string,string>|null{
 if(!rec(map))return null
 const translatable=new Map<string,number>()
 const visit=(nodes:MailNode[])=>nodes.forEach(n=>{if(n.kind==='text'&&n.translate)translatable.set(n.id,n.text.length);else if('children' in n)visit(n.children)})
 visit(doc.nodes)
 const entries=Object.entries(map),result:Record<string,string>=Object.create(null)
 let total=0
 for(const [key,value] of entries){
  const len=translatable.get(key)
  if(len===undefined||typeof value!=='string'||!value.trim()||value.length>len*6+1000)return null
  total+=value.length;if(total>600000)return null
  result[key]=value
 }
 return entries.length?result:null
}
export default function MailStructuredDocument({document,mapping}:{document:SemanticMailDocument,mapping?:Record<string,string>|null}){
 const assets=new Map(document.assets.map(a=>[a.id,a]))
 function render(nodes:MailNode[],path:string):ReactNode[]{
  return nodes.map((n,index)=>{
   const key=path+'-'+index
   if(n.kind==='text'){
    const mapped=n.translate&&mapping&&Object.hasOwn(mapping,n.id)?mapping[n.id]:null
    return createElement('span',{key},mapped===null?n.text:(n.text.match(/^\s*/)?.[0]??'')+mapped.trim()+(n.text.match(/\s*$/)?.[0]??''))
   }
   if(n.kind==='image'){
    const a=assets.get(n.asset_id)
    return a?<img key={key} src={'data:image/png;base64,'+a.base64} width={a.width} height={a.height} alt="" loading="lazy" decoding="async" />:null
   }
   if(n.kind==='link')return <a key={key} href={n.href} target="_blank" rel="noopener noreferrer nofollow">{render(n.children,key)}</a>
   if(n.tag==='br'||n.tag==='hr')return createElement(n.tag,{key})
   return createElement(n.tag,{key,...(['td','th'].includes(n.tag)?{rowSpan:n.rowspan,colSpan:n.colspan}:{})},render(n.children,key))
  })
 }
 return <div className="am-structured-document">{render(document.nodes,'mail')}</div>
}
