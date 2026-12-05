import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

// Execute the actual production parser; only TypeScript type annotations
// are stripped. No mock implementation or cloud access.
const source = readFileSync(new URL('../src/lib/backup.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText
const { parseBackupBundle, createBackup } = await import(
  'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
)
const sample = {
  journals: [{ id: 'example-journal', name: 'Example Journal' }],
  topics: [{ id: 'example-topic', title: 'Example Topic' }],
  drafts: [{ id: 'example-draft', title: 'Example Draft' }],
}
const valid = createBackup([], 'offline', sample)
assert.deepEqual(parseBackupBundle(valid).preparation, sample)
assert.equal(parseBackupBundle('[]').version, 1)
assert.equal(parseBackupBundle(JSON.stringify({
  schema: 'submission-hub-backup', version: 2, papers: [],
})).preparation, null)
assert.deepEqual(parseBackupBundle(JSON.stringify({
  schema: 'submission-hub-backup', version: 2, papers: [],
  preparation: { journals: sample.journals },
})).preparation, { journals: sample.journals, topics: [], drafts: [] })
for (const invalid of [
  'not-a-snapshot', false, 123, [], { journals: 'corrupt' },
  { topics: null }, { drafts: [null] }, { journals: [[]] },
]) {
  const backup = JSON.stringify({
    schema: 'submission-hub-backup', version: 3, papers: [],
    preparation: invalid,
  })
  assert.throws(() => parseBackupBundle(backup), /备份/)
}
console.log('Backup structure: legacy compatibility and fail-closed checks passed.')

const identitySource=readFileSync(new URL('../src/lib/online-restore-identity.ts',import.meta.url),'utf8')
const identityJs=ts.transpileModule(identitySource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText
const {prepareOnlineRestore}=await import('data:text/javascript;base64,'+Buffer.from(identityJs).toString('base64'))
const owner='00000000-0000-4000-8000-000000000001'
const paper='00000000-0000-4000-8000-000000000002'
const fixture={papers:[{id:paper,user_id:owner,title:'Synthetic original'},{id:'legacy-child',prev_id:paper,title:'Child'}],
  preparation:{journals:[{id:'legacy-journal',name:'Synthetic'}],topics:[],drafts:[{id:'legacy-draft',primary_journal_id:'legacy-journal',submitted_paper_id:'legacy-child'}]},version:3}
const first=await prepareOnlineRestore(fixture,owner)
const again=await prepareOnlineRestore(JSON.parse(JSON.stringify(fixture)),owner)
assert.deepEqual(first,again)
assert.equal(first.bundle.papers[0].id,paper)
assert.equal(first.bundle.papers[1].prev_id,paper)
assert.equal(first.bundle.preparation.drafts[0].submitted_paper_id,first.bundle.papers[1].id)
assert.equal(first.bundle.preparation.drafts[0].primary_journal_id,first.bundle.preparation.journals[0].id)
const reordered=structuredClone(fixture);reordered.papers[0]={title:'Synthetic original',user_id:owner,id:paper}
assert.equal((await prepareOnlineRestore(reordered,owner)).digest,first.digest)
await assert.rejects(prepareOnlineRestore({...fixture,papers:[fixture.papers[0],fixture.papers[0]]},owner),/重复记录编号/)
await assert.rejects(prepareOnlineRestore({...fixture,papers:[{id:paper,user_id:'00000000-0000-4000-8000-000000000099'}]},owner),/其他账号/)
await assert.rejects(prepareOnlineRestore({...fixture,papers:[null]},owner),/无效记录/)
console.log('Online restore identities: stable IDs, canonical digest, references and foreign-account rejection passed.')
