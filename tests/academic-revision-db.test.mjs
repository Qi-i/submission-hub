import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const migration = readFileSync(new URL('../supabase/045_academic_revision_and_atomic_promotion.sql', import.meta.url), 'utf8')
const owner = '00000000-0000-4000-8000-000000000001'
const other = '00000000-0000-4000-8000-000000000002'
const draftId = '00000000-0000-4000-8000-000000000003'
const journalId = '00000000-0000-4000-8000-000000000004'
const topicId = '00000000-0000-4000-8000-000000000005'
const paperId = '00000000-0000-4000-8000-000000000006'
const old = '2025-01-01T00:00:00Z'

test('actual PostgreSQL: monotonic versions, atomic promotion, retry, rollback and owner isolation', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated, anon;
      create table public.papers (
        id uuid primary key default gen_random_uuid(), user_id uuid not null,
        title text not null, journal text, system_status text, last_status_date date,
        next_action text, reminder_level text, apc_amount numeric, apc_currency text,
        revision_round integer, journal_url text, journal_apc_note text, status text not null,
        lang text not null, quartile_jcr text, quartile_cas text, quartile_new text,
        quartile_cust text, quartile_zh text[], authors text[], submitted_date date,
        tracking_url text, timeline text, notes text, files jsonb, updated_at timestamptz default now()
      );
      create table public.journal_profiles (
        id uuid primary key, user_id uuid not null, name text, apc_amount numeric,
        apc_currency text, website_url text, fee_notes text, jcr_quartile text,
        cas_quartile text, submission_url text, updated_at timestamptz not null default now()
      );
      create table public.research_topics (
        id uuid primary key, user_id uuid not null, title text, updated_at timestamptz not null default now()
      );
      create table public.manuscript_drafts (
        id uuid primary key, user_id uuid not null, title text, language text, stage text,
        primary_journal_id uuid references public.journal_profiles(id) on delete set null,
        submitted_paper_id uuid references public.papers(id) on delete set null,
        authors text[], notes text, updated_at timestamptz not null default now()
      );
      grant select, insert, update, delete on all tables in schema public to authenticated;
    `)
    for (const table of ['papers','journal_profiles','research_topics','manuscript_drafts']) {
      await db.exec(`alter table public.${table} enable row level security;
        create policy owned on public.${table} to authenticated
        using (user_id=auth.uid()) with check (user_id=auth.uid());`)
    }
    await db.exec(migration)
    await db.exec('set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner])
    await db.query('insert into public.papers(id,user_id,title,status,lang,updated_at) values($1,$2,$3,$4,$5,null)',
      [paperId,owner,'Legacy paper','preparing','en'])
    await db.query('insert into public.journal_profiles(id,user_id,name,apc_amount,apc_currency,jcr_quartile,updated_at) values($1,$2,$3,1500,$4,$5,$6)',
      [journalId,owner,'Synthetic journal','USD','Q1',old])
    await db.query('insert into public.research_topics(id,user_id,title,updated_at) values($1,$2,$3,$4)',[topicId,owner,'Topic',old])
    await db.query('insert into public.manuscript_drafts(id,user_id,title,language,stage,primary_journal_id,authors,updated_at) values($1,$2,$3,$4,$5,$6,$7,$8)',
      [draftId,owner,'Synthetic manuscript','en','ready',journalId,['A','B'],old])

    const ids = {papers:paperId,journal_profiles:journalId,research_topics:topicId,manuscript_drafts:draftId}
    for (const [table,id] of Object.entries(ids)) {
      const before = (await db.query(`select updated_at::text as v from public.${table} where id=$1`,[id])).rows[0].v
      const legacy = (await db.query(`update public.${table} set updated_at=updated_at where id=$1 returning updated_at::text as v`,[id])).rows[0].v
      assert.ok(legacy && (before===null || Date.parse(legacy)>Date.parse(before)), table+' advances legacy write')
      const proposed = new Date(Date.parse(legacy)+2).toISOString()
      const modern = (await db.query(`update public.${table} set updated_at=$2 where id=$1 returning updated_at::text as v`,[id,proposed])).rows[0].v
      assert.equal(Date.parse(modern),Date.parse(proposed),table+' preserves valid modern replay timestamp')
      const stale = await db.query(`update public.${table} set updated_at=$2 where id=$1 and updated_at=$3 returning id`,[id,proposed,legacy])
      assert.equal(stale.rows.length,0)
    }
    const version = (await db.query('select updated_at::text as v from public.manuscript_drafts where id=$1',[draftId])).rows[0].v
    const promote = (expected) => db.query('select public.promote_academic_draft($1,$2,$3) as id',[draftId,expected,'2026-11-30'])
    const paperCount = async () => Number((await db.query('select count(*) as n from public.papers')).rows[0].n)
    await assert.rejects(promote(old), /Draft version changed/)
    assert.equal(await paperCount(),1)

    // Inject a real second-step database constraint failure: the inserted paper
    // must be rolled back with the draft link, not left as an orphan.
    await db.exec('reset role; alter table public.manuscript_drafts add constraint test_fail_link check (submitted_paper_id is null); set role authenticated;')
    await assert.rejects(promote(version), /test_fail_link/)
    assert.equal(await paperCount(),1)
    await db.exec('reset role; alter table public.manuscript_drafts drop constraint test_fail_link; set role authenticated;')
    const promoted = (await promote(version)).rows[0].id
    assert.equal(await paperCount(),2)
    const linked = (await db.query('select stage,submitted_paper_id from public.manuscript_drafts where id=$1',[draftId])).rows[0]
    assert.deepEqual(linked,{stage:'submitted',submitted_paper_id:promoted})
    const paper = (await db.query('select title,journal,status,authors,apc_currency from public.papers where id=$1',[promoted])).rows[0]
    assert.deepEqual(paper,{title:'Synthetic manuscript',journal:'Synthetic journal',status:'submitted',authors:['A','B'],apc_currency:'USD'})
    assert.equal((await promote(version)).rows[0].id,promoted)
    assert.equal(await paperCount(),2)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other])
    await assert.rejects(promote(version), /Draft not found/)
    assert.equal(await paperCount(),0)
    await db.exec('reset role; set role anon')
    await assert.rejects(promote(version), /permission denied/)
  } finally { await db.close() }
})

test('academic reference integrity: backfill, account isolation, unlink and account cascade', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated;
      create table public.papers(id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    `)
    await db.exec(readFileSync(new URL('../supabase/008_preparation_workspace.sql', import.meta.url), 'utf8'))
    await db.exec('grant select,insert,update,delete on all tables in schema public to authenticated')
    await db.query('insert into auth.users values ($1),($2)', [owner,other])
    await db.query('insert into public.journal_profiles(id,user_id,name) values($1,$2,$3)', [journalId,owner,'Synthetic journal'])
    await db.query('insert into public.research_topics(id,user_id,title) values($1,$2,$3)', [topicId,owner,'Synthetic topic'])
    await db.query('insert into public.papers values($1,$2)', [paperId,owner])
    await db.query('insert into public.manuscript_drafts(id,user_id,title,target_journal_ids,topic_id,submitted_paper_id) values($1,$2,$3,$4,$5,$6)', [draftId,owner,'Synthetic draft',[journalId,journalId],topicId,paperId])
    await db.exec(readFileSync(new URL('../supabase/046_academic_reference_integrity.sql', import.meta.url), 'utf8'))
    assert.equal(Number((await db.query('select count(*) n from academic_integrity.draft_target_journals')).rows[0].n),1)
    await db.exec('set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner])
    await assert.rejects(db.query('delete from public.journal_profiles where id=$1',[journalId]), /target_journal_fk/)
    await assert.rejects(db.query('delete from academic_integrity.draft_target_journals'), /permission denied/)
    await db.query("update public.manuscript_drafts set target_journal_ids='{}',primary_journal_id=$2 where id=$1",[draftId,journalId])
    await assert.rejects(db.query('delete from public.journal_profiles where id=$1',[journalId]), /academic_draft_primary_journal_fk/)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other])
    const foreignDraft = '00000000-0000-4000-8000-000000000007'
    for (const [col,val] of [['target_journal_ids',[journalId]],['primary_journal_id',journalId],['topic_id',topicId],['submitted_paper_id',paperId]]) {
      await assert.rejects(db.query(`insert into public.manuscript_drafts(id,user_id,title,${col}) values($1,$2,$3,$4)`,[foreignDraft,other,'Foreign link',val]), /foreign key constraint/)
    }
    await db.exec('reset role')
    await db.query('delete from public.research_topics where id=$1',[topicId])
    await db.query('delete from public.papers where id=$1',[paperId])
    assert.deepEqual((await db.query('select topic_id,submitted_paper_id from public.manuscript_drafts where id=$1',[draftId])).rows[0],{topic_id:null,submitted_paper_id:null})
    await db.query('update public.manuscript_drafts set target_journal_ids=$2 where id=$1',[draftId,[journalId]])
    await db.query('delete from auth.users where id=$1',[owner])
    assert.equal(Number((await db.query('select count(*) n from academic_integrity.draft_target_journals')).rows[0].n),0)
  } finally { await db.close() }
})

