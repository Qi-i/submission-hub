// A personal policy is never inferred from a model label, a client field, or
// the presence of an unrelated background classification policy.
export function ownerPolicyMode(owner,row,error=false){
 if(error||typeof owner!=='string'||!owner)return 'unavailable';
 if(row===null)return 'standard';
 return row?.user_id===owner?'personal':'unavailable';
}
export const PERSONAL_VISION_MODEL='deepseek-ai/deepseek-v4.1-flash';
export function personalModelAllowed(task,model,{enrolled=false,hasImage=false,visionTested=false}={}){
 if(!enrolled)return true;
 const m=String(model??'').trim().toLowerCase();
 if(task==='mail_translation')return m==='magic-translate-gpt';
 if(typeof task==='string'&&task.endsWith('_vision'))return m===PERSONAL_VISION_MODEL&&hasImage===true&&visionTested===true;
 return m!==PERSONAL_VISION_MODEL&&m!=='magic-translate-gpt';
}
export const FORMAT='mail-auto-document-translate-v1';
export const MODEL='magic-translate-gpt';
// Reserve room for translation expansion and opaque-ID JSON framing, never a fixed full ceiling per short mail.
export function translationTokenBudget(batch,target,structured=true){
 const length=batch.reduce((n,v)=>n+String(v.text??'').length,0),overhead=structured?batch.length*24:0;
 return Math.min(6500,Math.max(1800,Math.ceil(length*(target==='en'?1.8:1.4))+750+overhead));
}
export const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
export function dedicatedRoute(owner,pref,row){
 const primary=pref?.ai_task_routes?.mail_translation?.routes?.[0];
 return !!(owner&&row&&row.user_id===owner&&uuid(row.id)&&uuid(row.config_revision)&&primary==='endpoint:'+row.id&&String(row.model).trim().toLowerCase()===MODEL&&row.key_ready===true&&row.last_test_status==='ok'&&row.declared_free===true&&row.allow_paid===false&&row.api_protocol==='chat'&&pref.ai_shared_disabled!==true);
}
export function isImportant(triage,mail){return triage?.priority==='important'||(mail.ai_priority??mail.importance??0)>=2;}
export function isForeign(language){return ['en','ja','other','mixed'].includes(language);}
// No externally supplied owner, provider, costs, importance, MIME or text on either action.
export function allowedPayload(p){return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(k=>['action','message_id','target_language'].includes(k))&&(p.action==='capabilities'||(['cached_translation','auto_important','manual_document','retry_document','cached_document'].includes(p.action)&&uuid(p.message_id)&&(p.target_language==='zh'||(['manual_document','retry_document','cached_document'].includes(p.action)&&p.target_language==='en'))));}
export async function runTranslation(p,deps){
 if(!allowedPayload(p))return {status:'ineligible',complete:false};
 if(p.action==='capabilities')return deps.capabilities();
 const retry=p.action==='retry_document',lookup=['cached_translation','cached_document'].includes(p.action),manual=['manual_document','retry_document','cached_document'].includes(p.action),ctx=await deps.context(p);
 if(!ctx||(!manual&&(!ctx.opted||!ctx.important||!isForeign(ctx.language)))||!ctx.route)return {status:'ineligible',complete:false};
 const {key,batches}=ctx;if(!Array.isArray(batches)||!batches.length)return {status:'ineligible',complete:false};
 let data=await deps.read(ctx);
 const merge=rows=>{const maps=[],indices=new Set();for(const r of rows){if(!Number.isSafeInteger(r.part)||r.part<0||r.part>=batches.length||indices.has(r.part))throw Error('invalid cache');indices.add(r.part);if(r.state==='done'){const input=batches[r.part],m=r.mapping;if(!m||Array.isArray(m)||typeof m!=='object'||Object.keys(m).length!==input.length||!input.every(x=>typeof m[x.id]==='string'&&m[x.id].trim()))throw Error('invalid mapping');maps[r.part]=m;}}
 const failed=rows.filter(r=>r.state==='needs_review'||(r.state==='working'&&r.stale===true&&r.dispatch_started===true));
 const recoverable=rows.find(r=>r.state==='retry_required'||(r.state==='working'&&r.stale===true&&r.dispatch_started===false));
 return {mapping:Object.assign({},...maps),complete:maps.filter(Boolean).length===batches.length,missing:batches.findIndex((_,i)=>!indices.has(i)),ambiguous:failed.length>0,retryPart:recoverable?.part,pending:rows.some(r=>r.state==='working'&&r.stale!==true)};};
 let current=merge(data);
 const done=(v,status)=>({status,complete:true,translation_map:ctx.mode==='structured'?v.mapping:undefined,translation:batches.flat().map(x=>v.mapping[x.id]).join('\n\n'),source_hash:key,document_hash:ctx.documentHash});
 if(current.complete)return done(current,'cached');
 if(current.ambiguous)return {status:'needs_review',complete:false};
 if(current.pending)return {status:'pending',complete:false};
 if(current.retryPart!==undefined&&!retry)return {status:'retry_required',complete:false};
 if(retry&&current.retryPart===undefined)return {status:'ineligible',complete:false};
 if(current.missing<0&&!retry)return {status:'needs_review',complete:false};
 if(lookup)return {status:'miss',complete:false,eligible:true};
 const i=retry?current.retryPart:current.missing;
 const reserved=await deps.claim(ctx,i,manual,retry);
 if(!reserved){
  // A competing request can have claimed/completed while this call was reserving.
  // A missing claim does not prove a quota rather than owner/route policy denial.
  const after=merge(await deps.read(ctx));
  if(after.complete)return done(after,'cached');
  if(after.ambiguous)return {status:'needs_review',complete:false};
  if(after.pending)return {status:'pending',complete:false};
  return {status:'unavailable',complete:false,failure_source:'local',failure_code:'local_gate'};
 }
 // Failures after the durable dispatch boundary are never replayed. If DB readback
 // fails we conservatively expose unknown, not a retry option. A completed cache wins.
 const failure=async(error)=>{try{const state=await deps.fail(ctx,i,reserved);
  if(state==='retry_required')return {status:state,complete:false};
  if(state==='done'){const result=merge(await deps.read(ctx));if(result.complete)return done(result,'cached');}
 }catch{/* unknown after durable claim */}return {status:'needs_review',complete:false,...(deps.providerFailure?.(error)||{})};};
 try{
  const value=await deps.send(ctx,batches[i],reserved);
  if(!value)return failure();
  const m=deps.validate(batches[i],value);
  if(!await deps.finish(ctx,i,reserved,m))return failure();
  current=merge(await deps.read(ctx));
  return current.complete?done(current,'translated'):{status:'pending',complete:false,more:manual&&!current.pending&&!current.ambiguous&&current.retryPart===undefined};
 }catch(error){return failure(error);}
}
