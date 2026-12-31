-- Candidate only. PostgreSQL 17. No rows seeded, no production queue or cron enabled.
begin;
create table public.mail_auto_translation_optin (
 user_id uuid primary key references auth.users on delete cascade,
 endpoint_id uuid not null, endpoint_revision uuid not null,
 endpoint_url_sha256 text not null check (endpoint_url_sha256 ~ '^[a-f0-9]{64}$'),
 enabled boolean not null default false, enabled_at timestamptz not null default now()
);
create table public.mail_auto_translation_parts (
 user_id uuid not null references auth.users on delete cascade,message_id uuid not null references public.mail_messages(id) on delete cascade,
 target text not null check(target in ('zh','en')),source_hash text not null check (source_hash ~ '^[a-f0-9]{64}$'),
 part integer not null check(part between 0 and 999), state text not null check(state in ('working','done','retry_required','needs_review')), 
 lease uuid not null, dispatch_started boolean not null default false, mode text not null check(mode in ('auto','manual')), mapping jsonb,
 created_at timestamptz not null default now(),primary key(user_id,message_id,target,source_hash,part)
);
alter table public.mail_auto_translation_optin enable row level security;
alter table public.mail_auto_translation_parts enable row level security;
revoke all on public.mail_auto_translation_optin,public.mail_auto_translation_parts from public,anon,authenticated;
grant select on public.mail_auto_translation_optin to service_role;
grant select,insert,update on public.mail_auto_translation_parts to service_role;
-- SQL repeats identity, live route revision and source checks during claim, dispatch and completion.
create function public.mail_atx_context(p_owner uuid,p_message uuid) returns table(
 snapshot text, ep uuid, rev uuid, url_digest text, opted boolean, important boolean
) language sql stable security invoker set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(m.subject,m.body_text,m.snippet,m.account_id,m.cloud_archive_path)::text,'UTF8')),'hex'),
 e.id,e.config_revision,encode(sha256(convert_to(e.api_url,'UTF8')),'hex'),
 coalesce(p.enabled and p.bg_ai_opt_in and o.enabled and o.endpoint_id=e.id and o.endpoint_revision=e.config_revision and o.endpoint_url_sha256=encode(sha256(convert_to(e.api_url,'UTF8')),'hex'),false),
 (coalesce(m.ai_priority,m.importance,0)>=2 or coalesce(j.state='done' and j.priority='important' and j.source_sig=md5(jsonb_build_array(m.subject,left(m.body_text,16000),m.paper_id,m.account_id,m.received_at)::text),false))
 from public.mail_messages m join public.mail_accounts a on a.user_id=m.user_id and a.id=m.account_id and a.enabled
 join public.mail_preferences r on r.user_id=m.user_id and r.ai_shared_disabled is not true
 join public.mail_ai_endpoints e on e.user_id=m.user_id and 'endpoint:'||e.id::text=r.ai_task_routes->'mail_translation'->'routes'->>0
 and lower(trim(e.model))='magic-translate-gpt' and e.api_protocol='chat' and e.declared_free and e.allow_paid is false and e.key_ready and e.last_test_status='ok'
 left join public.mail_bg_policy p on p.user_id=m.user_id
 left join public.mail_auto_translation_optin o on o.user_id=m.user_id
 left join public.mail_triage_results j on j.user_id=m.user_id and j.message_id=m.id
 where m.user_id=p_owner and m.id=p_message
