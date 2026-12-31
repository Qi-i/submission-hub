// In-memory PGlite 0.3.14 (no database/network connections).
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {PGlite}=await import(process.env.PGLITE_ENTRY?pathToFileURL(process.env.PGLITE_ENTRY).href:'@electric-sql/pglite');
const db=new PGlite();
try{
const fixture=await readFile(new URL('./fixtures/mail-atx-disposable.sql',import.meta.url),'utf8');
const baseline=fixture.slice(fixture.indexOf('create schema auth;'),fixture.indexOf('\\ir ../../supabase'));
await db.exec(baseline);
await db.exec('alter table public.mail_messages add column first_saved_at timestamptz');
await db.exec(await readFile(new URL('../supabase/candidates/20261231_mail_translate_owner_budget.sql',import.meta.url),'utf8'));
await db.exec(await readFile(new URL('../supabase/candidates/20261231_mail_translate_future_only.sql',import.meta.url),'utf8'));
await db.exec(`do $test$
declare u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); rev uuid:=gen_random_uuid(); ve uuid:=gen_random_uuid(); vr uuid:=gen_random_uuid(); old uuid:=gen_random_uuid(); historical uuid:=gen_random_uuid(); fresh uuid:=gen_random_uuid(); chinese uuid:=gen_random_uuid(); unknownlang uuid:=gen_random_uuid(); unknown_time uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); oldsave uuid:=gen_random_uuid(); disabled uuid:=gen_random_uuid(); h text:=repeat('a',64); cutoff timestamptz:=now()-interval '1 hour'; x record; l uuid;
begin
 insert into auth.users values(u),(v);
 insert into public.mail_accounts values(a,u,true),(b,v,true);
 insert into public.mail_preferences values(u,false,50,jsonb_build_object('mail_translation',jsonb_build_object('routes',jsonb_build_array('endpoint:'||e)))),(v,false,50,jsonb_build_object('mail_translation',jsonb_build_object('routes',jsonb_build_array('endpoint:'||ve))));
 insert into public.mail_bg_policy values(u,true,true,2,current_date,0,null),(v,true,true,2,current_date,0,null);
 insert into public.mail_ai_endpoints values(u,e,rev,'magic-translate-gpt','https://translate.example.test','chat',true,false,true,'ok'),(v,ve,vr,'magic-translate-gpt','https://translate.example.test','chat',true,false,true,'ok');
 insert into public.mail_auto_translation_optin values(u,e,rev,encode(sha256(convert_to('https://translate.example.test','UTF8')),'hex'),true,cutoff);
 insert into public.mail_messages(id,user_id,account_id,subject,body_text,importance,received_at,first_saved_at) values
 (old,u,a,'Old','Old English',2,cutoff-interval '1 day',cutoff-interval '1 day'),
 (historical,u,a,'Backfill','Historical English',2,cutoff-interval '1 day',now()),
 (oldsave,u,a,'Old archived','English',2,now(),cutoff-interval '1 day'),
 (unknown_time,u,a,'Unknown','English',2,null,now()),
 (fresh,u,a,'New','New English',2,now(),now()),
 (chinese,u,a,'中文','这是中文',0,now(),now()),
 (unknownlang,u,a,'Unknown language','unknown',0,now(),now()),
 (other,v,b,'Other owner','English',2,now(),now());
 insert into public.mail_triage_results values(u,old,'done','en','important','sig'),(u,historical,'done','en','important','sig'),(u,chinese,'done','zh','important','sig'),(u,unknownlang,'done',null,'important','sig'),(v,other,'done','en','important','sig');
 update public.mail_messages set importance=3 where id in (old,historical,oldsave,unknown_time,other);
 if (select count(*) from public.mail_atx_queue)<>1 or not exists(select from public.mail_atx_queue where user_id=u and message_id=fresh) then raise exception 'future queue boundary or cross-owner leak';end if;
 if exists(select from public.mail_atx_context(u,other)) or exists(select from public.mail_atx_context(v,fresh)) then raise exception 'cross-owner context';end if;
 if exists(select from public.mail_atx_context(u,old) where opted) or exists(select from public.mail_atx_context(u,historical) where opted) or exists(select from public.mail_atx_context(u,oldsave) where opted) or exists(select from public.mail_atx_context(u,unknown_time) where opted) then raise exception 'old/null context opted';end if;
 select * into strict x from public.mail_atx_context(u,old);
 if public.mail_atx_claim(u,old,x.snapshot,e,rev,'zh',h,0,false) is not null then raise exception 'historical automatic claim';end if;
 if public.mail_atx_claim(u,old,x.snapshot,e,rev,'zh',h,0,true) is null then raise exception 'historical manual blocked';end if;
 select * into strict x from public.mail_atx_context(u,fresh);
 if not x.opted or not x.important then raise exception 'new context denied';end if;
 l:=public.mail_atx_claim(u,fresh,x.snapshot,e,rev,'zh',h,0,false);
 if l is null or not public.mail_atx_dispatch(u,fresh,x.snapshot,e,rev,'zh',h,0,l) then raise exception 'new automatic denied';end if;
 if public.mail_atx_claim(u,fresh,x.snapshot,e,rev,'zh',h,1,false) is not null then raise exception '6h cap lost';end if;
 update public.mail_bg_policy set last_ai_at=now()-interval '7 hours',budget_spent=2 where user_id=u;
 if public.mail_atx_claim(u,fresh,x.snapshot,e,rev,'zh',h,1,false) is not null then raise exception 'daily background cap lost';end if;
 if (select count(*) from public.test_global_slots)<>2 then raise exception 'unexpected global spend';end if;
 update public.mail_auto_translation_optin set enabled=false where user_id=u;
 if public.mail_atx_dispatch(u,fresh,x.snapshot,e,rev,'zh',h,0,l) then raise exception 'revocation ineffective';end if;
 insert into public.mail_messages(id,user_id,account_id,subject,importance,received_at,first_saved_at) values(disabled,u,a,'While disabled',2,now(),now());
 if exists(select from public.mail_atx_queue where message_id=disabled) then raise exception 'disabled queue';end if;
 update public.mail_auto_translation_optin set enabled=true,enabled_at=now()+interval '1 second' where user_id=u;
 update public.mail_bg_policy set budget_spent=0,last_ai_at=null where user_id=u;
 if exists(select from public.mail_atx_context(u,fresh) where opted) or public.mail_atx_dispatch(u,fresh,x.snapshot,e,rev,'zh',h,0,l) then raise exception 'retry new opt-in cutoff ineffective';end if;
 if has_function_privilege('authenticated','public.mail_atx_context(uuid,uuid)','EXECUTE') or has_function_privilege('authenticated','public.mail_atx_enqueue()','EXECUTE') then raise exception 'ACL changed';end if;
end $test$;`);
assert.equal((await db.query("select count(*)::int as n from public.mail_atx_queue")).rows[0].n,1);
console.log('future-only auto SQL: old/backfill/old-save/null/Chinese/null-language/other owner denied, fresh allowed, historical manual allowed, revoke/re-opt-in fenced, 6h/day2 retained, ACL retained');
}finally{await db.close()}
