import { useCallback, useEffect, useRef, useState } from 'react'
import { useSourceRefresh } from '../lib/use-source-refresh'
import { lookupJournalRanks } from '../lib/journal-rank-client'
import { readAcademicRows } from '../lib/academic-read'
import { catalogIntents, reconcileAcademicCatalog } from '../lib/academic-catalog'
import { supabase } from '../lib/supabase'
import type { Paper } from '../lib/types'
import type { JournalProfile, ManuscriptDraft, PreparationSnapshot, ResearchTopic } from '../lib/preparation'
import { createDefaultChecklist } from '../lib/preparation'
import { assertJournalUnreferenced, deletePreparationRecord, updatePreparationRecord } from '../lib/preparation-cas'
import PreparationWorkspaceSuite from './PreparationWorkspaceSuite'
import type { PreparationSection } from './preparation/PreparationNavigation'

interface Props {
  userId: string
  section: PreparationSection
  onSectionChange: (section: PreparationSection) => void
  onPaperCreated?: () => void
  onOpenJournalCenter?: () => void
}

const emptySnapshot: PreparationSnapshot = { journals: [], topics: [], drafts: [] }

function cleanPayload<T extends Record<string, any>>(data: T) {
  const { id, user_id, created_at, updated_at, ...payload } = data
  return payload
}

function localDateString() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function readableError(error: unknown, fallback: string) {
  return error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
    ? error.message
    : fallback
}

