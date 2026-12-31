-- Only messages received AND first archived after the current owner opt-in can enter automatic translation. Existing manual historical translation stays unchanged.
begin;
CREATE OR REPLACE FUNCTION public.mail_atx_context(p_owner uuid, p_message uuid)
 RETURNS TABLE(snapshot text, ep uuid, rev uuid, url_digest text, opted boolean, important boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select encode(sha256(convert_to(jsonb_build_array(m.subject,m.body_text,m.snippet,m.account_id,m.cloud_archive_path)::text,'UTF8')),'hex'),
 e.id,e.config_revision,encode(sha256(convert_to(e.api_url,'UTF8')),'hex'),
 coalesce(p.enabled and p.bg_ai_opt_in and o.enabled and m.first_saved_at>=o.enabled_at and m.received_at>=o.enabled_at and o.endpoint_id=e.id and o.endpoint_revision=e.config_revision and o.endpoint_url_sha256=encode(sha256(convert_to(e.api_url,'UTF8')),'hex'),false),
 (coalesce(m.ai_priority,m.importance,0)>=2 or coalesce(j.state='done' and j.priority='important' and j.source_sig=md5(jsonb_build_array(m.subject,left(m.body_text,16000),m.paper_id,m.account_id,m.received_at)::text),false))
 from public.mail_messages m join public.mail_accounts a on a.user_id=m.user_id and a.id=m.account_id and a.enabled
 join public.mail_preferences r on r.user_id=m.user_id and r.ai_shared_disabled is not true
 join public.mail_ai_endpoints e on e.user_id=m.user_id and 'endpoint:'||e.id::text=r.ai_task_routes->'mail_translation'->'routes'->>0
 and lower(trim(e.model))='magic-translate-gpt' and e.api_protocol='chat' and e.declared_free and e.allow_paid is false and e.key_ready and e.last_test_status='ok'
 left join public.mail_bg_policy p on p.user_id=m.user_id
 left join public.mail_auto_translation_optin o on o.user_id=m.user_id
 left join public.mail_triage_results j on j.user_id=m.user_id and j.message_id=m.id
 where m.user_id=p_owner and m.id=p_message
$function$;

CREATE OR REPLACE FUNCTION public.mail_atx_enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m uuid;begin
 if tg_table_name='mail_triage_results' then
  if new.state<>'done' or new.priority is distinct from 'important' or coalesce(new.language,'und') not in ('en','ja','mixed','other') then return new;end if;
  m:=new.message_id;
 else
  if coalesce(new.ai_priority,new.importance,0)<2 then return new;end if;
  m:=new.id;
 end if;
 if exists(select 1 from public.mail_auto_translation_optin o join public.mail_messages msg on msg.user_id=o.user_id and msg.id=m where o.user_id=new.user_id and o.enabled and msg.first_saved_at>=o.enabled_at and msg.received_at>=o.enabled_at) then
  insert into public.mail_atx_queue(user_id,message_id) values(new.user_id,m)
  on conflict(user_id,message_id) do update set next_at=now(),lease=null;
 end if;return new;
end $function$;
commit;
