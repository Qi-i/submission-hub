-- Read-only record-level delta; a complete, owner-scoped MVCC inventory
-- is the authority for removals. No timestamp cursor or client-supplied SQL.
begin;

create or replace function public.academic_record_delta(p_owner uuid,p_entity text,p_known jsonb)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_owner is null or p_owner is distinct from auth.uid() then
    raise exception 'Academic account changed' using errcode='42501';
  end if;
  if p_entity is null or p_entity not in ('papers','journal_profiles','research_topics','manuscript_drafts') then
    raise exception 'Unsupported academic entity' using errcode='22023';
  end if;
  if p_known is null or jsonb_typeof(p_known) <> 'object' or octet_length(p_known::text)>6000000 then
    raise exception 'Invalid academic inventory' using errcode='22023';
  end if;
  if (select count(*) from jsonb_each(p_known))>50000 or exists (
    select 1 from jsonb_each(p_known) as k(id,digest)
    where k.id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or jsonb_typeof(k.digest)<>'string' or (k.digest #>> '{}') !~ '^[0-9a-f]{64}$'
  ) then raise exception 'Invalid academic inventory' using errcode='22023'; end if;
  -- The only interpolated identifier passed the fixed allowlist above.
  execute format($query$
    with source_rows as materialized (
      select t.id::text as id,to_jsonb(t) as payload
      from public.%I t where t.user_id=$1 order by t.id limit 50001
    ), fingerprinted as materialized (
      select id,payload,encode(sha256(convert_to(payload::text,'UTF8')),'hex') as digest
      from source_rows
    )
    select jsonb_build_object(
      'protocol',1,'complete',count(*)<=50000,'owner',$1,'entity',$3,
      'count',count(*),
      'upserts',coalesce(jsonb_agg(jsonb_build_object('row',payload,'digest',digest) order by id)
        filter (where ($2->>id) is distinct from digest),'[]'::jsonb),
      'removed',coalesce((select jsonb_agg(k.id order by k.id)
        from jsonb_object_keys($2) as k(id)
        where not exists(select 1 from source_rows s where s.id=k.id)),'[]'::jsonb)
    ) from fingerprinted
  $query$,p_entity) into v_result using p_owner,p_known,p_entity;
  if not coalesce((v_result->>'complete')::boolean,false) then
    raise exception 'Academic inventory exceeds safe read limit' using errcode='54000';
  end if;
  return v_result;
end;
$$;
revoke all on function public.academic_record_delta(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.academic_record_delta(uuid,text,jsonb) to authenticated;
commit;
