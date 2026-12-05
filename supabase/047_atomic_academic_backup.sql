-- Online backup snapshots and restores must not use partial REST pages or
-- commit independently per table. Apply after 046; no production data changed here.
begin;

create table public.academic_restore_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  backup_digest text not null check (backup_digest ~ '^[0-9a-f]{64}$'),
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key(user_id,backup_digest)
);
alter table public.academic_restore_receipts enable row level security;
revoke all on public.academic_restore_receipts from public,anon,authenticated;
grant select,insert on public.academic_restore_receipts to authenticated;
create policy academic_receipt_read on public.academic_restore_receipts for select to authenticated
  using ((select auth.uid())=user_id);
create policy academic_receipt_insert on public.academic_restore_receipts for insert to authenticated
  with check ((select auth.uid())=user_id);

-- One SELECT sees one MVCC snapshot. This export is metadata only (the v3
-- backup format does not contain attachment bytes or mail bodies).
create function public.export_academic_snapshot(p_owner uuid)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_owner is null or p_owner is distinct from auth.uid() then
    raise exception 'Academic account changed' using errcode='42501';
  end if;
  return (select jsonb_build_object(
    'papers',coalesce((select jsonb_agg(to_jsonb(p) order by p.id) from public.papers p where p.user_id=p_owner),'[]'::jsonb),
    'preparation',jsonb_build_object(
      'journals',coalesce((select jsonb_agg(to_jsonb(j) order by j.id) from public.journal_profiles j where j.user_id=p_owner),'[]'::jsonb),
      'topics',coalesce((select jsonb_agg(to_jsonb(t) order by t.id) from public.research_topics t where t.user_id=p_owner),'[]'::jsonb),
      'drafts',coalesce((select jsonb_agg(to_jsonb(d) order by d.id) from public.manuscript_drafts d where d.user_id=p_owner),'[]'::jsonb)
    )));
end;
$$;

-- A backup may contain a version-chain child before its parent.
alter table public.papers alter constraint papers_prev_id_fkey deferrable initially immediate;
-- A paper's previous submission must belong to the same account.
alter table public.papers add constraint academic_previous_paper_owner_fk
  foreign key(user_id,prev_id) references public.papers(user_id,id)
  deferrable initially deferred;

create function public.restore_academic_snapshot(
  p_owner uuid,p_digest text,p_papers jsonb,p_journals jsonb,p_topics jsonb,p_drafts jsonb
) returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  prior jsonb;
  result jsonb;
  table_name text;
  rows_to_insert jsonb;
  item jsonb;
  cols text;
  count_rows integer := 0;
begin
  if p_owner is null or p_owner is distinct from auth.uid() then
    raise exception 'Academic account changed' using errcode='42501';
  end if;
  if p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid backup digest' using errcode='22023';
  end if;
  -- Serialize restores per owner, including retries from other devices.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_owner::text, 467));
  select r.result into prior from public.academic_restore_receipts r
    where r.user_id=p_owner and r.backup_digest=p_digest;
  if found then return prior || jsonb_build_object('alreadyRestored',true); end if;

  if jsonb_typeof(p_papers) is distinct from 'array' or
     jsonb_typeof(p_journals) is distinct from 'array' or
     jsonb_typeof(p_topics) is distinct from 'array' or
     jsonb_typeof(p_drafts) is distinct from 'array' then
    raise exception 'Invalid backup collections' using errcode='22023';
  end if;
  count_rows := jsonb_array_length(p_papers)+jsonb_array_length(p_journals)+
    jsonb_array_length(p_topics)+jsonb_array_length(p_drafts);
  if count_rows>10000 then
    raise exception 'Backup exceeds atomic restore limit; no data was written' using errcode='22023';
  end if;

  set constraints public.papers_prev_id_fkey deferred;
  -- Only these four fixed tables are reachable. Column names are quoted,
  -- payload values are parameters and all writes run with caller RLS.
  -- Insert only supplied columns so database defaults remain intact.
  for table_name,rows_to_insert in
    select * from (values ('papers',p_papers),('journal_profiles',p_journals),
      ('research_topics',p_topics),('manuscript_drafts',p_drafts)) v(name,rows)
  loop
    for item in select value from pg_catalog.jsonb_array_elements(rows_to_insert)
    loop
      if jsonb_typeof(item) is distinct from 'object' or
         (item->>'user_id')::uuid is distinct from p_owner or
         item->>'id' is null then
        raise exception 'Invalid restore row identity' using errcode='42501';
      end if;
      select string_agg(pg_catalog.quote_ident(k),',' order by k) into cols
        from pg_catalog.jsonb_object_keys(item) k;
      execute pg_catalog.format(
        'insert into public.%I (%s) select %s from pg_catalog.jsonb_populate_record(null::public.%I,$1)',
        table_name,cols,cols,table_name) using item;
    end loop;
  end loop;
  -- Validate the entire relationship graph before the success receipt.
  set constraints all immediate;
  result := jsonb_build_object('papers',jsonb_array_length(p_papers),
    'journals',jsonb_array_length(p_journals),'topics',jsonb_array_length(p_topics),
    'drafts',jsonb_array_length(p_drafts),'alreadyRestored',false);
  insert into public.academic_restore_receipts(user_id,backup_digest,result)
    values(p_owner,p_digest,result);
  return result;
end;
$$;

revoke all on function public.export_academic_snapshot(uuid) from public,anon;
revoke all on function public.restore_academic_snapshot(uuid,text,jsonb,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.export_academic_snapshot(uuid) to authenticated;
grant execute on function public.restore_academic_snapshot(uuid,text,jsonb,jsonb,jsonb,jsonb) to authenticated;
commit;
