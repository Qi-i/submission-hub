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
