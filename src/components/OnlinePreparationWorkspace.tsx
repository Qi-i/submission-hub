import { useCallback, useEffect, useRef, useState } from 'react'
import { useSourceRefresh } from '../lib/use-source-refresh'
import { lookupJournalRanks } from '../lib/journal-rank-client'
import { deriveAutomaticJournalProfiles } from '../lib/journal-auto-catalog'
import { supabase } from '../lib/supabase'
import type { Paper } from '../lib/types'
import type { JournalProfile, ManuscriptDraft, PreparationSnapshot, ResearchTopic } from '../lib/preparation'
import { createDefaultChecklist } from '../lib/preparation'
import { assertJournalUnreferenced, deletePreparationRecord, updatePreparationRecord } from '../lib/preparation-cas'
import { invalidateOnlineJournalProfileCache } from './OnlinePaperCard'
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

function legacyAutomaticJournalPayload(journal: JournalProfile) {
  const {
    name_zh, official_abbreviation, scope_zh, selection_tags, selection_notes,
    ...legacy
  } = journal
  return {
    ...legacy,
    notes: journal.notes || '系统根据投稿历史自动建立的简易期刊档案。',
  }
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

function normalizeJournal(journal: JournalProfile): JournalProfile {
  return {
    ...journal,
    third_party_links: Array.isArray(journal.third_party_links) ? journal.third_party_links : [],
    subject_tags: Array.isArray(journal.subject_tags) ? journal.subject_tags : [],
    selection_tags: Array.isArray(journal.selection_tags) ? journal.selection_tags : [],
    indexing: Array.isArray(journal.indexing) ? journal.indexing : [],
  }
}

export default function OnlinePreparationWorkspace({ userId, section, onSectionChange, onPaperCreated, onOpenJournalCenter }: Props) {
  const [snapshot, setSnapshot] = useState<PreparationSnapshot>(emptySnapshot)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const loadVersion = useRef(0)
  const pendingAutomatic = useRef(new Set<string>())

  const load = useCallback(async (showLoading = true, refreshOnly = false) => {
    const version = ++loadVersion.current
    if (showLoading) setLoading(true)
    if (!refreshOnly) setError('')

    try {
      const [journalResult, topicResult, draftResult, paperResult] = await Promise.all([
        (supabase.from('journal_profiles') as any).select('*').order('updated_at', { ascending: false }),
        (supabase.from('research_topics') as any).select('*').order('updated_at', { ascending: false }),
        (supabase.from('manuscript_drafts') as any).select('*').order('updated_at', { ascending: false }),
        (supabase.from('papers') as any).select('*').order('updated_at', { ascending: false }),
      ])

      if (version !== loadVersion.current) return
      const firstError = journalResult.error || topicResult.error || draftResult.error || paperResult.error
      if (firstError) throw firstError

      let journals = ((journalResult.data || []) as JournalProfile[]).map(normalizeJournal)
      const pending = new Set<string>()
      const automaticJournals = deriveAutomaticJournalProfiles((paperResult.data || []) as Paper[], journals, userId)
      if (automaticJournals.length && !refreshOnly) {
        let persisted: JournalProfile[] = []
        const fullInsert = await (supabase.from('journal_profiles') as any)
          .insert(automaticJournals)
          .select('*')

        if (!fullInsert.error) {
          persisted = ((fullInsert.data || []) as JournalProfile[]).map(normalizeJournal)
        } else {
          console.warn('Persist automatic journal profiles with current schema failed; retrying legacy-compatible fields:', fullInsert.error)
          const legacyInsert = await (supabase.from('journal_profiles') as any)
            .insert(automaticJournals.map(legacyAutomaticJournalPayload))
            .select('*')
          if (!legacyInsert.error) {
            persisted = ((legacyInsert.data || []) as JournalProfile[]).map(normalizeJournal)
          } else {
            console.warn('Automatic journal profiles will remain visible in memory for this session:', legacyInsert.error)
          }
        }

        const visibleAutomatic = persisted.length
          ? persisted
          : automaticJournals.map(normalizeJournal)
        if (!persisted.length) automaticJournals.forEach(journal => pending.add(journal.id))
        journals = [...visibleAutomatic, ...journals]
        if (persisted.length) invalidateOnlineJournalProfileCache()
      }

      if (version !== loadVersion.current) return
      pendingAutomatic.current = pending
      setError('')
      setSnapshot({
        journals,
        topics: ((topicResult.data || []) as ResearchTopic[]).map(topic => ({
          ...topic,
          keywords: Array.isArray(topic.keywords) ? topic.keywords : [],
          methods: Array.isArray(topic.methods) ? topic.methods : [],
          data_sources: Array.isArray(topic.data_sources) ? topic.data_sources : [],
          links: Array.isArray(topic.links) ? topic.links : [],
        })),
        drafts: ((draftResult.data || []) as ManuscriptDraft[]).map(draft => ({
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
      if (version === loadVersion.current && showLoading) setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void load()
    return () => { loadVersion.current += 1 }
  }, [load])
  useSourceRefresh(() => load(false, true), !loading && !!userId)

  const saveJournal = async (data: Partial<JournalProfile> & Pick<JournalProfile, 'name'>) => {
    const now = new Date().toISOString()
    if (data.id && !pendingAutomatic.current.has(data.id)) {
      await updatePreparationRecord(supabase as any, 'journal_profiles', userId, data.id, data.updated_at, cleanPayload(data))
    } else {
      // Only an explicitly tracked, never-confirmed automatic suggestion may be inserted with an existing id.
      const { error } = await (supabase.from('journal_profiles') as any).insert({ ...cleanPayload(data), id: data.id || crypto.randomUUID(), user_id: userId, created_at: now, updated_at: now })
      if (error) throw error
      if (data.id) pendingAutomatic.current.delete(data.id)
    }
    invalidateOnlineJournalProfileCache()
    await load(false)
  }

  const deleteJournal = async (journalId: string, expectedUpdatedAt?: string) => {
    await assertJournalUnreferenced(supabase as any, userId, journalId)
    await deletePreparationRecord(supabase as any, 'journal_profiles', userId, journalId, expectedUpdatedAt)
    invalidateOnlineJournalProfileCache()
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
    {error
      ? <div className="prep-load-error"><h3>投稿准备数据暂时无法加载</h3><p>请检查网络连接后重试。</p><button className="btn btn-primary btn-sm" onClick={() => void load()}>重新加载</button></div>
      : <PreparationWorkspaceSuite section={section} onSectionChange={onSectionChange} onOpenJournalCenter={onOpenJournalCenter} snapshot={snapshot} loading={loading} onSaveJournal={saveJournal} onDeleteJournal={deleteJournal} onSaveTopic={saveTopic} onDeleteTopic={deleteTopic} onSaveDraft={saveDraft} onDeleteDraft={deleteDraft} onPromoteDraft={promoteDraft} onLookupJournalRanks={lookupJournalRanks} onDraftFigureCountChange={syncDraftFigureCount} />}
  </div>
}
