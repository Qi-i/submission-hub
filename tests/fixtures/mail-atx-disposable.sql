-- psql -X -v ON_ERROR_STOP=1 -d scratch_atx -f tests/fixtures/mail-atx-disposable.sql
-- Disposable database only; fail before mutation when any relevant schema already exists.
do $$begin if current_database() not like 'scratch_atx%' or to_regclass('public.mail_messages') is not null or to_regnamespace('auth') is not null then raise exception 'empty scratch_atx database required';end if;end$$;
create schema auth;
do $$begin if not exists(select from pg_roles where rolname='anon')then create role anon;end if;if not exists(select from pg_roles where rolname='authenticated')then create role authenticated;end if;if not exists(select from pg_roles where rolname='service_role')then create role service_role;end if;end$$;
create table auth.users(id uuid primary key);
create table public.mail_accounts(id uuid primary key,user_id uuid,enabled boolean);
create table public.mail_messages(id uuid primary key,user_id uuid,account_id uuid,subject text,body_text text,snippet text,cloud_archive_path text,importance smallint,ai_priority smallint,paper_id uuid,received_at timestamptz);
create table public.mail_triage_results(user_id uuid,message_id uuid,state text,language text,priority text,source_sig text);
create table public.mail_bg_policy(user_id uuid primary key,enabled boolean,bg_ai_opt_in boolean,ai_daily_cap integer,budget_day date,budget_spent integer,last_ai_at timestamptz);
create table public.mail_preferences(user_id uuid,ai_shared_disabled boolean,ai_daily_limit integer,ai_task_routes jsonb);
create table public.mail_ai_endpoints(user_id uuid,id uuid,config_revision uuid,model text,api_url text,api_protocol text,declared_free boolean,allow_paid boolean,key_ready boolean,last_test_status text);
create table public.test_global_slots(owner_id uuid);
create function public.mail_claim_ai_slot(who uuid,lim integer) returns boolean language plpgsql as $$begin insert into public.test_global_slots values(who);return true;end$$;
\ir ../../supabase/candidates/20261231_mail_translate_owner_budget.sql
do $$
declare u uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); rev uuid:=gen_random_uuid(); h text:=repeat('a',64); x record; l uuid; other uuid;begin
 insert into auth.users values(u),(v);insert into public.mail_accounts values(a,u,true);
 insert into public.mail_preferences values(u,false,50,jsonb_build_object('mail_translation',jsonb_build_object('routes',jsonb_build_array('endpoint:'||e))));
 insert into public.mail_bg_policy values(u,true,true,2,current_date,0,null);
 insert into public.mail_ai_endpoints values(u,e,rev,'magic-translate-gpt','https://translate.example.test','chat',true,false,true,'ok');
 insert into public.mail_messages(id,user_id,account_id,subject,body_text,importance) values(m,u,a,'Decision','Dear author, please review your paper.',2);
 select * into strict x from public.mail_atx_context(u,m);
 if x.opted then raise exception 'opt-in missing allowed';end if;
 if exists(select from public.mail_atx_context(v,m)) then raise exception 'cross owner';end if;
 insert into public.mail_auto_translation_optin values(u,e,rev,x.url_digest,true,now());
 if exists(select from public.mail_atx_due()) then raise exception 'unexpected retrospective sweep';end if;
 update public.mail_messages set importance=3 where id=m;
 if not exists(select from public.mail_atx_due()) then raise exception 'future important not queued';end if;
 if exists(select from public.mail_atx_due()) then raise exception 'duplicate queue lease';end if;
 select * into strict x from public.mail_atx_context(u,m);
 l:=public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,0,false);if l is null then raise exception 'initial reserve';end if;
 if not public.mail_atx_dispatch(u,m,x.snapshot,e,rev,'zh',h,0,l) then raise exception 'valid dispatch denied';end if;
 if public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,0,true) is not null then raise exception 'manual duplicate';end if;
 if public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,1,false) is not null then raise exception '6h gate';end if;
 update public.mail_bg_policy set last_ai_at=now()-interval '7 hours',budget_spent=2 where user_id=u;
 if public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,1,false) is not null then raise exception 'shared global cap';end if;
 if (select count(*) from public.test_global_slots)<>1 then raise exception 'budget claims not unique';end if;
 -- Initial dispatched part cannot be reclaimed after an unknown result.
 if not public.mail_atx_begin_dispatch(u,m,x.snapshot,e,rev,'zh',h,0,l) then raise exception 'durable mark';end if;
 if public.mail_atx_begin_dispatch(u,m,x.snapshot,e,rev,'zh',h,0,l) then raise exception 'duplicate send mark';end if;
 -- Proven no-dispatch failure stays retryable; explicit retry rotates lease without spending background quota.
 other:=public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,1,true);
 if other is null or public.mail_atx_fail(u,m,'zh',h,1,other)<>'retry_required' then raise exception 'proven failure';end if;
 if public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,1,true) is not null then raise exception 'silent manual replay';end if;
 if public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,1,true,true) is null then raise exception 'explicit safe retry denied';end if;
 if public.mail_atx_begin_dispatch(u,m,x.snapshot,e,rev,'zh',h,1,other) then raise exception 'stale lease dispatched';end if;
 if public.mail_atx_fail(u,m,'zh',h,0,l)<>'needs_review' or public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,0,true,true) is not null then raise exception 'ambiguous replay';end if;
 if (select count(*) from public.test_global_slots)<>3 then raise exception 'manual global budget not reserved';end if;
 update public.mail_preferences set ai_daily_limit=null where user_id=u;
 if public.mail_atx_claim(u,m,x.snapshot,e,rev,'zh',h,2,true) is not null or exists(select from public.mail_auto_translation_parts where user_id=u and part=2) then raise exception 'missing manual cap';end if;
 update public.mail_preferences set ai_daily_limit=50 where user_id=u;

 update public.mail_messages set subject='changed' where id=m;
 if public.mail_atx_dispatch(u,m,x.snapshot,e,rev,'zh',h,0,l) then raise exception 'stale original';end if;
 if has_function_privilege('authenticated','public.mail_atx_due()','EXECUTE') or has_table_privilege('authenticated','public.mail_auto_translation_parts','SELECT') then raise exception 'RLS grants';end if;
end$$;
