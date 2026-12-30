// Pure text extraction only. parse5 constructs an inert tree; it has no network,
// script execution or browser DOM. Never inject the result as HTML.
export const BODY_FORMAT = 'mail-visible-v2'
const omitted=new Set('head title style script noscript template iframe frame svg math audio video object embed form input button select textarea canvas'.split(' '))
const block=new Set('p div article aside blockquote h1 h2 h3 h4 h5 h6 header footer section main tr ul ol li table pre address dl dt dd hr'.split(' '))
const hide=/(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)|mso-hide\s*:\s*all|opacity\s*:\s*0(?:\.0+)?)\s*(?:!important\s*)?(?:;|$)/i
const tidy=s=>s.replace(/\r\n?/g,'\n').replace(/[\u0000\u200b\u00ad]/g,'').replace(/\u00a0/g,' ').replace(/^[ \t]+|[ \t]+$/gm,'').replace(/\n(?:[ \t]*\n){2,}/g,'\n\n').trim()
const urlPattern=/(?:https?:\/\/|www\.)[^\s<>"'，。；、！？（）【】]+/giu
export function safeMailUrl(value){
 try{
  if(value.length>4096)return null
  const u=new URL(value.startsWith('www.')?'https://'+value:value)
  if(!['https:','http:'].includes(u.protocol)||u.username||u.password||!u.hostname.includes('.')||/(?:^|\.)(?:localhost|local|internal|lan|home|onion|invalid|test)$/i.test(u.hostname)||/^[\d.]+$/.test(u.hostname))return null
  return {href:u.href,label:u.hostname}
 }catch{return null}
}
export function modelMailText(value){
 return tidy(String(value||'').replace(urlPattern,'').replace(/^[ \t]+$/gm,''))
}
export function isChineseMail(value){
 const s=modelMailText(value)
 if(/[\u3040-\u30ff\uac00-\ud7af]/u.test(s))return false
 // A genuine separate foreign-language sentence must be translated even if the surrounding letter is mostly Chinese.
 if(s.split(/[\n。！？]+/u).some(line=>/^[\s•·–-]*[A-Za-z]+(?:\s+[A-Za-z]+){2,}[\s.!?;:]*$/.test(line.trim())||((line.match(/[A-Za-z]+/g)||[]).length>=5&&!/\p{Script=Han}/u.test(line))))return false
 const han=(s.match(/\p{Script=Han}/gu)||[]).length, letters=(s.match(/\p{L}/gu)||[]).length
 return han>=8&&han/Math.max(letters,1)>=.60
}
export function mailLinkParts(value){
 const s=String(value||''),out=[];let last=0
 for(const m of s.matchAll(urlPattern)){
  if(m.index>last)out.push({text:s.slice(last,m.index)})
  const raw=m[0].replace(/[.,;!?\])]+$/,'')
  const u=safeMailUrl(raw)
  out.push(u?{text:u.label,href:u.href}:{text:'[外部链接]'})
  if(raw.length<m[0].length)out.push({text:m[0].slice(raw.length)})
  last=m.index+m[0].length
 }
 if(last<s.length)out.push({text:s.slice(last)})
 return out
}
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
 function html(s,links,structureBlocks){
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
  let blockKind='paragraph',blockParts=[]
  const flush=()=>{const text=tidy(blockParts.join(''));if(text&&structureBlocks)structureBlocks.push({kind:blockKind,text});blockParts=[]}
  while(todo.length){
   const [n,closing]=todo.pop(),t=n.tagName
   if(closing){if(block.has(t)||t==='br'){parts.push('\n');if(structureBlocks){flush();blockKind='paragraph'}}else if(t==='td'||t==='th'){parts.push('\t');blockParts.push('\t')}continue}
   if(n.nodeName==='#text'){parts.push(n.value);if(structureBlocks)blockParts.push(n.value);continue}
   if(omitted.has(t))continue
   const a=attrs(n),style=(a.style||'').toLowerCase()
   if('hidden' in a||a['aria-hidden']==='true'||hide.test(style)||(a.class||'').split(/\s+/).some(v=>hiddenClass.has(v))||hiddenId.has(a.id))continue
   if(t==='img')continue
   if(t==='a'&&a.href&&links){const u=safeMailUrl(a.href);if(u&&!links.some(x=>x.href===u.href)&&links.length<100)links.push(u)}
   if(block.has(t)||t==='br'){parts.push('\n');if(structureBlocks){flush();blockKind=/^h[1-6]$/.test(t)?'heading':t==='li'?'list':'paragraph'}}
   if(t==='li')parts.push('• ')
   todo.push([n,true]);const cs=n.childNodes||[];for(let i=cs.length-1;i>=0;i--)todo.push([cs[i],false])
  }
  if(structureBlocks)flush()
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
 function view(input){const s=String(input??''),links=[],blocks=[];const isHtml=structure.test(s);const text=isHtml?html(s,links,blocks):read(s);if(!isHtml)for(const line of text.split(/\n+/)){const value=line.trim();if(value)blocks.push({kind:/^(?:[•·-]\s+|\d+[.)]\s+)/.test(value)?'list':'paragraph',text:value})}return {text,parts:mailLinkParts(text),blocks,links:links.filter(l=>!text.includes(l.href))}}
 return {read,mime,view}
}
export function sensitiveMail(subject,body=''){
 // Normalize common full-width/format-control variations. Never inspect or
 // expose individual credential values. A suspected security message is
 // denied before provider selection, cache lookup, or model request.
 const source=(String(subject||'')+'\n'+String(body||'')).normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'')
 const text=source.replace(/\s+/g,' ')
 const words=/(?:验[证證]码|驗證碼|校验码|校驗碼|认证码|認證碼|确认码|確認碼|身份驗證|身份验证|动态口令|動態口令|动态密码|動態密碼|一次性(?:密码|密碼|口令|代码|代碼|授权码|授權碼)|临时(?:密码|密碼|口令|授权码)|臨時(?:密碼|授權碼)|登[录錄陆陸入][^。！？!?]{0,30}(?:验证|驗證|认证|認證|代码|代碼|确认|確認|授权|授權|口令|密码|密碼)|(?:授权码|授權碼|重置密码|重置密碼|密码重置|密碼重置|找回密码|找回密碼|安全警报|安全警報)|(?:密码|密碼|口令)\s*[:：=]\s*\S)/u
 if(words.test(text))return true
 if(/ログイン[^。！？]{0,80}(?:コード|認証)|認証コード|確認コード|認証番号|確認番号|セキュリティコード|ワンタイム(?:パスワード|コード)|パスワード(?:の)?(?:リセット|再設定)|パスワード\s*[:=]\s*\S|인증\s*(?:번호|코드)|(?:코드|번호)\s*\d{4,10}\s*인증|확인\s*(?:번호|코드)|일회용\s*(?:비밀번호|코드)|로그인\s*(?:코드|인증)|비밀번호\s*(?:재설정|변경|[:=]\s*\S)/iu.test(text))return true
 if(/\b(?:otp|totp|hotp|passcode|verification\s*code|security\s*(?:code|alert|pin|notice)|one[\s_-]*time\s*(?:password|code|passcode|pin)|single[\s_-]*use\s*(?:code|password)|password[\s_-]*(?:reset|change|recovery)|reset[\s_-]*(?:your[\s_-]*)?password|sign[\s_-]*in[\s_-]*(?:code|alert|attempt|verification)|new\s+sign[\s_-]*in|new\s+login|log[\s_-]*in[\s_-]*(?:code|pin|alert|attempt|verification)|two[\s_-]*factor\s*(?:authentication|code)|multi[\s_-]*factor\s*(?:authentication|code)|(?:mfa|2fa)\s*(?:code|token)|authentication\s*(?:code|token)|authorization\s*code|access\s*code|account\s*(?:security|verification|confirmation)\s*code|apple\s*(?:account|id)\s*code|verify\s*(?:(?:your|the)\s*)?(?:identity|account|login|sign[\s_-]*in)|confirm\s*(?:your\s*)?(?:identity|login|sign[\s_-]*in)|temporary\s*(?:password|pin)|your\s*(?:pin|password)\b)\b/iu.test(text))return true
 if(/\b(?:password|passphrase|temporary\s+password|login\s+password|api[\s_-]*key|access[\s_-]*token|secret)\s*(?:[:=]|is\s+)\s*\S/iu.test(text))return true
 if(/(?:[?&#]|%3[fF]|%26)(?:otp|passcode|password|reset[_-]?token|auth[_-]?code|verification[_-]?code|access[_-]?token|code)(?:=|%3[dD])/iu.test(text))return true
 // Generic "code" becomes sensitive when paired with a short numerical
 // credential or expiry/login context, without matching ordinary DOI/date use.
 const digits='(?:\\d[ -]{0,2}){3,9}\\d'
 const numericNearCode=new RegExp('(?:\\b(?:code|pin|verification|authentication)\\b[^.!?]{0,45}'+digits+'|'+digits+'[^.!?]{0,45}\\b(?:code|pin|verify|verification|authenticate)\\b)','iu')
 if(numericNearCode.test(text)||/\b(?:your|this|the)\s+(?:access\s+)?code\b[^.!?]{0,100}\b(?:expires?|valid\s+for|verify|sign[\s-]*in|log[\s-]*in)\b/iu.test(text))return true
 // Common localized verification/reset wording. Accent-insensitive matching
 // catches equivalent plain ASCII templates.
 const latin=text.normalize('NFD').replace(/\p{M}/gu,'')
 return /(?:codigo\s+(?:de\s+)?(?:verificacion|seguridad|confirmacion|acceso|autenticacion|inicio\s+de\s+sesion)|contrasena\s*(?:temporal|[:=])|restablecer\s+(?:tu\s+)?contrasena|code\s+(?:de\s+)?(?:verification|securite|confirmation|connexion|authentification)|mot\s+de\s+passe\s*(?:temporaire|[:=])|reinitialiser\s+(?:votre\s+)?mot\s+de\s+passe|bestatigungscode|sicherheitscode|anmeldecode|verifizierungscode|einmalpasswort|passwort\s*(?:zurucksetzen|[:=])|codigo\s+(?:de\s+)?(?:verificacao|seguranca|autenticacao)|senha\s*(?:temporaria|[:=])|codice\s+(?:di\s+)?(?:verifica|sicurezza|accesso|conferma)|password\s+temporanea|код\s+(?:подтверждения|проверки|входа|безопасности)|одноразов(?:ый|ого)\s+(?:код|пароль)|сброс\s+пароля|пароль\s*[:=]\s*\S)/iu.test(latin)
}
