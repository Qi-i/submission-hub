-- All four academic record tables participate in the Web/Android CAS contract.
-- Preserve a valid proposed client version (the offline retry protocol compares
-- it on readback); legacy writers that omit or regress it get a new version.
begin;

create or replace function public.bump_academic_updated_at()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.updated_at is null or
     (old.updated_at is not null and new.updated_at <= old.updated_at) then
    new.updated_at := greatest(pg_catalog.clock_timestamp(), old.updated_at + interval '1 millisecond');
  end if;
  return new;
end;
$$;

revoke all on function public.bump_academic_updated_at() from public, anon, authenticated;

drop trigger if exists academic_revision_papers on public.papers;
create trigger academic_revision_papers before update on public.papers
for each row execute function public.bump_academic_updated_at();
drop trigger if exists academic_revision_journals on public.journal_profiles;
create trigger academic_revision_journals before update on public.journal_profiles
for each row execute function public.bump_academic_updated_at();
drop trigger if exists academic_revision_topics on public.research_topics;
create trigger academic_revision_topics before update on public.research_topics
for each row execute function public.bump_academic_updated_at();
drop trigger if exists academic_revision_drafts on public.manuscript_drafts;
create trigger academic_revision_drafts before update on public.manuscript_drafts
for each row execute function public.bump_academic_updated_at();

-- A promotion is one transaction. The source draft is locked and checked
-- before creating a paper. A retry after a lost response returns the existing
-- linked paper, rather than creating a new record or rolling back a peer edit.
create or replace function public.promote_academic_draft(
  p_draft_id uuid, p_expected_updated_at timestamptz, p_submitted_date date
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_draft public.manuscript_drafts%rowtype;
  v_journal public.journal_profiles%rowtype;
  v_paper_id uuid;
begin
  if v_owner is null or p_draft_id is null or p_expected_updated_at is null or p_submitted_date is null then
    raise exception 'Invalid or unauthorized promotion';
  end if;
  select * into v_draft from public.manuscript_drafts
    where id = p_draft_id and user_id = v_owner for update;
  if not found then raise exception 'Draft not found'; end if;
  if v_draft.submitted_paper_id is not null then
    select id into v_paper_id from public.papers
      where id = v_draft.submitted_paper_id and user_id = v_owner;
    if not found then raise exception 'Linked paper not available'; end if;
    return v_paper_id;
  end if;
  if v_draft.updated_at is distinct from p_expected_updated_at then
    raise exception 'Draft version changed' using errcode = '40001';
  end if;
  if v_draft.primary_journal_id is not null then
    select * into v_journal from public.journal_profiles
      where id = v_draft.primary_journal_id and user_id = v_owner;
    if not found then raise exception 'Selected journal not available'; end if;
  end if;
  insert into public.papers (
    user_id, title, journal, system_status, last_status_date, next_action,
    reminder_level, apc_amount, apc_currency, revision_round, journal_url,
    journal_apc_note, status, lang, quartile_jcr, quartile_cas, quartile_new,
    quartile_cust, quartile_zh, authors, submitted_date, tracking_url, timeline,
    notes, files
  ) values (
    v_owner, v_draft.title, v_journal.name, 'Submitted', p_submitted_date,
    '等待编辑处理', 'watch', v_journal.apc_amount, coalesce(nullif(v_journal.apc_currency, ''), 'USD'),
    0, v_journal.website_url, v_journal.fee_notes, 'submitted', v_draft.language,
    coalesce(nullif(v_journal.jcr_quartile, ''), '未定'), coalesce(nullif(v_journal.cas_quartile, ''), '未定'),
    '无', '无', '{}'::text[], coalesce(v_draft.authors, '{}'::text[]),
    p_submitted_date, v_journal.submission_url, p_submitted_date::text || ' Submitted',
    coalesce(nullif(v_draft.notes, ''), '由投稿准备模块确认投出并转入投稿管理。'), '[]'::jsonb
  ) returning id into v_paper_id;
  update public.manuscript_drafts set stage = 'submitted', submitted_paper_id = v_paper_id
    where id = p_draft_id and user_id = v_owner and updated_at = p_expected_updated_at
      and submitted_paper_id is null;
  if not found then raise exception 'Draft version changed' using errcode = '40001'; end if;
  return v_paper_id;
end;
$$;

revoke all on function public.promote_academic_draft(uuid,timestamptz,date) from public, anon;
grant execute on function public.promote_academic_draft(uuid,timestamptz,date) to authenticated;

commit;
