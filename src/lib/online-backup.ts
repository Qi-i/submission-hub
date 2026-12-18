import { supabase } from './supabase'
import type { Paper } from './types'
import { STATUSES } from './types'
import type { PreparationSnapshot } from './preparation'
import { createBackup, parseBackupBundle } from './backup'
import { mergePreparationSnapshots } from './preparation-backup'
import { readAcademicRows } from './academic-account-data'

const validStatuses = new Set<string>(STATUSES.map(status => status.key))
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null

async function loadPreparation(userId: string): Promise<PreparationSnapshot> {
  const [journals, topics, drafts] = await Promise.all([
    readAcademicRows<PreparationSnapshot['journals'][number]>('journal_profiles', userId),
    readAcademicRows<PreparationSnapshot['topics'][number]>('research_topics', userId),
    readAcademicRows<PreparationSnapshot['drafts'][number]>('manuscript_drafts', userId),
  ])
  return { journals, topics, drafts }
}

export async function createOnlineBackup(userId: string) {
  const [papers, preparation] = await Promise.all([readAcademicRows<Paper>('papers', userId), loadPreparation(userId)])
  return createBackup(papers, 'online', preparation, '2.1.0')
}

async function deriveRestoreId(userId: string, sourceId: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(['submission-hub-restore-v1',userId,sourceId])))).slice(0,16)
  bytes[6] = (bytes[6] & 15) | 0x80
  bytes[8] = (bytes[8] & 63) | 0x80
  const hex = [...bytes].map(value => value.toString(16).padStart(2,'0')).join('')
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`
}

function validateSourceRows(source: unknown[]) {
  const ids = new Set<string>()
  for (const row of source) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('备份包含无效记录，未开始写入。')
    const id = text((row as {id?: unknown}).id)
    if (id && ids.has(id)) throw new Error('备份包含重复记录编号，未开始写入。')
    if (id) ids.add(id)
  }
}

async function normalizePaperRows(source: unknown[], userId: string, existingIds: Set<string>) {
  validateSourceRows(source)
  const rows = source.filter((row: any) => row && typeof row === 'object' && !existingIds.has(String(row.id || '')))
  const idMap = new Map<string, string>()
  const generatedIds = await Promise.all(rows.map(async (row: any, index) => {
    const sourceId = text(row.id)
    const targetId = await deriveRestoreId(userId, 'papers:'+(sourceId || `legacy:${index}:${JSON.stringify(row)}`))
    if (sourceId) idMap.set(sourceId, targetId)
    return targetId
  }))
  const now = new Date().toISOString()

  const normalized = rows.map((source: any, index) => {
    const sourcePrevId = text(source.prevId ?? source.prev_id)
    const status = text(source.status) || 'preparing'
    const apcRaw = source.apc_amount ?? source.apcAmount
    const apcNumber = apcRaw === null || apcRaw === undefined || apcRaw === '' ? null : Number(apcRaw)
    const revisionNumber = Number(source.revision_round ?? source.revisionRound)
    return {
      id: generatedIds[index], user_id: userId, title: text(source.title) || '未命名',
      title_zh: text(source.title_zh ?? source.titleZh), journal: text(source.journal),
      manuscript_no: text(source.manuscript_no ?? source.manuscriptNo), submission_system: text(source.submission_system ?? source.submissionSystem),
      system_status: text(source.system_status ?? source.systemStatus), last_status_date: text(source.last_status_date ?? source.lastStatusDate),
      next_action: text(source.next_action ?? source.nextAction), reminder_level: text(source.reminder_level ?? source.reminderLevel) || 'none',
      apc_amount: apcNumber !== null && Number.isFinite(apcNumber) && apcNumber >= 0 ? apcNumber : null,
      apc_currency: text(source.apc_currency ?? source.apcCurrency) || 'USD',
      revision_round: Number.isFinite(revisionNumber) ? Math.max(0, Math.trunc(revisionNumber)) : 0,
      followup_log: text(source.followup_log ?? source.followupLog), doi: text(source.doi),
      publication_info: text(source.publication_info ?? source.publicationInfo), citation: text(source.citation),
      journal_url: text(source.journal_url ?? source.journalUrl), journal_apc_note: text(source.journal_apc_note ?? source.journalApcNote),
      status: validStatuses.has(status) ? status : 'preparing', lang: text(source.lang) || 'zh',
      quartile_jcr: text(source.quartile_jcr ?? source.quartileJcr), quartile_cas: text(source.quartile_cas ?? source.quartileCas),
      quartile_new: text(source.quartile_new ?? source.quartileNew), quartile_cust: text(source.quartile_cust ?? source.quartileCust),
      quartile_zh: Array.isArray(source.quartile_zh ?? source.quartileZh) ? (source.quartile_zh ?? source.quartileZh).filter((item: unknown) => typeof item === 'string') : [],
      authors: Array.isArray(source.authors) ? source.authors.filter((item: unknown) => typeof item === 'string') : [],
      corresponding_author: text(source.corresponding_author ?? source.correspondingAuthor),
      submitted_date: text(source.submittedDate ?? source.submitted_date), resolve_date: text(source.resolveDate ?? source.resolve_date),
      deadline: text(source.deadline), tracking_url: text(source.trackingUrl ?? source.tracking_url),
      published_url: text(source.publishedUrl ?? source.published_url), timeline: text(source.timeline), notes: text(source.notes),
      prev_id: sourcePrevId ? idMap.get(sourcePrevId) || (existingIds.has(sourcePrevId) ? sourcePrevId : null) : null,
      files: Array.isArray(source.files) ? source.files.map((item: any) => ({ n: text(item?.n ?? item?.name) || '', p: text(item?.p ?? item?.url) || '', t: text(item?.t ?? item?.type) || '其它' })).filter((item: any) => item.n || item.p) : null,
      created_at: now, updated_at: now,
    }
  })

  const pending = new Map(normalized.filter(row => !existingIds.has(row.id)).map(row => [row.id,row]))
  const known = new Set(existingIds)
  const ordered: typeof normalized = []
  while(pending.size){
    const size=pending.size
    for(const [id,row] of pending)if(!row.prev_id||known.has(row.prev_id)||!pending.has(row.prev_id)){
      ordered.push(row);known.add(id);pending.delete(id)
    }
    if(size===pending.size)throw new Error('备份稿件的前置版本形成循环，未开始写入。')
  }
  return { rows: ordered, idMap }
}

async function mapPreparationRows<T extends {id:string}>(type: string, entries: T[], existing: T[], userId: string) {
  validateSourceRows(entries)
  const known = new Set(existing.map(row=>row.id))
  const ids = await Promise.all(entries.map(async (row,index) => {
    const original = text(row.id)
    return original && known.has(original) ? original : deriveRestoreId(userId,type+':'+(original||`legacy:${index}:${JSON.stringify(row)}`))
  }))
  const mapping = new Map(entries.flatMap((row,i) => text(row.id)?[[row.id,ids[i]] as const]:[]))
  return { data: entries.map((row,i)=>({...row,id:ids[i]})), mapping }
}

async function insertChunks(table: string, rows: any[], userId: string) {
  let inserted = 0
  for (let index = 0; index < rows.length; index += 200) {
    const { data: auth, error: authError } = await supabase.auth.getSession()
    if (authError || auth.session?.user.id !== userId) throw new Error('登录账户发生变化，已停止恢复。')
    const { data, error } = await (supabase.from(table) as any)
      .upsert(rows.slice(index, index + 200), {onConflict:'id', ignoreDuplicates:true}).select('id')
    if (error) throw error
    inserted += Array.isArray(data) ? data.length : 0
  }
  return inserted
}

export async function importOnlineBackup(json: string, userId: string) {
  const bundle = parseBackupBundle(json)
  const existingPapers = await readAcademicRows<Paper>('papers', userId)
  const existingPaperIds = new Set(existingPapers.map(paper => paper.id))
  const { rows: paperRows, idMap: paperIdMap } = await normalizePaperRows(bundle.papers, userId, existingPaperIds)

  let existingPreparation: PreparationSnapshot = { journals: [], topics: [], drafts: [] }
  if (bundle.preparation) existingPreparation = await loadPreparation(userId)

  const validPaperIds = new Set(existingPaperIds)
  paperRows.forEach(row => validPaperIds.add(row.id))
  const prepared = bundle.preparation
  const [journals,topics,drafts] = await Promise.all([
    mapPreparationRows('journals',prepared?.journals||[],existingPreparation.journals,userId),
    mapPreparationRows('topics',prepared?.topics||[],existingPreparation.topics,userId),
    mapPreparationRows('drafts',prepared?.drafts||[],existingPreparation.drafts,userId),
  ])
  const mappedPreparation = prepared ? {
    journals: journals.data,
    topics: topics.data,
    drafts: drafts.data.map(draft => ({
      ...draft,
      topic_id: draft.topic_id ? topics.mapping.get(draft.topic_id)||draft.topic_id : null,
      primary_journal_id: draft.primary_journal_id ? journals.mapping.get(draft.primary_journal_id)||draft.primary_journal_id : null,
      target_journal_ids: Array.isArray(draft.target_journal_ids) ? draft.target_journal_ids.map(id=>journals.mapping.get(id)||id) : [],
      submitted_paper_id: draft.submitted_paper_id
        ? paperIdMap.get(draft.submitted_paper_id) || (existingPaperIds.has(draft.submitted_paper_id) ? draft.submitted_paper_id : null)
        : null,
    })),
  } : null
  const prepMerge = mappedPreparation
    ? mergePreparationSnapshots(existingPreparation, mappedPreparation, userId, validPaperIds)
    : { added: { journals: [], topics: [], drafts: [] } }

  return {
    papers: await insertChunks('papers', paperRows, userId),
    journals: await insertChunks('journal_profiles', prepMerge.added.journals, userId),
    topics: await insertChunks('research_topics', prepMerge.added.topics, userId),
    drafts: await insertChunks('manuscript_drafts', prepMerge.added.drafts, userId),
  }
}
