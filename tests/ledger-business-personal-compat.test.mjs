import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {AI_TASKS,taskPolicy,endpointEligible} from '../supabase/functions/_shared/ai-business-task-policy.mjs';
import {intakeTask,intakeSchema,parseIntakeRecords,withIntakeInstructions} from '../supabase/functions/_shared/ai-business-intake.mjs';
import {personalModelAllowed,ownerPolicyMode} from '../supabase/functions/_shared/mail-auto-policy.mjs';
const source=readFileSync(new URL('../supabase/functions/ledger-ai-recognize/index.ts',import.meta.url),'utf8');
const vision='deepseek-ai/DeepSeek-V4.1-Flash',paid={model:vision,key_ready:true,declared_free:false,allow_paid:true,vision_test_status:'ok',last_test_status:'ok'},manual={allowPaid:true,fallback:false};
test('existing concert and academic intake routes and sparse records survive compatibility release',()=>{
 assert.equal(AI_TASKS.length,8); assert.equal(intakeTask('concert',true),'memory_vision'); assert.equal(intakeTask('paper',false),'academic_text'); assert.equal(intakeSchema('fake'),null);
 const a='endpoint:11111111-1111-4111-8111-111111111111';const pref={ai_task_routes:{memory_vision:{routes:[a],allowPaid:true},intake_instructions:{memory:'Only fixture instruction'}}};
 assert.deepEqual(taskPolicy(pref,'memory_vision').routes,[a]);assert.match(withIntakeInstructions('fixture system',pref,'memory'),/Only fixture instruction/);
 const [draft]=parseIntakeRecords('concert',JSON.stringify({records:[{title:'Synthetic concert',category:'concert',id:'not-authoritative'}]}));assert.equal(draft.title,'Synthetic concert');assert.equal(draft.category,'concert');assert.equal(draft.id,undefined);
 assert.match(source,/intakeTask\(kind,images.length>0\)/);assert.match(source,/parseIntakeRecords\(kind,output\)/);assert.match(source,/kind,task,model:route.name,records,committed:false/);
});
test('all personal vision tasks gate actual image, verified configured model and explicit paid consent',()=>{
 for(const task of ['ledger_vision','memory_vision','academic_vision']){
  assert.equal(personalModelAllowed(task,vision,{enrolled:true,hasImage:true,visionTested:true}),true);assert.equal(personalModelAllowed(task,'other',{enrolled:true,hasImage:true,visionTested:true}),false);
  assert.equal(personalModelAllowed(task,vision,{enrolled:true,hasImage:false,visionTested:true}),false);assert.equal(personalModelAllowed(task,vision,{enrolled:true,hasImage:true,visionTested:false}),false);
  assert.equal(endpointEligible(paid,task,manual,{hasImages:true,consent:true}),true);assert.equal(endpointEligible(paid,task,manual,{hasImages:false,consent:true}),false);assert.equal(endpointEligible(paid,task,manual,{hasImages:true}),false);assert.equal(endpointEligible({...paid,vision_test_status:null},task,manual,{hasImages:true,consent:true}),false);
 }
 for(const task of ['ledger_text','memory_text','academic_text']){assert.equal(personalModelAllowed(task,vision,{enrolled:true}),false);assert.equal(personalModelAllowed(task,'magic-translate-gpt',{enrolled:true}),false);assert.equal(personalModelAllowed(task,vision,{enrolled:false}),true);}
 assert.equal(ownerPolicyMode('a',{user_id:'a',enabled:false}),'personal');assert.equal(ownerPolicyMode('b',{user_id:'a'}),'unavailable');assert.equal(ownerPolicyMode('b',null),'standard');assert.match(source,/personal&&visual\?policy.routes.slice\(0,1\)/);assert.match(source,/personal&&!visual&&\(ep.declared_free!==true\|\|ep.allow_paid!==false\)/);
});
test('entrypoint refuses unauthenticated requests before evidence or provider access and scopes owner lookups',()=>{
 const check=source.indexOf('auth.data.user)return reply');const body=source.indexOf('boundedText(req.body');const provider=source.indexOf('mail_read_endpoint_key_for_config');assert.ok(check>=0&&check<body&&body<provider);assert.match(source,/\.eq\('user_id',uid\)/);assert.match(source,/hasImages:images.length>0/);
});