$$;
create function public.mail_atx_claim(p_owner uuid,p_message uuid,p_snapshot text,p_endpoint uuid,p_revision uuid,p_target text,p_hash text,p_part int,p_manual boolean,p_retry boolean default false)
returns uuid language plpgsql security invoker set search_path='' as $$
declare pol public.mail_bg_policy%rowtype; c record; t timestamptz:=clock_timestamp(); d date:=(t at time zone 'UTC')::date; lim int; token uuid:=gen_random_uuid();
begin
 if p_manual is null or p_retry is null or (p_retry and not p_manual) then return null; end if;
 if not p_manual then
  select * into pol from public.mail_bg_policy where user_id=p_owner and enabled and bg_ai_opt_in for update;
  if not found or p_target<>'zh' or coalesce(pol.ai_daily_cap,0)<=0 or coalesce(pol.last_ai_at>t-interval '6 hours',false) or (pol.budget_day=d and pol.budget_spent>=least(2,pol.ai_daily_cap)) then return null;end if;
 end if;
 select * into c from public.mail_atx_context(p_owner,p_message);
 if not found or (c.snapshot,c.ep,c.rev) is distinct from (p_snapshot,p_endpoint,p_revision) or (not p_manual and not (c.opted and c.important)) then return null; end if;
 if p_retry then
  -- Expired pre-dispatch lease can be replaced only by explicit owner action. Mark/claim are fenced by old lease and row lock.
  update public.mail_auto_translation_parts set state='working',lease=token,mode='manual',created_at=t,mapping=null,dispatch_started=false
  where user_id=p_owner and message_id=p_message and target=p_target and source_hash=p_hash and part=p_part and not dispatch_started
  and (state='retry_required' or (state='working' and created_at<=t-interval '5 minutes'));
 else
  insert into public.mail_auto_translation_parts(user_id,message_id,target,source_hash,part,state,lease,mode)
  values(p_owner,p_message,p_target,p_hash,p_part,'working',token,case when p_manual then 'manual' else 'auto' end) on conflict do nothing;
 end if;
 if not found then return null;end if;
 -- All real requests (including explicit manual ones) use the existing global
 -- user-configured quota; only background claims additionally use 2/day and 6h.
 select least(coalesce(ai_daily_limit,0),50) into lim from public.mail_preferences where user_id=p_owner;
 if coalesce(lim,0)<1 or not public.mail_claim_ai_slot(p_owner,lim) then
  if p_retry then
   update public.mail_auto_translation_parts set state='retry_required' where user_id=p_owner and message_id=p_message and target=p_target and source_hash=p_hash and part=p_part and lease=token;
  else
   delete from public.mail_auto_translation_parts where user_id=p_owner and message_id=p_message and target=p_target and source_hash=p_hash and part=p_part and lease=token;
  end if;return null;
 end if;
 if not p_manual then
  update public.mail_bg_policy set budget_day=d,budget_spent=case when budget_day=d then budget_spent+1 else 1 end,last_ai_at=t where user_id=p_owner;
 end if;return token;
end $$;
grant delete on public.mail_auto_translation_parts to service_role;
create function public.mail_atx_dispatch(p_owner uuid,p_message uuid,p_snapshot text,p_endpoint uuid,p_revision uuid,p_target text,p_hash text,p_part int,p_lease uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.mail_atx_context(p_owner,p_message) c join public.mail_auto_translation_parts s on s.user_id=p_owner and s.message_id=p_message
 where c.snapshot=p_snapshot and c.ep=p_endpoint and c.rev=p_revision and s.target=p_target and s.source_hash=p_hash and s.part=p_part and s.lease=p_lease and s.state='working'
 and (s.mode='manual' or (c.opted and c.important)) and s.created_at>now()-interval '5 minutes')
