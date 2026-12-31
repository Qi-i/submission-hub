export const FORMAT='mail-auto-document-translate-v1';
export const MODEL='magic-translate-gpt';
export const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
export function dedicatedRoute(owner,pref,row){
 const primary=pref?.ai_task_routes?.mail_translation?.routes?.[0];
 return !!(owner&&row&&row.user_id===owner&&uuid(row.id)&&uuid(row.config_revision)&&primary==='endpoint:'+row.id&&String(row.model).trim().toLowerCase()===MODEL&&row.key_ready===true&&row.last_test_status==='ok'&&row.declared_free===true&&row.allow_paid===false&&row.api_protocol==='chat'&&pref.ai_shared_disabled!==true);
}
export function isImportant(triage,mail){return triage?.priority==='important'||(mail.ai_priority??mail.importance??0)>=2;}
export function isForeign(language){return ['en','ja','other','mixed'].includes(language);}
// No externally supplied owner, provider, costs, importance, MIME or text on either action.
export function allowedPayload(p){return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(k=>['action','message_id','target_language'].includes(k))&&(p.action==='capabilities'||(['cached_translation','auto_important','manual_document'].includes(p.action)&&uuid(p.message_id)&&(p.target_language==='zh'||(p.action==='manual_document'&&p.target_language==='en'))));}
export async function runTranslation(p,deps){
 if(!allowedPayload(p))return {status:'ineligible',complete:false};
 if(p.action==='capabilities')return deps.capabilities();
 const manual=p.action==='manual_document',ctx=await deps.context(p);
 if(!ctx||(!manual&&(!ctx.opted||!ctx.important||!isForeign(ctx.language)))||!ctx.route)return {status:'ineligible',complete:false};
 const {key,batches}=ctx;if(!Array.isArray(batches)||!batches.length)return {status:'ineligible',complete:false};
 let data=await deps.read(ctx);
 const merge=rows=>{const maps=[],indices=new Set();for(const r of rows){if(!Number.isSafeInteger(r.part)||r.part<0||r.part>=batches.length||indices.has(r.part))throw Error('invalid cache');indices.add(r.part);if(r.state==='done'){const input=batches[r.part],m=r.mapping;if(!m||Array.isArray(m)||typeof m!=='object'||Object.keys(m).length!==input.length||!input.every(x=>typeof m[x.id]==='string'&&m[x.id].trim()))throw Error('invalid mapping');maps[r.part]=m;}}
 return {mapping:Object.assign({},...maps),complete:maps.filter(Boolean).length===batches.length,missing:batches.findIndex((_,i)=>!indices.has(i)),pending:rows.some(r=>r.state!=='done')};};
 let current=merge(data);
 const done=(v,status)=>({status,complete:true,translation_map:ctx.mode==='structured'?v.mapping:undefined,translation:batches.flat().map(x=>v.mapping[x.id]).join('\n\n'),source_hash:key,document_hash:ctx.documentHash});
 if(current.complete)return done(current,'cached');
 if(current.pending||current.missing<0)return {status:'pending',complete:false};
 if(p.action==='cached_translation')return {status:'miss',complete:false,eligible:true};
 const i=current.missing;
 const reserved=await deps.claim(ctx,i,manual); if(!reserved)return {status:'pending',complete:false};
 // Once reserved (unknown provider outcome included), the same part is never silently sent twice.
 const value=await deps.send(ctx,batches[i],reserved);
 if(!value)return {status:'unavailable',complete:false};
 const m=deps.validate(batches[i],value);
 if(!await deps.finish(ctx,i,reserved,m))return {status:'unavailable',complete:false};
 current=merge(await deps.read(ctx));
 return current.complete?done(current,'translated'):{status:'pending',complete:false,more:manual&&!current.pending};
}