export default function OnlinePreparationWorkspace({ userId, section, onSectionChange, onPaperCreated, onOpenJournalCenter }: Props) {
  const [snapshot, setSnapshot] = useState<PreparationSnapshot>(emptySnapshot)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const loadVersion = useRef(0)
  const pendingAutomatic = useRef(new Map<string,JournalProfile>())
  const [catalogWarning,setCatalogWarning]=useState('')

  const load = useCallback(async (showLoading = true, refreshOnly = false) => {
    const version = ++loadVersion.current
    if (showLoading) setLoading(true)
    if (!refreshOnly) setError('')

    try {
      const isCurrent=()=>version===loadVersion.current
      const [journalRows,topics,drafts,paperRows]=await Promise.all([
        readAcademicRows<JournalProfile>('journal_profiles',userId,'*',isCurrent),
        readAcademicRows<ResearchTopic>('research_topics',userId,'*',isCurrent),
        readAcademicRows<ManuscriptDraft>('manuscript_drafts',userId,'*',isCurrent),
        refreshOnly?Promise.resolve([] as Paper[]):readAcademicRows<Paper>('papers',userId,'id,user_id,journal,status,submitted_date,updated_at,last_status_date,journal_url,apc_amount,apc_currency,quartile_jcr,quartile_cas,journal_apc_note',isCurrent),
      ])
      const result=await reconcileAcademicCatalog(userId,journalRows,paperRows,pendingAutomatic.current,isCurrent,pending=>{pendingAutomatic.current=pending},!refreshOnly)
      if(!isCurrent())return
      setCatalogWarning(result.pending.size?'部分投稿历史期刊尚未确认写入；请刷新核对，不会自动重复写入。':'')
      const recent=<T extends {updated_at?:string|null}>(rows:T[])=>rows.sort((a,b)=>(b.updated_at||'').localeCompare(a.updated_at||''))
      setError('')
      setSnapshot({
        journals:recent(result.rows),
        topics: recent(topics).map(topic => ({
          ...topic,
          keywords: Array.isArray(topic.keywords) ? topic.keywords : [],
          methods: Array.isArray(topic.methods) ? topic.methods : [],
          data_sources: Array.isArray(topic.data_sources) ? topic.data_sources : [],
          links: Array.isArray(topic.links) ? topic.links : [],
        })),
        drafts: recent(drafts).map(draft => ({
          ...draft,
          checklist: Array.isArray(draft.checklist) && draft.checklist.length ? draft.checklist : createDefaultChecklist(),
          target_journal_ids: Array.isArray(draft.target_journal_ids) ? draft.target_journal_ids : [],
          external_links: Array.isArray(draft.external_links) ? draft.external_links : [],
          keywords: Array.isArray(draft.keywords) ? draft.keywords : [],
          authors: Array.isArray(draft.authors) ? draft.authors : [],
        })),
      })
    } catch (caught) {
      if (version !== loadVersion.current) return
      console.error('Load preparation workspace failed:', caught)
      if (!refreshOnly) setError(readableError(caught, '投稿准备数据加载失败'))
    } finally {
      if (version === loadVersion.current) setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void load()
    return () => { loadVersion.current += 1 }
  }, [load])
  useSourceRefresh(() => load(false, true), !loading && !!userId)

  const saveJournal = async (data: Partial<JournalProfile> & Pick<JournalProfile, 'name'>) => {
    const now = new Date().toISOString()
    if(data.id&&pendingAutomatic.current.has(data.id)){
      const result=await (supabase.from('journal_profiles') as any).select('id,updated_at').eq('user_id',userId).eq('id',data.id).maybeSingle()
      if(result.error)throw result.error
      if(result.data){await load(false);throw Error('该期刊已写入，请重新打开最新档案后编辑。')}
    }
    if (data.id && !pendingAutomatic.current.has(data.id)) {
      await updatePreparationRecord(supabase as any, 'journal_profiles', userId, data.id, data.updated_at, cleanPayload(data))
    } else {
      // Only an explicitly tracked, never-confirmed automatic suggestion may be inserted with an existing id.
      const { error } = await (supabase.from('journal_profiles') as any).insert({ ...cleanPayload(data), id: data.id || crypto.randomUUID(), user_id: userId, created_at: now, updated_at: now })
      if (error) throw error
      if(data.id){pendingAutomatic.current.delete(data.id);catalogIntents(userId).clear(data.id)}
    }
    await load(false)
  }

  const deleteJournal = async (journalId: string, expectedUpdatedAt?: string) => {
    if(pendingAutomatic.current.has(journalId))throw Error('该档案写入状态尚未确认，请刷新核对。')
    await assertJournalUnreferenced(supabase as any, userId, journalId)
    await deletePreparationRecord(supabase as any, 'journal_profiles', userId, journalId, expectedUpdatedAt)
    await load(false)
  }

  const saveTopic = async (data: Partial<ResearchTopic> & Pick<ResearchTopic, 'title'>) => {
    const now = new Date().toISOString()
    if (data.id) {
      await updatePreparationRecord(supabase as any, 'research_topics', userId, data.id, data.updated_at, cleanPayload(data))
    } else {
      const { error } = await (supabase.from('research_topics') as any).insert({ ...cleanPayload(data), id: crypto.randomUUID(), user_id: userId, created_at: now, updated_at: now })
      if (error) throw error
    }
    await load(false)
  }

  const deleteTopic = async (topicId: string, expectedUpdatedAt?: string) => {
    await deletePreparationRecord(supabase as any, 'research_topics', userId, topicId, expectedUpdatedAt)
    await load(false)
  }

  const saveDraft = async (data: Partial<ManuscriptDraft> & Pick<ManuscriptDraft, 'title'>) => {
    const now = new Date().toISOString()
    const payload = {
      ...cleanPayload(data),
      checklist: data.checklist?.length ? data.checklist : createDefaultChecklist(),
      target_journal_ids: data.target_journal_ids || [],
      external_links: data.external_links || [],
      updated_at: now,
    }
    if (data.id) {
      await updatePreparationRecord(supabase as any, 'manuscript_drafts', userId, data.id, data.updated_at, payload)
    } else {
      const { error } = await (supabase.from('manuscript_drafts') as any).insert({ ...payload, id: crypto.randomUUID(), user_id: userId, created_at: now })
      if (error) throw error
    }
    await load(false)
  }

  const deleteDraft = async (draftId: string, expectedUpdatedAt?: string) => {
    await deletePreparationRecord(supabase as any, 'manuscript_drafts', userId, draftId, expectedUpdatedAt)
    await load(false)
  }

  const syncDraftFigureCount = useCallback(async (draftId: string, count: number) => {
    const current = await (supabase.from('manuscript_drafts') as any).select('id,user_id,updated_at,figure_count')
      .eq('id', draftId).eq('user_id', userId).maybeSingle()
    if (current.error) throw current.error
    if (!current.data) throw new Error('草稿已不存在，未同步组图数量。')
    if (current.data.figure_count !== Math.max(0, count)) {
      await updatePreparationRecord(supabase as any, 'manuscript_drafts', userId, draftId, current.data.updated_at, { figure_count: Math.max(0, count) })
    }
    await load(false, true)
  }, [userId, load])

  const promoteDraft = async (draft: ManuscriptDraft) => {
    if (draft.submitted_paper_id) return
    const { data: paperId, error: promotionError } = await (supabase as any).rpc('promote_academic_draft', {
      p_draft_id: draft.id, p_expected_updated_at: draft.updated_at, p_submitted_date: localDateString(),
    })
    if (promotionError) throw promotionError
    if (typeof paperId !== 'string' || !paperId) throw new Error('尚未确认转入结果，请重新读取草稿。')
    const linked = await (supabase.from('manuscript_drafts') as any).select('id,submitted_paper_id,stage')
      .eq('id', draft.id).eq('user_id', userId).maybeSingle()
    if (linked.error || linked.data?.submitted_paper_id !== paperId || linked.data?.stage !== 'submitted') {
      throw new Error('尚未确认草稿关联，请刷新后核对；请勿重复创建投稿。')
    }
    await load(false)
    onPaperCreated?.()
  }

  return <div className="online-preparation-shell">
    {catalogWarning&&<div role="status" className="prep-load-error">{catalogWarning}</div>}
    {error
      ? <div className="prep-load-error"><h3>投稿准备数据暂时无法加载</h3><p>请检查网络连接后重试。</p><button className="btn btn-primary btn-sm" onClick={() => void load()}>重新加载</button></div>
      : <PreparationWorkspaceSuite section={section} onSectionChange={onSectionChange} onOpenJournalCenter={onOpenJournalCenter} snapshot={snapshot} loading={loading} onSaveJournal={saveJournal} onDeleteJournal={deleteJournal} onSaveTopic={saveTopic} onDeleteTopic={deleteTopic} onSaveDraft={saveDraft} onDeleteDraft={deleteDraft} onPromoteDraft={promoteDraft} onLookupJournalRanks={lookupJournalRanks} onDraftFigureCountChange={syncDraftFigureCount} />}
  </div>
}
