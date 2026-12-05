import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {PGlite} from '@electric-sql/pglite'
import {applyAcademicDelta,knownAcademicRecords} from '../src/lib/academic-delta.mjs'
const owner='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002'
const a='00000000-0000-4000-8000-000000000003',b='00000000-0000-4000-8000-000000000004',c='00000000-0000-4000-8000-000000000005'
test('PostgreSQL record delta: complete inventory, content changes, RLS and explicit removal',async()=>{
  const db=new PGlite()
  try{
    await db.exec(`
      create role anon;create role authenticated;create schema auth;
      create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated,anon;
    `)
    for(const entity of ['papers','journal_profiles','research_topics','manuscript_drafts']){
      await db.exec(`create table public.${entity}(id uuid primary key,user_id uuid not null,title text,updated_at timestamptz);
        alter table public.${entity} enable row level security;
        grant select,insert,update,delete on public.${entity} to authenticated;
        create policy own on public.${entity} to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());`)
      await db.query(`insert into public.${entity} values($1,$2,'old',null),($3,$4,'foreign',null)`,[a,owner,b,other])
    }
    await db.exec(readFileSync(new URL('../supabase/048_academic_record_delta.sql',import.meta.url),'utf8'))
    await db.exec('set role authenticated')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner])
    const delta=async(entity,known={},who=owner)=>(await db.query('select public.academic_record_delta($1,$2,$3::jsonb) as result',[who,entity,JSON.stringify(known)])).rows[0].result
    for(const entity of ['papers','journal_profiles','research_topics','manuscript_drafts']){
      const first=applyAcademicDelta(new Map(),await delta(entity),owner,entity)
      assert.equal(first.size,1);assert.equal(first.has(b),false)
      const known=knownAcademicRecords(first)
      const unchanged=await delta(entity,known)
      assert.deepEqual(unchanged.upserts,[]);assert.deepEqual(unchanged.removed,[])
      await db.query(`update public.${entity} set title='edited' where id=$1`,[a])
      const edited=await delta(entity,known)
      assert.equal(edited.upserts.length,1);assert.notEqual(edited.upserts[0].digest,known[a])
      assert.equal(edited.upserts[0].row.updated_at,null)
      await db.query(`delete from public.${entity} where id=$1`,[a])
      await db.query(`insert into public.${entity} values($1,$2,'new',null)`,[c,owner])
      const replacement=applyAcademicDelta(first,await delta(entity,known),owner,entity)
      assert.equal(replacement.size,1);assert.equal(replacement.has(a),false);assert.equal(replacement.has(c),true)
    }
    await assert.rejects(delta('papers',{},other),/Academic account changed/)
    await assert.rejects(delta('auth.users'),/Unsupported academic entity/)
    await assert.rejects(delta('papers',{[a]:'invalid'}),/Invalid academic inventory/)
    await db.exec('reset role;set role anon')
    await assert.rejects(delta('papers'),/permission denied/)
  }finally{await db.close()}
})
