// This is a dedicated outbound boundary. The owner's original reader is unchanged.
import {sensitiveMail,isChineseMail} from '../_shared/mail-readable.mjs'
export const TRANSLATION_FORMAT='mail-translation-redacted-v2'
const hidden='⟦敏感信息已隐藏⟧'
const controls=/[\p{Cf}\u0000\u0008\u000b\u000c\u007f]/gu
const urls=/(?:[a-z][a-z0-9+.-]{1,18}:\/\/|https?%3a%2f%2f|\/\/(?=[a-z0-9.-]+\.)|www\.)[^\s<>"'，。；、！？（）【】]+/giu
const bareLinked=/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?:\/|\?)[^\s<>"'，。；、！？（）【】]+/giu
const email=/(?<![\p{L}\p{N}._%+!#$'*\/=?^{}|~-])(?:mailto:)?[\p{L}\p{N}._%+!#$'*\/=?^{}|~-]{1,80}(?:@|＠|%40)(?:[\p{L}\p{N}-]+[.．])+[\p{L}]{2,63}/giu
const query=/(?:[?&#]|%3[fF]|%26)(?:otp|passcode|password|reset[_-]?token|auth[_-]?code|verification[_-]?code|access[_-]?token|code)(?:=|%3[dD])[^ \t\r\n<>]+/giu
const keyBlock=/-----BEGIN [A-Z0-9 ]{0,48}(?:PRIVATE KEY|SECRET KEY|PGP MESSAGE)-----[\s\S]*?(?:-----END [A-Z0-9 ]{0,48}(?:PRIVATE KEY|SECRET KEY|PGP MESSAGE)-----|$)/giu
const tokenShape=/\b(?:eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}|(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{8,}|(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}|sk-[A-Za-z0-9_-]{12,}|xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[A-Z0-9]{16})\b/gu
const imageAlt=/\[(?:image|logo|图片|图像|图标)\s*:[^\]\n]{0,180}\]|^[ \t]*(?:logo|image|image alt|alt text)[ \t]*:[^\n]*$/gimu
const secretName=/(?:\b(?:password|passphrase|(?:recovery|backup|seed|mnemonic|secret)\s+phrase|authorization|proxy-authorization|set-cookie|cookie|secret|(?:access|refresh|reset|session|login|auth|bearer)[\s_-]*token|(?:api|private|secret)[\s_-]*key|contrase(?:ñ|n)a|mot\s+de\s+passe|passwort|senha)\b|密码|密碼|口令|恢复助记词|恢复短语|復原短語|備份助記詞|復旧フレーズ|リカバリーフレーズ|복구\s*문구|frase\s+de\s+recuperaci[oó]n|phrase\s+de\s+récupération|wiederherstellungsphrase|пароль|パスワード|비밀번호)/u.source
const codeName=/(?:\b(?:otp|totp|hotp|pin|passcode|verification\s+code|security\s+(?:code|pin)|(?:one[\s-]*time|single[\s-]*use)\s+(?:code|pin|passcode)|(?:login|log[\s-]*in|sign[\s-]*in|confirmation|authentication|authorization|access|recovery|backup|secondary|activation|reset|mfa|apple\s+(?:account|id))\s+code|your\s+(?:temporary\s+|access\s+)?code)\b|恢复码|復原碼|備用碼|备用码|次级码|激活码|啟用碼|重置码|リカバリーコード|バックアップコード|복구 코드|백업 코드|验证码|驗證碼|授权码|授權碼|確認碼|确认码|认证码|認證碼|校验码|校驗碼|动态口令|動態口令|ログインコード|認証コード|確認コード|確認番号|ワンタイムコード|인증\s*(?:번호|코드)|확인\s*(?:번호|코드)|(?:c[oó]digo|code|codice)\s+(?:de\s+|di\s+)?(?:verificaci[oó]n|verification|vérification|seguridad|sécurité|verifica|sicurezza|confirma[cç][aã]o|confirmación|confirmation|autenticaci[oó]n|autentica[cç][aã]o|acceso|connexion|accesso|recuperaci[oó]n|récupération|respaldo|secours|activación|activation)|bestätigungscode|bestaetigungscode|wiederherstellungscode|ersatzcode|aktivierungscode|sicherheitscode|verifizierungscode|код\s+(?:подтверждения|проверки|входа|безопасности))/u.source
const credentialCue=new RegExp(codeName+'|'+/(?:\b(?:temporary|one[\s-]*time)\s+password\b|临时密码|臨時密碼|一次性密码|一次性密碼|ワンタイムパスワード|일회용\s*비밀번호|einmalpasswort|одноразов(?:ый|ого)\s+(?:код|пароль))/u.source,'iu')
const assignment=/(?:[=:：]\s*|(?:\b(?:is|est|es|ist|é|e|è|lautet|is as follows)\b|为|為|是|如下|は|입니다)\s*)/u.source
const softSecretCue=new RegExp(secretName+'[ \\t]+(?:below|as\\s+follows|appears\\s+below|follows)[\\s:：.!]*$','iu')
const secretAssignment=new RegExp(secretName+'[ \\t]*'+assignment,'iu')
const codeAssignment=new RegExp(codeName+'[ \\t]*'+assignment,'iu')
const softCodeCue=new RegExp(codeName+'|'+/\b(?:your|this|the)\s+code\b|\b(?:verify|authenticate|confirm)\b.{0,55}\b(?:identity|account|login|sign[\s-]*in)\b/iu.source,'iu')
const destinationHeader=/^\s*(?:subject|from|to|reply-to|cc|bcc|发件人|收件人|发件地址|收件地址)\s*[:：]/iu
const activeInstruction=/\b(?:use|enter|paste|provide|type|submit)\b[^.!?]{0,60}\b(?:verify|authenticate|sign[\s-]*in|log[\s-]*in|reset your password)\b/iu
const uppercaseToken=/(?<![\p{L}\p{N}])[A-Z]{4,16}(?![\p{L}\p{N}])/gu
const isolatedDigits=/^\s*["'「『(\[]?\s*[0-9][0-9\s.,\p{Pd}·]*\s*["')\]」』]?\s*$/u
const standaloneCode=/^\s*[「『“"'(\[]?(?:[0-9](?:[ \t-]{0,2}[0-9]){2,12}|(?=[A-Za-z0-9_-]{4,24}[」』”"'\])]?[\s.!]?$)(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{4,24})[」』”"'\])]?[\s.!]?$/u
const nextValueCue=/(?:[:：=]|\b(?:below|as\s+follows|here\s+is|use\s+this)\b[.!]?\s*|如下[。！]?\s*)$/iu
const boilerplate=/^(?:(?:if\s+(?:you\s+did\s+not|you\s+didn't|this\s+was(?:n't| not)\s+you)\s+(?:request\s+(?:this|the)\s+(?:code|change)|initiate\s+this\s+request),?\s+(?:you\s+can\s+)?(?:safely\s+)?(?:ignore\s+this\s+(?:email|message)|contact\s+(?:our\s+)?support)[.!]?)|(?:please\s+(?:do\s+not|never)\s+(?:share|forward)\s+(?:this|your|the)\s+(?:verification\s+)?code[.!]?)|(?:(?:this|the)\s+code\s+(?:expires?\s+in|is\s+valid\s+for)\s+(?:\d{1,2}|five|ten|fifteen)\s+minutes?[.!]?))$/iu
const technicalBits=/^(?:[•·*-]\s*)?(?:[A-Z0-9][A-Z0-9._/+=-]{3,255}|(?:[A-Z0-9]{2,12}[ -]){1,6}[A-Z0-9]{2,12})[.!]?\s*$/u
const numbered=/(?<!\p{N})(?:[0-9][ \t\p{Pd}.,·]{0,3}){2,}[0-9](?!\p{N})/gu
const hybrid=/(?<![\p{L}\p{N}])(?=[A-Za-z0-9_-]{4,})(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*[0-9])[A-Za-z0-9_-]{4,256}(?![\p{L}\p{N}])/gu
const hugeAtom=/(?<![\p{L}\p{N}])[A-Za-z0-9_+\/=-]{16,}(?![\p{L}\p{N}])/gu
// Exact, bounded explanatory templates in credential-bearing messages.
// No raw arbitrary prose or standalone words can pass merely because another
// credential on a different line was already recognized.
function safeCarrierSentence(s){
 return plainPublicFooter.test(s)||plainPublicDateLine.test(s)||boilerplate.test(s)||
 /^(?:(?:please review (?:the|your recent) account activity(?: if you did not request this change)?|you can review ordinary account activity|review the account activity if you were not expecting this request|please confirm the change if this was you|please use the ordinary help page to learn more|it expires in (?:\d{1,2}|five|ten|fifteen) minutes?|this is a security notification|we noticed an unusual sign-in from another device|a new sign-in from a device)[.!]?|(?:请勿将此验证码告知他人|如果不是您本人操作，请联系支持团队|这是一封安全通知)[。！]?|(?:このコードを他人に教えないでください)[。]?)$/iu.test(s)
}
// Public calendar facts are not access codes. Protect ONLY complete,
// recognizable date/year/time forms when no credential wording is present.
// Bare years (including an isolated 2026) are never allowlisted.
const publicYear=/(?:©[ \t]*(?:19|20)\d{2}(?!\d)|\b(?:copyright|year|年度|年份)[ \t:：]*(?:19|20)\d{2}\b|(?<![\p{L}\p{N}])(?:19|20)\d{2}(?=[ \t]+(?:Google|Microsoft|Apple|Springer Nature|Springer|Wiley|Elsevier)\s*(?:LLC|Inc\.?|Ltd\.?|GmbH|Limited)?(?:[.,; ]|$)))/giu
const publicDate=/\b(?:19|20)\d{2}[-\/](?:0[1-9]|1[0-2])[-\/](?:0[1-9]|[12]\d|3[01])(?:[ T](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:Z|[ \t]+UTC)?)?\b/gu
const publicTime=/\b(?:time|at|时间|时间为|時刻)[ \t:：]*(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?:[ \t]*(?:AM|PM|UTC|GMT))?\b/giu
const plainPublicFooter=/^(?:©[ \t]*|copyright[ \t]+)?(?:19|20)\d{2}[ \t]+(?:Google|Microsoft|Apple|Springer Nature|Springer|Wiley|Elsevier)[ \t]*(?:LLC|Inc\.?|Ltd\.?|GmbH|Limited)?[.!]?$/iu
const plainPublicDateLine=/^(?:date|year|time|日期|年份|年度|时间)[ \t:：]+(?:(?:19|20)\d{2}(?:[-\/](?:0[1-9]|1[0-2])[-\/](?:0[1-9]|[12]\d|3[01]))?|(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)[.!]?$/iu
function ordinaryCalendarSpans(s){
 if(softCodeCue.test(s)||credentialCue.test(s)||secretAssignment.test(s)||activeInstruction.test(s)||softSecretCue.test(s)||/\b(?:token|credential|code|pin|otp|password|secret|key)\b/iu.test(s))return []
 const ranges=[...s.matchAll(publicYear),...s.matchAll(publicDate),...s.matchAll(publicTime)]
  .map(m=>[m.index,m.index+m[0].length]).sort((a,b)=>a[0]-b[0])
 const out=[]
 for(const r of ranges){const last=out.at(-1);if(last&&r[0]<=last[1])last[1]=Math.max(last[1],r[1]);else out.push(r)}
 return out
}
function maskSecurityAtoms(s,mask,anchored=false){
 let result='',offset=0
 const apply=part=>{let t=part.replace(numbered,mask).replace(hybrid,mask).replace(hugeAtom,mask);return anchored?t.replace(uppercaseToken,mask):t}
 for(const [begin,end] of ordinaryCalendarSpans(s)){result+=apply(s.slice(offset,begin))+s.slice(begin,end);offset=end}
 return result+apply(s.slice(offset))
}
const canTranslate=s=>/\p{L}/u.test(s.replaceAll(hidden,''))
const realText=s=>s.replaceAll(hidden,'').replace(/\s+/g,' ').trim()
const unlabelling=new RegExp(secretName+'|'+codeName,'giu')
function hasMeaningfulText(s){
 return s.split('\n').some(line=>{
  if(!line.includes(hidden))return canTranslate(line)
  const tail=line.replaceAll(hidden,'').replace(unlabelling,'').replace(/\b(?:your|the|this|is|are|code|was|de|es|ist)\b|为|為|是/giu,'')
  return canTranslate(tail)
 })
}
const normalized=s=>s.normalize('NFKC').replace(controls,'')
function codeLike(s){
 const t=realText(s)
 return !!t&&!/^\d{1,3}[.)]\s+\p{L}/u.test(t)&&technicalBits.test(t)
}
export function redactTranslationMail(subject,body){
 const raw=String(body??'').replace(/\r\n?/g,'\n').replace(controls,'')
 const folded=normalized(raw),header=normalized(String(subject??''))
 const carrier=credentialCue.test(header)||credentialCue.test(folded)||secretAssignment.test(folded)||softSecretCue.test(header)||folded.split('\n').some(s=>softSecretCue.test(s))||activeInstruction.test(folded)
 const guarded=carrier||sensitiveMail(header,folded)||credentialCue.test(header)||credentialCue.test(folded)||secretAssignment.test(folded)||activeInstruction.test(folded)||activeInstruction.test(folded)||folded.split('\n').some(s=>softSecretCue.test(s))
 // Avoid NFKC changes to scientific symbols in ordinary correspondence.
 let text=guarded?folded:raw,redacted=false,omittedSegments=0
 const replace=(re,value=hidden,isCredential=false)=>{
  text=text.replace(re,()=>{redacted=true;return value})
 }
 replace(keyBlock,hidden,true)
 // Mere reference or tracking links are omitted, as in v9; they do not
 // falsely imply that an access code was hidden. Credential query strings
 // are still never forwarded, and explicit sensitive values are masked.
 text=text.replace(urls,'').replace(bareLinked,'');replace(email);replace(query,hidden,true)
 replace(tokenShape,hidden,true);text=text.replace(imageAlt,'')
 const bodyClaimsValue=credentialCue.test(text)||secretAssignment.test(text)||activeInstruction.test(text)
 const intermediate=[]
 let waitingValue=false,dropRemainder=false
 for(let s of text.split('\n')){
  if(!s.trim()){dropRemainder=false;intermediate.push('');continue}
  if(dropRemainder){redacted=true;omittedSegments++;continue}
  if(waitingValue){
   redacted=true;omittedSegments++
   intermediate.push(hidden);waitingValue=false;dropRemainder=true
   continue
  }
  if(guarded&&destinationHeader.test(s)){redacted=true;omittedSegments++;continue}
  const secret=secretAssignment.exec(s)
  if(secret){
   const rest=s.slice(secret.index+secret[0].length).trim()
   redacted=true
   intermediate.push(hidden)
   if(rest){dropRemainder=true}
   else waitingValue=true
   continue
  }
  const code=codeAssignment.exec(s)
  if(code){
   const start=code.index+code[0].length,tail=s.slice(start).trim().replace(/^[:：=]+\s*/u,'')
   const match=/^(?:[「『“"'(\[]?[ \t]*)?(?:[0-9](?:[ \t-]{0,2}[0-9]){3,9}|(?=[a-z0-9_-]{4,24}(?:$|[\s.!?。！？」』”"'\])]))(?=[a-z0-9_-]*[0-9])[a-z0-9_-]{4,24})(?:[ \t]*[」』”"'\])])?(?=$|[.!?。！？]|\s)/iu.exec(tail)
   redacted=true
   const suffix=match?tail.slice(match[0].length):''
   // An unknown value or delimiter never licenses the remainder for translation.
   const follow=/^[.!?。！？]\s*[\p{L}]/u.test(suffix)&&safeCarrierSentence(suffix.slice(1).trim())?suffix:''
   if(!tail)waitingValue=true
   intermediate.push(code[0].trimEnd()+' '+hidden+
    follow.replace(numbered,hidden).replace(hybrid,hidden).replace(hugeAtom,hidden))
   continue
  }
  if(guarded){
   if(ordinaryCalendarSpans(s).length===0&&(isolatedDigits.test(s)||/^\s*["'「『(\[]?[\p{L}][\p{L}\p{N}_.+/=-]{3,63}["')\]」』]?[.!]?\s*$/u.test(s))){redacted=true;omittedSegments++;intermediate.push(hidden);continue}
   const anchored=standaloneCode.test(s)||activeInstruction.test(s)||
    (softCodeCue.test(s)&&!/\b(?:expires?|valid for|minutes?|seconds?)\b/iu.test(s))
   const atom=()=>{redacted=true;return hidden}
   s=maskSecurityAtoms(s,atom,anchored)
   if(ordinaryCalendarSpans(s).length===0&&codeLike(s)){redacted=true;omittedSegments++;intermediate.push(hidden);continue}
   if(((softCodeCue.test(s)||credentialCue.test(s)||activeInstruction.test(s))&&nextValueCue.test(s.trim()))||softSecretCue.test(s))waitingValue=true
  }
  intermediate.push(s)
 }
 // An unstructured credential carrier is not equivalent to an ordinary sign-in
 // notification. If it advertises a credential without a found value, allow
 // only explicitly recognized boilerplate through the model boundary.
 const strictCarrier=carrier||bodyClaimsValue
 const safe=intermediate.map(s=>{
  if(strictCarrier&&realText(s)&&!safeCarrierSentence(realText(s))){
   redacted=true;omittedSegments++;// Already-produced code label is a constant matched name plus mask;
   // only independently approved trailing sentences may remain.
   if(s.includes(hidden)){
    const label=codeAssignment.exec(s)
    if(label&&label.index===0&&s.slice(label[0].length).trim().startsWith(hidden))return s
    if(/^(?:use|enter) ⟦敏感信息已隐藏⟧ to (?:verify|authenticate) your (?:identity|account)[.!]?$/iu.test(s.trim()))return s
   }
   redacted=true;return hidden
  }
  return s
 }).join('\n').replace(/\n{3,}/g,'\n\n').trim()
 return {text:hasMeaningfulText(safe)?safe:'',redacted,omitted_segments:omittedSegments,guarded}
}
export function unchangedMailLanguage(text,target){
 const s=realText(text)
 if(target==='zh')return isChineseMail(s)&&!/([A-Za-z]{2,}\s+){4,}[A-Za-z]{2,}/u.test(s)
 if(target!=='en'||/[^\p{Script=Latin}\p{Z}\p{P}\p{N}\p{S}\s]/u.test(s)||/[àâçèéêëîïôùûüñßãõäö]/iu.test(s))return false
 const words=s.toLowerCase().match(/[a-z]+/g)||[]
 const english=new Set('the and is are was were have has had you your we our this that if will can for from with not please would thanks thank must should due before after of to in on could'.split(' '))
 const hints=new Set(words.filter(w=>english.has(w)))
 const foreign=/\b(?:merci|bonjour|veuillez|votre|vielen|bitte|ihre|weiter|gracias|hola|correo|usted|su cuenta|verifique|obrigado|prezado|senha|nossa)\b/i
 return words.length>=7&&hints.size>=4&&words.filter(w=>english.has(w)).length/words.length>=.28&&!foreign.test(s)
}
