import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const compile = (path) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText
const asUrl = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
const casSource = compile('../src/lib/preparation-cas.ts').replace(
  /(['"])\.\/paper-field-merge\1/, JSON.stringify(asUrl(compile('../src/lib/paper-field-merge.ts'))))
const { updatePreparationRecord, deletePreparationRecord, assertJournalUnreferenced } = await import(asUrl(casSource))
const old = '2026-11-30T00:00:00.000Z'

function fixture(rows = [{ id: 'a', user_id: 'owner', updated_at: old, title: 'original' }]) {
  const calls = []
  return { rows, calls, from(table) {
    const filters = []
    let operation, payload
    const builder = {
      update(fields) { operation = 'update'; payload = fields; return this },
      delete() { operation = 'delete'; return this },
      eq(key, value) { filters.push([key, value]); return this },
      contains(key, values) { filters.push([key, values]); return this },
      select() { if (!operation) operation = 'read'; return this },
      limit() { return this },
      then(resolve, reject) {
        calls.push({table, operation, payload, filters})
        const matches = rows.filter(row => filters.every(([key,value]) => Array.isArray(value)
          ? value.every(item => row[key]?.includes(item)) : row[key] === value))
        if (operation === 'update') matches.forEach(row => Object.assign(row, payload))
        if (operation === 'delete') matches.forEach(row => rows.splice(rows.indexOf(row), 1))
        return Promise.resolve({ data: matches, error: null }).then(resolve, reject)
      },
    }
    return builder
  }}
}

test('existing preparation edit is owner/version-scoped and never inserts deleted records', async () => {
  const f = fixture()
  const first = await updatePreparationRecord(f, 'research_topics', 'owner', 'a', old,
    { title: 'first', id: 'wrong', user_id: 'wrong', updated_at: old, created_at: 'wrong' })
  assert.equal(first.title, 'first')
  assert.equal(first.user_id, 'owner')
  assert.equal(first.id, 'a')
  assert.ok(Date.parse(first.updated_at) > Date.parse(old))
  assert.deepEqual(f.calls[0].filters, [['id','a'],['user_id','owner'],['updated_at',old]])
  await assert.rejects(updatePreparationRecord(f, 'research_topics', 'owner', 'a', old, {title:'stale'}), /其他设备/)
  assert.equal(f.rows[0].title, 'first')
  await assert.rejects(updatePreparationRecord(f, 'research_topics', 'other', 'a', first.updated_at, {title:'foreign'}), /其他设备/)
  await assert.rejects(deletePreparationRecord(f, 'research_topics', 'owner', 'a', old), /其他设备/)
  await deletePreparationRecord(f, 'research_topics', 'owner', 'a', first.updated_at)
  await assert.rejects(updatePreparationRecord(f, 'research_topics', 'owner', 'a', first.updated_at, {title:'resurrect'}), /其他设备/)
  assert.equal(f.rows.length, 0)
  const calls = f.calls.length
  await assert.rejects(deletePreparationRecord(f, 'research_topics', 'owner', 'a', undefined), /原始记录版本/)
  assert.equal(f.calls.length, calls)
})

test('journal deletion refuses both kinds of manuscript links before mutation', async () => {
  for (const row of [
    {id:'d', user_id:'owner', primary_journal_id:'j', target_journal_ids:[]},
    {id:'d', user_id:'owner', primary_journal_id:null, target_journal_ids:['j']},
  ]) {
    const f = fixture([row])
    await assert.rejects(assertJournalUnreferenced(f, 'owner', 'j'), /仍关联草稿/)
    assert.ok(f.calls.every(call => call.operation === 'read'))
  }
  await assertJournalUnreferenced(fixture([]), 'owner', 'j')
})
