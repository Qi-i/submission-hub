// Pure text extraction only. parse5 constructs an inert tree; it has no network,
// script execution or browser DOM. Never inject the result as HTML.
export const BODY_FORMAT = 'mail-visible-v1'
const omitted=new Set('head title style script noscript template iframe frame svg math audio video object embed form input button select textarea canvas'.split(' '))
const block=new Set('p div article aside blockquote h1 h2 h3 h4 h5 h6 header footer section main tr ul ol li table pre address dl dt dd hr'.split(' '))
const hide=/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|mso-hide\s*:\s*all|opacity\s*:\s*0(?:\.0+)?)\s*(?:!important\s*)?(?:;|$)/i
const tidy=s=>s.replace(/\r\n?/g,'\n').replace(/[\u0000\u200b\u00ad]/g,'').replace(/\u00a0/g,' ').replace(/^[ \t]+|[ \t]+$/gm,'').replace(/\n(?:[ \t]*\n){2,}/g,'\n\n').trim()
const structure=/^\s*(?:<!doctype\s+html\b|<!--\s*\[if|<(?:html|body|head|style|p|div|table|blockquote|span|a|ul|ol|h[1-6]|section|article|pre|font|b|strong|br|script)\b[^>]*>)/i
// Old imports stripped the tags but kept the stylesheet. Only strip a confirmed
// leading email stylesheet. Never eat code following prose, or arbitrary braces.
function cleanLegacy(s) {
 let i=0, rules=0, email=false, last=0, prefix=''
 // Some historical HTML-to-text archives retain a short preheader before
 // machine-generated responsive rules. Require those narrow signatures;
 // a generic example introduced by prose must stay readable as written.
 const start=s.search(/@media\s+all\s+and\s*\(\s*max-width\s*:\s*\d{2,4}px\s*\)/i)
 if(start>0&&start<=180&&/\.\b(?:mb_|d_mb|ib_|h_mb)\b/.test(s.slice(start,start+2500))){
  prefix=s.slice(0,start).trim();i=start
 }
 while(i<s.length){
  const begin=i
  while(i<s.length && /\s/.test(s[i]))i++
  if(s.startsWith('/*',i)){const e=s.indexOf('*/',i+2);if(e<0)break;i=e+2;continue}
  const open=s.indexOf('{',i);if(open<0||open-i>360)break
  const sel=s.slice(i,open).trim()
  if(!/^(?:@(?:media|supports|font-face|keyframes)\b|[.#][-\w]+|(?:html|body|table|tbody|td|tr|img|a|p|div|span|h[1-6])\b|\*)/i.test(sel)||/[<>;]/.test(sel))break
  let depth=1,j=open+1,quote=''
  for(;j<s.length&&depth;j++){const c=s[j];if(quote){if(c==='\\')j++;else if(c===quote)quote='';continue}
   if(c==='"'||c==="'")quote=c;else if(c==='/'&&s[j+1]==='*'){const e=s.indexOf('*/',j+2);if(e<0){j=s.length;break}j=e+1}else if(c==='{')depth++;else if(c==='}')depth--}
  const rule=s.slice(begin,j)
  if(!/[a-z-]+\s*:\s*[^{};]+/i.test(rule))break
  email ||= /mso-|webkit-text-size-adjust|yahoo|externalclass|\.readmsgbody|#outlook\b|preheader|\.gmail|\.apple|table-layout|border-collapse|@media\s+(?:only\s+)?screen|\.\b(?:mb_|d_mb|ib_|h_mb)\b/i.test(rule)
  rules++;last=j;i=j
  if(depth)break
 }
 return rules && email ? [prefix,s.slice(last).trimStart()].filter(Boolean).join('\n\n') : s
}
export function makeMailReader(parse){
 const attrs=n=>Object.fromEntries((n.attrs||[]).map(a=>[a.name.toLowerCase(),a.value]))
 function plain(s){if(!s.includes('&'))return s
  // Escape literal angle brackets: even "<p>" in a plaintext technical email stays text.
  return parse('<body>'+s.replaceAll('<','&lt;').replaceAll('>','&gt;')+'</body>').childNodes
    .find(x=>x.tagName==='html')?.childNodes.find(x=>x.tagName==='body')?.childNodes.map(x=>x.value||'').join('')??s
 }
 function html(s){
  const root=parse(s),parts=[],hiddenClass=new Set(),hiddenId=new Set()
  const pending=[root]
  while(pending.length){
   const n=pending.pop()
   if(n.tagName==='style'){
    const stylesheet=(n.childNodes||[]).map(x=>x.value||'').join('')
    // Only unconditional, unambiguous single-class/id hide rules. Never hide a
    // desktop section merely because a mobile @media rule says display:none.
    let depth=0,from=0,selector='',decl=0
    for(let i=0;i<stylesheet.length;i++){const c=stylesheet[i];if(c==='{'){if(!depth){selector=stylesheet.slice(from,i).trim();decl=i+1}depth++}
     else if(c==='}'&&depth&&!--depth){if(!selector.startsWith('@')&&hide.test(stylesheet.slice(decl,i)))for(const q of selector.split(',')){
      const m=/^([.#])([\w-]+)$/.exec(q.trim());if(m)(m[1]==='.'?hiddenClass:hiddenId).add(m[2])
     }from=i+1}}
   }else if(!['template','script','noscript'].includes(n.tagName))for(const c of n.childNodes||[])pending.push(c)
  }
  // Explicit stack handles deeply nested layouts without recursive stack growth.
  const todo=[[root,false]]
  while(todo.length){
   const [n,closing]=todo.pop(),t=n.tagName
   if(closing){if(block.has(t)||t==='br')parts.push('\n');else if(t==='td'||t==='th')parts.push('\t');continue}
   if(n.nodeName==='#text'){parts.push(n.value);continue}
   if(omitted.has(t))continue
   const a=attrs(n),style=(a.style||'').toLowerCase()
   if('hidden' in a||a['aria-hidden']==='true'||hide.test(style)||(a.class||'').split(/\s+/).some(v=>hiddenClass.has(v))||hiddenId.has(a.id))continue
   if(t==='img'){if(a.alt && !/^(?:1|0)(?:px)?$/.test(a.width||'')&&!/^(?:1|0)(?:px)?$/.test(a.height||''))parts.push(' '+a.alt+' ');continue}
   if(block.has(t)||t==='br')parts.push('\n')
   if(t==='li')parts.push('• ')
   todo.push([n,true]);const cs=n.childNodes||[];for(let i=cs.length-1;i>=0;i--)todo.push([cs[i],false])
  }
  return tidy(parts.join('').replace(/[ \t]+\n/g,'\n'))
 }
 function read(input,format='stored'){const s=String(input??'');if(!s)return ''
  if(format==='html'||(format==='stored'&&structure.test(s)))return html(s)
  const decoded=tidy(plain(s)).replace(/&nbsp;/gi,' ')
  return tidy(format==='stored'?cleanLegacy(decoded):decoded)
 }
 function mime(parsed){
  // Some MIME readers synthesize text/plain from the HTML alternative. Prefer
  // visible structure when available, fall back to genuine text for plain-only.
  if(parsed?.html){const visible=read(parsed.html,'html');if(visible)return visible}
  return read(parsed?.text,parsed?.html?'stored':'plain')
 }
 return {read,mime}
}
export function sensitiveMail(subject,body=''){
 return /验证码|动态口令|一次性(?:密码|口令)|登录(?:验证|代码|确认)|密码重置|重置密码|安全警报|ログイン[^。\n]{0,80}(?:コード|認証)|認証コード|確認コード|ワンタイム(?:パスワード|コード)|パスワード(?:の)?リセット|\b(?:verification code|security (?:code|alert)|one[- ]time (?:password|code|passcode)|password reset|sign[- ]in (?:code|alert)|login code|two[- ]factor authentication)\b/i.test(String(subject||'')+'\n'+String(body||'').slice(0,2400))
}