test('atomic backup snapshot, restore rollback, exact-file retry and account isolation', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated;
      create table public.papers(id uuid primary key,user_id uuid not null references auth.users(id) on delete cascade,
        title text not null,prev_id uuid references public.papers(id) on delete set null);
      alter table public.papers enable row level security;
      create policy owned on public.papers to authenticated using (user_id=auth.uid()) with check(user_id=auth.uid());
    `)
    for(const file of ['008_preparation_workspace.sql','046_academic_reference_integrity.sql','047_atomic_academic_backup.sql']){
      await db.exec(readFileSync(new URL('../supabase/'+file,import.meta.url),'utf8'))
    }
    await db.exec('grant select,insert,update,delete on public.papers,public.journal_profiles,public.research_topics,public.manuscript_drafts to authenticated')
    await db.query('insert into auth.users values($1),($2)',[owner,other])
    await db.exec('set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner])
    const papers=[{id:paperId,user_id:owner,title:'Synthetic paper'}]
    const journals=[{id:journalId,user_id:owner,name:'Synthetic journal'}]
    const badDraft=[{id:draftId,user_id:owner,title:'Synthetic draft',target_journal_ids:[topicId]}]
    const goodDraft=[{...badDraft[0],target_journal_ids:[journalId]}]
    const restore=(digest,ps,js,ds)=>db.query('select public.restore_academic_snapshot($1,$2,$3::jsonb,$4::jsonb,\'[]\'::jsonb,$5::jsonb) as result',
      [owner,digest,JSON.stringify(ps),JSON.stringify(js),JSON.stringify(ds)])
    const snapshot=async()=>(await db.query('select public.export_academic_snapshot($1) as data',[owner])).rows[0].data
    await assert.rejects(restore('a'.repeat(64),papers,journals,badDraft),/foreign key constraint/)
    assert.deepEqual(await snapshot(),{papers:[],preparation:{journals:[],topics:[],drafts:[]}})
    const first=(await restore('a'.repeat(64),papers,journals,goodDraft)).rows[0].result
    assert.deepEqual(first,{papers:1,journals:1,topics:0,drafts:1,alreadyRestored:false})
    const retry=(await restore('a'.repeat(64),[{...papers[0],id:topicId}],[],[])).rows[0].result
    assert.equal(retry.alreadyRestored,true)
    assert.equal((await snapshot()).papers.length,1)
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other])
    await assert.rejects(snapshot(),/Academic account changed/)
    await assert.rejects(restore('b'.repeat(64),papers,[],[]),/Academic account changed/)
  } finally {await db.close()}
})
