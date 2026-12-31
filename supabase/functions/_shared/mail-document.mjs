import {createInlinePngResolver} from './mail-inline-png.mjs'
import {sanitizeInlinePng,transcodeInlineJpeg} from './mail-png-safe.mjs'
import {safeMailUrl,mailLinkParts,modelMailText,isChineseMail} from './mail-readable.mjs'
export const DOCUMENT_VERSION='mail-document-v1'
const omitted=new Set('head title style script noscript template iframe frame svg math audio video object embed form input button select textarea canvas base link meta'.split(' '))
const allowed=new Set('p div blockquote h1 h2 h3 h4 h5 h6 table tbody thead tfoot tr td th ul ol li b strong i em u s code pre hr br'.split(' '))
const hide=/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|mso-hide\s*:\s*all|opacity\s*:\s*0(?:\.0+)?)\s*(?:!important\s*)?(?:;|$)/i
const attrs=n=>Object.fromEntries((n.attrs||[]).map(a=>[a.name.toLowerCase(),a.value]))
const MAX_HTML=1000000,MAX_NODES=6000,MAX_TEXT=100000,MAX_DEPTH=48
const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)}
// Root can never contain raw HTML, CSS, event handlers, original cid IDs or remote src.
/**
 * @param {((input: Uint8Array, options: {useTArray: true, formatAsRGBA: boolean, tolerantDecoding: boolean, maxResolutionInMP: number, maxMemoryUsageInMB: number}) => {width: number, height: number, data: Uint8Array}) | null} [decodeJpeg]
 */
