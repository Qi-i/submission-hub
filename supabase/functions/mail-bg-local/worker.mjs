import {classifyLocal,modelInput,eligible,acceptPriority,canNotify} from './policy.mjs';
// deps deliberately separate local parsing, model and persistence. The model
// sees a closed vocabulary; it cannot set IDs, produce notifications or dates.
export async function runBatch(deps){
 const jobs=await deps.claim(), result={claimed:jobs.length,finished:0,reserved:0,dispatch_attempted:0,responses:0,failed:0};
 for(const j of jobs){try {
  const local=classifyLocal({subject:j.title_text,body_text:j.visible_text,same_owner_paper:j.same_owner_paper});
  let priority=local.priority,input=modelInput(local);
  if(input && j.model_enabled && j.endpoint_id && j.endpoint_revision){
   try{
    const c=await deps.route(j);
    if(eligible(c,{owner:j.owner_id,enabled:true,endpointId:j.endpoint_id,revision:j.endpoint_revision})){
     let reserved=false,attempted=false,received=false;
     const control={
      reserve:async()=>{if(reserved)return false;reserved=await deps.reserve(j);if(reserved)result.reserved++;return reserved},
      attempted:()=>{if(!reserved||attempted)throw Error('dispatch not reserved');attempted=true;result.dispatch_attempted++},
      response:()=>{if(!attempted||received)throw Error('unattempted response');received=true;result.responses++}
     };
     priority=acceptPriority(await deps.classify(c,input,j,control))??priority;
    }
   }catch{/* one optional failure cannot block language tagging or trigger fallback */}
  }
  // Only independent local evidence may cause an outbox entry. The database
  // again checks owner opt-in, same-owner paper, message age and lease.
  if(await deps.finish(j,local.language,priority,canNotify(local,true,true)))result.finished++;
  else result.failed++;
 }catch{result.failed++;}}
 return result;
}