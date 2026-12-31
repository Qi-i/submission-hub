// v1 owner-scoped triage. No original phrase, URL, address or attachment is
// allowed into modelInput. This remains true if sensitive detection misses.
const signalRules = {
 decision:/decision (?:letter|on|regarding)|accept(?:ed|ance) for publication|reject(?:ed|ion) (?:by|of)|录用通知|审稿决定|採否通知/i,
 revision:/revision (?:required|requested|due)|revise (?:your|the) manuscript|返修|修回|改訂依頼/i,
 review:/invitation to review|review invitation|审稿邀请|査読依頼/i,
 due:/deadline|due (?:date|by|on)|截止|期限/i,
 promo:/special offer|sponsored|unsubscribe|优惠促销|配信停止/i,
 update:/manuscript|submission status|稿件|投稿|原稿/i
};
const privatePatterns=/(?:\botp\b|\b2fa\b|pass(?:word|code|key)|security alert|verification|sign[ -]?in|authenticator|account recovery|recovery code|one[ -]?time|验证码|动态码|安全提醒|密[码钥]|登录|驗證碼|認証|ログイン|パスワード|アクセスキー|인증\s?번호|인증\s?코드|código de (?:acceso|verificación)|code de (?:sécurité|vérification)|\b\d{6,8}\b)/iu;
const featureNames = Object.keys(signalRules);
export function languageOf(value) {
 const s=String(value??'').replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|<[^>]+>/giu,' ').slice(0,16000);
 const count=r=>(s.match(r)||[]).length;
 const han=count(/\p{Script=Han}/gu),kana=count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
 const enWords=(s.match(/\b[a-z]+\b/gi)||[]),enHint=enWords.filter(w=>/^(a|an|and|are|as|at|be|by|can|dear|editor|for|from|in|is|of|on|our|review|submission|thank|the|this|to|we|will|with|you|your)$/i.test(w)).length;
 const nonLatin=count(/[\p{Script=Cyrillic}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Greek}\p{Script=Devanagari}\p{Script=Thai}\p{Script=Hebrew}]/gu);
 const english=enHint>=2 && enWords.length>=4;
 if(kana>=2) return english && enWords.length>=9?'mixed':'ja';
 if(han>=3) return (english && enWords.length>=8)||nonLatin>=8?'mixed':'zh';
 if(nonLatin>=3)return english && enWords.length>=8?'mixed':'other';
 if(english)return 'en';
 if(enWords.length>=5||count(/\p{L}/gu)>=12)return 'other';
 return 'und';
}
export function classifyLocal(mail) {
 const text=String(mail.subject??'')+'\n'+String(mail.body_text??'');
 const language=languageOf(text),sensitive=privatePatterns.test(text),features=featureNames.filter(k=>signalRules[k].test(text));
 const linked=mail.same_owner_paper===true;
 const primary=features.some(k=>['decision','revision','review'].includes(k))&&!features.includes('promo');
 const subject=String(mail.subject??'');
 const important=!sensitive&&linked&&primary&&(signalRules.decision.test(subject)||signalRules.revision.test(subject));
 const ambiguous=!sensitive&&!important&&!features.includes('promo')&&(primary||features.includes('due')||features.includes('update'));
 return {language,sensitive,priority:important?'important':ambiguous?'uncertain':'normal',features,linked,ambiguous};
}
export function modelInput(v){
 if(v.sensitive||!v.ambiguous)return null;
 return {language:['zh','en','ja','other','mixed','und'].includes(v.language)?v.language:'und',
 signals:featureNames.filter(k=>v.features.includes(k)),linked:v.linked===true};
}
export function acceptPriority(value){ return value && Object.keys(value).length===1 && ['normal','uncertain','important'].includes(value.priority)?value.priority:null; }
export function eligible(c,p){return !!c&&p.enabled===true&&!!p.endpointId&&typeof p.revision==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(p.revision)&&c.user_id===p.owner&&c.id===p.endpointId&&c.config_revision===p.revision&&c.declared_free===true&&c.allow_paid===false&&c.key_ready===true&&c.last_test_status==='ok'&&String(c.model||'').toLowerCase()==='magic-thinking-gpt'}
export function canNotify(local,recent,enabled){return enabled===true&&recent===true&&!local.sensitive&&local.linked&&local.priority==='important';}