export async function documentFromMime(parse,parsed,fallback='',decodeJpeg=null){
  const resolver=createInlinePngResolver(parsed?.attachments,{allowJpeg:typeof decodeJpeg==='function'}), hiddenClasses=new Set(),hiddenIds=new Set()
  let textCount=0,nodeCount=0,id=0,omittedImages=0
  const count=()=>{if(++nodeCount>MAX_NODES)throw Error('document_node_limit')}
  const textNodes=(value,inLink=false)=>{
    textCount+=value.length;if(textCount>MAX_TEXT)throw Error('document_text_limit')
    const parts=inLink?[{text:value}]:mailLinkParts(value)
    return parts.map(part=>{count(); if(part.href)return {kind:'link',href:part.href,children:[{kind:'text',id:'t'+id++,text:part.text,translate:false}]}
     return {kind:'text',id:'t'+id++,text:part.text,translate:true}})
  }
  const asText=value=>String(value??'').slice(0,MAX_TEXT).split(/\n+/).filter(x=>x.trim()).slice(0,Math.floor(MAX_NODES/3)).map(x=>({kind:'element',tag:'p',children:textNodes(x)}))
  let origin='text',nodes
  const html=typeof parsed?.html==='string'?parsed.html:null
  if(html&&html.length<=MAX_HTML)try{
   const root=parse(html), scan=[root]
   for(let i=0;scan.length;i++){
    if(i>MAX_NODES*4)throw Error('document_node_limit')
    const n=scan.pop()
    if(n.tagName==='style'){
      const css=(n.childNodes||[]).map(x=>x.value||'').join('')
      // Only unconditional, simple selectors; for other styling use safe native structure.
      let depth=0,start=0,sel='',decl=0
      for(let j=0;j<css.length;j++){if(css[j]==='{'){if(!depth){sel=css.slice(start,j).trim();decl=j+1}depth++}
       else if(css[j]==='}'&&depth&&!--depth){if(!sel.startsWith('@')&&hide.test(css.slice(decl,j)))for(const q of sel.split(',')){const m=/^([.#])([\w-]+)$/.exec(q.trim());if(m)(m[1]==='.'?hiddenClasses:hiddenIds).add(m[2])}start=j+1}}
    }else if(!['template','script','noscript'].includes(n.tagName))scan.push(...(n.childNodes||[]))
   }
   const walk=(n,depth,inLink=false)=>{
    count();if(depth>MAX_DEPTH)throw Error('document_depth_limit')
    const t=n.tagName,a=attrs(n)
    if(omitted.has(t)||(n.namespaceURI&&n.namespaceURI!=='http://www.w3.org/1999/xhtml')||'hidden'in a||a['aria-hidden']==='true'||hide.test(a.style||'')||hiddenIds.has(a.id)||(a.class||'').split(/\s+/).some(x=>hiddenClasses.has(x)))return []
    if(n.nodeName==='#text')return textNodes(n.value,inLink)
    if(t==='img'){const key=resolver.resolve(a.src);if(!key)omittedImages++;return key?[{kind:'image',asset_id:key}]:[]}
    const u=t==='a'?safeMailUrl(a.href||''):null
    const children=(n.childNodes||[]).flatMap(c=>walk(c,depth+1,inLink||Boolean(u)))
    if(u)return [{kind:'link',href:u.href,children}]
    if(allowed.has(t)){
      const result={kind:'element',tag:t,children}
      if(t==='td'||t==='th')for(const k of ['rowspan','colspan'])if(/^[1-9]\d?$/.test(a[k]||''))result[k]=Math.min(20,Number(a[k]))
      return [result]
    }
    return children
   }
   nodes=walk(root,0);origin='mime'
  }catch{nodes=null}
  if(!nodes){id=0;textCount=0;nodeCount=0;omittedImages=0;nodes=asText(parsed?.text||fallback)}
  const assets=[]
  let imageBytes=0
  if(origin==='mime')for(const a of resolver.assets()){
    const safe=a.mimeType==='image/jpeg'?await transcodeInlineJpeg(a,decodeJpeg):await sanitizeInlinePng(a)
    if(safe&&imageBytes+safe.length<=2*1024*1024){imageBytes+=safe.length;assets.push({id:a.key,mime_type:'image/png',base64:b64(safe),width:a.width,height:a.height})}
  }
  const byId=new Map(assets.map(a=>[a.id,a]))
  function resolveNodes(items){return items.flatMap(n=>{if(n.kind==='image'){if(!byId.has(n.asset_id)){omittedImages++;return []}return [{...n,width:byId.get(n.asset_id).width,height:byId.get(n.asset_id).height}]}return [n.children?{...n,children:resolveNodes(n.children)}:n]})}
  const rendered=resolveNodes(nodes)
  return {version:DOCUMENT_VERSION,origin,nodes:rendered,assets,omitted_images:omittedImages}
}
// This path accepts no caller-supplied DOM. Only the authenticated server-built
// document is used to generate safe, opaque ID->plain-text batches.
// A verified v11 redactor must be passed: fail closed if missing.
export function translationBatches(document,lang,redact,{skipChineseNodes=true}={}){
 if(typeof redact!=='function'||!['zh','en'].includes(lang))throw Error('translation_policy_required')
 const out=[];let batch=[],len=0
 const visit=items=>{for(const n of items){
  if(n.kind==='text'&&n.translate){
   const source=modelMailText(n.text)
   const text=redact(source)
   if(typeof text!=='string'||text.length>source.length*2+100)throw Error('invalid_redactor_result')
   if(!text.trim()||!/[\p{L}\p{N}]/u.test(text)||(skipChineseNodes&&lang==='zh'&&isChineseMail(text)))continue
   if(text.length>4000)throw Error('translation_node_too_large')
   if(len+text.length>4000||batch.length>=40){out.push(batch);batch=[];len=0}
   batch.push({id:n.id,text});len+=text.length
  }else if(n.children)visit(n.children)
 }}
 visit(document.nodes);if(batch.length)out.push(batch)
 if(out.length>100)throw Error('translation_batch_limit')
 return out
}
export function validateTranslatedBatch(batch,value){
 if(typeof value!=='string'||value.length>24000)throw Error('invalid_translation')
 let rows;try{rows=JSON.parse(value)}catch{throw Error('invalid_translation_json')}
 if(!Array.isArray(rows)||rows.length!==batch.length)throw Error('translation_cardinality')
 const expected=new Map(batch.map(x=>[x.id,x.text])),result={}
 for(const row of rows){
  if(!row||typeof row!=='object'||Object.keys(row).sort().join(',')!=='id,text'||!expected.has(row.id)||typeof row.text!=='string'||!row.text.trim()||row.text.length>expected.get(row.id).length*6+1000)throw Error('translation_mapping_invalid')
  if(/[<>]/.test(row.text)) { /* literal text only: renderer MUST use text nodes (not HTML) */ }
  result[row.id]=row.text;expected.delete(row.id)
 }
 return result
}
export function translatedDocument(document,mapping){ // immutable replacement, never accept model-provided structure
 const visit=nodes=>nodes.map(n=>n.kind==='text'&&Object.hasOwn(mapping,n.id)?{...n,text:n.text.match(/^\s*/)[0]+mapping[n.id].trim()+n.text.match(/\s*$/)[0]}:n.children?{...n,children:visit(n.children)}:n)
 return {...document,nodes:visit(document.nodes)}
}

// v11 redaction depends on neighboring lines and subject. HTML can split a
// code across text nodes. Conservative structured translation only when both
// flat and joined representations are unguarded; otherwise existing v11 flat
// translation remains available. This also avoids sending masked raw nodes.
export function prepareDocumentTranslation(document,subject,lang,redact,unchanged){
 if(typeof redact!=='function'||typeof unchanged!=='function')throw Error('verified_translation_policy_required')
 const nodes=[];const visit=items=>items.forEach(n=>n.kind==='text'?nodes.push(n):n.children&&visit(n.children))
 visit(document.nodes)
 const split=nodes.map(n=>n.text)
 const blockTags=new Set('p div blockquote h1 h2 h3 h4 h5 h6 table tbody thead tfoot tr td th ul ol li pre hr br'.split(' '))
 const stream=(items,values,sep)=>items.map(n=>n.kind==='text'?values.get(n.id)||'':n.children?(blockTags.has(n.tag)?'\n'+stream(n.children,values,sep)+'\n':stream(n.children,values,sep)):'').join(sep)
 const rawValues=new Map(nodes.map(n=>[n.id,n.text]))
 const variants=['\n',''].map(separator=>({separator,raw:stream(document.nodes,rawValues,separator)}))
 const full=variants.map(v=>redact(subject,v.raw))
 // Guarded OTP/password carriers retain the current verified whole-body v11 path.
 if(full.some(r=>r.guarded||r.omitted_segments>0))return {mode:'legacy',reason:'credential_context'}
 if(unchanged(variants[0].raw,lang))return {mode:'unchanged',batches:[]}
 const perNode=split.map(s=>redact(subject,s))
 if(perNode.some(r=>r.guarded||r.omitted_segments>0))return {mode:'legacy',reason:'credential_context'}
 // A contact address redacted inside one DOM text node does not prevent other
 // ordinary nodes from translating. Keep the redacted node unchanged in the
 // local renderer. Verify the safe streams against BOTH exact whole-document
 // redactions, ignoring only whitespace and v11's fixed redaction marker.
 // Any cross-node credential transformation differs and falls back closed.
 if(full.some(r=>r.redacted)||perNode.some(r=>r.redacted)){
  const comparable=s=>s.replaceAll('⟦敏感信息已隐藏⟧','').replace(/\s+/gu,'')
  const safeValues=new Map(nodes.map((n,i)=>[n.id,perNode[i].text]))
  if(variants.some((v,i)=>comparable(full[i].text)!==comparable(stream(document.nodes,safeValues,v.separator))))return {mode:'legacy',reason:'cross_node_redaction'}
 }
 const permitted=new Map(nodes.map((n,i)=>[n.id,!perNode[i].redacted]))
 const clone=items=>items.map(n=>n.kind==='text'?{...n,translate:n.translate&&permitted.get(n.id)}:n.children?{...n,children:clone(n.children)}:n)
 const batches=translationBatches({...document,nodes:clone(document.nodes)},lang,s=>{const r=redact(subject,s);if(r.guarded||r.redacted||r.omitted_segments>0)throw Error('unexpected_node_sensitive');return r.text},{skipChineseNodes:false})
 return {mode:'structured',batches}
}

// Stable full presentation identity, including safe image bytes and link targets.
// Used for both read and model mapping so old translations never overwrite a new body.
export async function fingerprintDocument(document){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(document)))
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
}
