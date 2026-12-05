-- Preserve the existing array API but enforce each reference with real FKs.
-- Invalid historical references abort the entire migration; never erase them silently.
begin;
lock table public.papers, public.journal_profiles, public.research_topics,
  public.manuscript_drafts in share row exclusive mode;

alter table public.papers add constraint academic_papers_owner_id_key unique (user_id,id);
alter table public.journal_profiles add constraint academic_journals_owner_id_key unique (user_id,id);
alter table public.research_topics add constraint academic_topics_owner_id_key unique (user_id,id);
alter table public.manuscript_drafts add constraint academic_drafts_owner_id_key unique (user_id,id);

-- Match existing client behavior: prohibit deleting a referenced journal.
-- Deferred NO ACTION permits a complete account cascade in one transaction.
alter table public.manuscript_drafts
  drop constraint manuscript_drafts_primary_journal_id_fkey,
  add constraint academic_draft_primary_journal_fk foreign key (user_id,primary_journal_id)
    references public.journal_profiles(user_id,id) deferrable initially deferred;
-- Retain existing topic/paper ON DELETE SET NULL actions and enforce ownership.
alter table public.manuscript_drafts
  add constraint academic_draft_topic_owner_fk foreign key (user_id,topic_id)
    references public.research_topics(user_id,id) deferrable initially deferred,
  add constraint academic_draft_paper_owner_fk foreign key (user_id,submitted_paper_id)
    references public.papers(user_id,id) deferrable initially deferred;

create schema academic_integrity;
revoke all on schema academic_integrity from public, anon, authenticated;
create table academic_integrity.draft_target_journals (
  user_id uuid not null,
  draft_id uuid not null,
  journal_id uuid not null,
  primary key (user_id,draft_id,journal_id),
  constraint target_draft_fk foreign key (user_id,draft_id)
    references public.manuscript_drafts(user_id,id) on delete cascade,
  constraint target_journal_fk foreign key (user_id,journal_id)
    references public.journal_profiles(user_id,id) deferrable initially deferred
);
create index draft_target_journal_reverse_idx on academic_integrity.draft_target_journals(user_id,journal_id);
alter table academic_integrity.draft_target_journals enable row level security;
revoke all on academic_integrity.draft_target_journals from public, anon, authenticated;
alter table public.manuscript_drafts add constraint academic_target_ids_no_null
  check (array_position(target_journal_ids,null::uuid) is null);

-- The private relation deduplicates references without changing the public array.
insert into academic_integrity.draft_target_journals(user_id,draft_id,journal_id)
select distinct d.user_id,d.id,j.journal_id
from public.manuscript_drafts d cross join lateral unnest(d.target_journal_ids) j(journal_id);

-- Internal trigger, not an exposed RPC; the source row is protected by RLS.
-- Callers cannot directly write the private relation or bypass its foreign keys.
create function academic_integrity.sync_draft_targets()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id or new.id is distinct from old.id then
      raise exception 'Academic draft identity cannot change' using errcode = '23514';
    end if;
    if new.target_journal_ids is not distinct from old.target_journal_ids then
      return new;
    end if;
    delete from academic_integrity.draft_target_journals
      where user_id = old.user_id and draft_id = old.id;
  end if;
  insert into academic_integrity.draft_target_journals(user_id,draft_id,journal_id)
    select distinct new.user_id,new.id,j.journal_id
    from pg_catalog.unnest(new.target_journal_ids) j(journal_id);
  return new;
end;
$$;
revoke all on function academic_integrity.sync_draft_targets() from public, anon, authenticated;
create trigger academic_sync_draft_targets
  after insert or update of target_journal_ids,user_id,id on public.manuscript_drafts
  for each row execute function academic_integrity.sync_draft_targets();
set constraints all immediate;
commit;