$$;
revoke execute on function public.mail_atx_context(uuid,uuid),public.mail_atx_claim(uuid,uuid,text,uuid,uuid,text,text,int,boolean,boolean),public.mail_atx_dispatch(uuid,uuid,text,uuid,uuid,text,text,int,uuid) from public,anon,authenticated;
grant execute on function public.mail_atx_context(uuid,uuid),public.mail_atx_claim(uuid,uuid,text,uuid,uuid,text,text,int,boolean,boolean),public.mail_atx_dispatch(uuid,uuid,text,uuid,uuid,text,text,int,uuid) to service_role;
-- Fenced durable boundary, immediately before HTTP write. If it committed but its
-- response was lost, the state is UNKNOWN, never proven undelivered.
create function public.mail_atx_begin_dispatch(p_owner uuid,p_message uuid,p_snapshot text,p_endpoint uuid,p_revision uuid,p_target text,p_hash text,p_part int,p_lease uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.mail_auto_translation_parts set dispatch_started=true
 where user_id=p_owner and message_id=p_message and target=p_target and source_hash=p_hash and part=p_part and lease=p_lease and state='working' and not dispatch_started
 and public.mail_atx_dispatch(p_owner,p_message,p_snapshot,p_endpoint,p_revision,p_target,p_hash,p_part,p_lease);
 return found;
end $$;
-- Failure path does not release an already-used token. The locked row decides
-- status; a client cannot claim it was undelivered, and stale leases cannot update.
create function public.mail_atx_fail(p_owner uuid,p_message uuid,p_target text,p_hash text,p_part int,p_lease uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare v text;
begin
 update public.mail_auto_translation_parts set state=case when dispatch_started then 'needs_review' else 'retry_required' end
 where user_id=p_owner and message_id=p_message and target=p_target and source_hash=p_hash and part=p_part and lease=p_lease and state='working'
 returning state into v;
 if found then return v;end if;
 select state into v from public.mail_auto_translation_parts where user_id=p_owner and message_id=p_message and target=p_target and source_hash=p_hash and part=p_part and lease=p_lease and state='done';
 return coalesce(v,'needs_review');
end $$;
revoke execute on function public.mail_atx_begin_dispatch(uuid,uuid,text,uuid,uuid,text,text,int,uuid),public.mail_atx_fail(uuid,uuid,text,text,int,uuid) from public,anon,authenticated;
grant execute on function public.mail_atx_begin_dispatch(uuid,uuid,text,uuid,uuid,text,text,int,uuid),public.mail_atx_fail(uuid,uuid,text,text,int,uuid) to service_role;
-- Only future owner-opted-in changes are enqueued. No historical sweep and no cron by default.
create table public.mail_atx_queue (
 user_id uuid not null references auth.users on delete cascade,
 message_id uuid not null references public.mail_messages on delete cascade,
 next_at timestamptz not null default now(), lease uuid,primary key(user_id,message_id)
);
alter table public.mail_atx_queue enable row level security;
revoke all on public.mail_atx_queue from public,anon,authenticated;
grant select,insert,update,delete on public.mail_atx_queue to service_role;
create function public.mail_atx_enqueue() returns trigger language plpgsql security definer set search_path='' as $$
declare m uuid;begin
 if tg_table_name='mail_triage_results' then
  if new.state<>'done' or new.priority is distinct from 'important' or new.language not in ('en','ja','mixed','other') then return new;end if;
  m:=new.message_id;
 else
  if coalesce(new.ai_priority,new.importance,0)<2 then return new;end if;
  m:=new.id;
 end if;
 if exists(select 1 from public.mail_auto_translation_optin where user_id=new.user_id and enabled) then
  insert into public.mail_atx_queue(user_id,message_id) values(new.user_id,m)
  on conflict(user_id,message_id) do update set next_at=now(),lease=null;
 end if;return new;
end $$;
revoke execute on function public.mail_atx_enqueue() from public,anon,authenticated;
create trigger mail_atx_tag_after after insert or update of state,priority,source_sig on public.mail_triage_results for each row execute function public.mail_atx_enqueue();
create trigger mail_atx_priority_after after insert or update of ai_priority,importance,subject,body_text,cloud_archive_path on public.mail_messages for each row execute function public.mail_atx_enqueue();
create function public.mail_atx_due() returns table(owner_id uuid,msg_id uuid,ticket uuid) language plpgsql security invoker set search_path='' as $$
declare job public.mail_atx_queue%rowtype; token uuid:=gen_random_uuid();
begin
 select q.* into job from public.mail_atx_queue q join public.mail_auto_translation_optin o on o.user_id=q.user_id and o.enabled join public.mail_bg_policy p on p.user_id=q.user_id and p.enabled and p.bg_ai_opt_in and p.ai_daily_cap>0
 where q.next_at<=now() and (p.last_ai_at is null or p.last_ai_at<=now()-interval '6 hours') order by q.next_at,q.message_id limit 1 for update of q skip locked;
 if not found then return;end if;update public.mail_atx_queue set lease=token,next_at=now()+interval '6 hours' where user_id=job.user_id and message_id=job.message_id;
 return query select job.user_id,job.message_id,token;
end $$;
revoke execute on function public.mail_atx_due() from public,anon,authenticated;
grant execute on function public.mail_atx_due() to service_role;
commit;
