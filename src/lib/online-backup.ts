import { supabase } from './supabase'
import type { Paper } from './types'
import { STATUSES } from './types'
import type { PreparationSnapshot } from './preparation'
import { createBackup, parseBackupBundle } from './backup'
import { mergePreparationSnapshots } from './preparation-backup'
import { prepareOnlineRestore } from './online-restore-identity'

const validStatuses = new Set<string>(STATUSES.map(status => status.key))
const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null

async function loadAcademicSnapshot(userId: string): Promise<{ papers: Paper[]; preparation: PreparationSnapshot }> {
  const { data, error } = await (supabase as any).rpc('export_academic_snapshot', { p_owner: userId })
  if (error) throw new Error(`完整备份快照读取失败（请确认数据库迁移 047 已安装）：${error.message}`)
  if (!data || !Array.isArray(data.papers) || !data.preparation ||
      !['journals','topics','drafts'].every(key => Array.isArray(data.preparation[key]))) {
    throw new Error('服务器未返回完整备份快照，已停止操作。')
  }
  if ([...data.papers, ...data.preparation.journals, ...data.preparation.topics, ...data.preparation.drafts]
      .some((row: any) => row?.user_id !== userId)) throw new Error('备份快照账号不一致，已停止操作。')
  return data
}

export async function createOnlineBackup(userId: string) {
  const snapshot = await loadAcademicSnapshot(userId)
  return createBackup(snapshot.papers, 'online', snapshot.preparation)
}

function normalizePaperRows(source: unknown[], userId: string, existingIds: Set<string>) {
  const rows = source.filter((row: any) => row && typeof row === 'object' && !existingIds.has(String(row.id || '')))
  const idMap = new Map<string, string>()
  const generatedIds = rows.map((row: any) => {
    const targetId = String(row.id)
    const sourceId = text(row.id)
    if (sourceId) idMap.set(sourceId, targetId)
    return targetId
  })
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

  return { rows: normalized, idMap }
}

export async function importOnlineBackup(json: string, userId: string) {
  const {bundle,digest}=await prepareOnlineRestore(parseBackupBundle(json),userId)
  // Never use the dashboard's stale or truncated list to determine existing IDs.
  const snapshot = await loadAcademicSnapshot(userId)
  const existingPaperIds = new Set(snapshot.papers.map(paper => paper.id))
  const { rows: paperRows, idMap: paperIdMap } = normalizePaperRows(bundle.papers, userId, existingPaperIds)

  const validPaperIds = new Set(existingPaperIds)
  paperRows.forEach(row => validPaperIds.add(row.id))
  // Do not silently sever relationship edges when a backup is incomplete.
  const journalIds=new Set([...snapshot.preparation.journals,...(bundle.preparation?.journals??[])].map(row=>row.id))
  const topicIds=new Set([...snapshot.preparation.topics,...(bundle.preparation?.topics??[])].map(row=>row.id))
  const requireRef=(value:unknown,ids:Set<string>,label:string)=>{
    if(value!=null&&value!==''&&(typeof value!=='string'||!ids.has(value)))
      throw new Error('备份存在缺失的'+label+'关联，未导入任何数据。')
  }
  for(const row of bundle.papers as any[])requireRef(row.prev_id,validPaperIds,'前序投稿')
  for(const row of bundle.preparation?.drafts??[]){
    requireRef(row.topic_id,topicIds,'选题')
    requireRef(row.primary_journal_id,journalIds,'目标期刊')
    requireRef(row.submitted_paper_id,validPaperIds,'投稿')
    for(const id of row.target_journal_ids??[])requireRef(id,journalIds,'候选期刊')
  }
  const mappedPreparation = bundle.preparation ? {
    ...bundle.preparation,
    drafts: bundle.preparation.drafts.map(draft => ({
      ...draft,
      submitted_paper_id: draft.submitted_paper_id
        ? paperIdMap.get(draft.submitted_paper_id) || (existingPaperIds.has(draft.submitted_paper_id) ? draft.submitted_paper_id : null)
        : null,
    })),
  } : null
  const prepMerge = mappedPreparation
    ? mergePreparationSnapshots(snapshot.preparation, mappedPreparation, userId, validPaperIds)
    : { added: { journals: [], topics: [], drafts: [] } }

  const { data, error } = await (supabase as any).rpc('restore_academic_snapshot', {
    p_owner: userId, p_digest: digest, p_papers: paperRows, p_journals: prepMerge.added.journals,
    p_topics: prepMerge.added.topics, p_drafts: prepMerge.added.drafts,
  })
  if (error) throw new Error(`导入尚未确认：${error.message}。请使用原始备份文件重试，不要重新生成备份。`)
  if (!data || typeof data.alreadyRestored !== 'boolean' ||
      !['papers','journals','topics','drafts'].every(key => Number.isSafeInteger(data[key]) && data[key] >= 0)) {
    throw new Error('服务器未返回有效导入回执，请使用同一备份文件核对或重试。')
  }
  return data as { papers: number; journals: number; topics: number; drafts: number; alreadyRestored: boolean }
}
