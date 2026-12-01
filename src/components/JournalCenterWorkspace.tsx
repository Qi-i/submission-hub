import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSourceRefresh } from '../lib/use-source-refresh'
import { Search, Star } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useTheme } from '../lib/theme'
import type { Paper } from '../lib/types'
import type { JournalProfile } from '../lib/preparation'
import { deriveAutomaticJournalProfiles } from '../lib/journal-auto-catalog'
import { lookupJournalRanks } from '../lib/journal-rank-client'
import JournalFormEnhanced from './JournalFormEnhanced'
import JournalCatalogCard from './JournalCatalogCard'
import LuminousXStatusBar from './LuminousXStatusBar'
import { invalidateOnlineJournalProfileCache } from './OnlinePaperCard'
import { assertJournalUnreferenced, deletePreparationRecord, updatePreparationRecord } from '../lib/preparation-cas'
import {buildJournalIndex,selectJournalIndex,readAllById} from '../lib/journal-query.mjs'

interface Props {
  userId: string
  onChanged?: () => void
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

function cleanPayload<T extends Record<string, any>>(data: T) {
  const { id, user_id, created_at, updated_at, ...payload } = data
  return payload
}

function legacyAutomaticJournalPayload(journal: JournalProfile) {
  const { name_zh, official_abbreviation, scope_zh, selection_tags, selection_notes, ...legacy } = journal
  return { ...legacy, notes: journal.notes || '系统根据投稿历史自动建立的简易期刊档案。' }
}
export default function JournalCenterWorkspace({ userId, onChanged }: Props) {
  const { uiMode } = useTheme()
  const [journals, setJournals] = useState<JournalProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [readError,setReadError]=useState('')
  const [search, setSearch] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [editor, setEditor] = useState<JournalProfile | 'new' | null>(null)
  const readVersion = useRef(0)
  const pendingAutomatic = useRef(new Set<string>())

  const load = useCallback(async (showLoading = true) => {
    const version = ++readVersion.current
    if (showLoading) setLoading(true)
    try {
      const read=async<T extends {id:string}>(table:'journal_profiles'|'papers',columns:string):Promise<T[]>=>readAllById<T>(async(cursor,size)=>{
        if(version!==readVersion.current)throw Error('读取已取消')
        let query=(supabase.from(table) as any).select(columns).eq('user_id',userId).order('id',{ascending:true}).limit(size)
        if(cursor!==null)query=query.gt('id',cursor)
        const result=await query
        if(result.error)throw result.error
        return (result.data||[]) as T[]
      })
      // Background refresh needs only journal rows. Historical papers are
      // scanned on explicit load to avoid downloading every manuscript repeatedly.
      const [journalRows,paperRows]=await Promise.all([
        read<JournalProfile>('journal_profiles','*'),
        showLoading?read<Paper>('papers','id,journal,status,submitted_date,updated_at,last_status_date,journal_url,apc_amount,apc_currency,quartile_jcr,quartile_cas,journal_apc_note'):Promise.resolve([] as Paper[]),
      ])
      if(version!==readVersion.current)return
      let current=journalRows.map(normalizeJournal)
      const pending=new Set<string>()
      const automatic=deriveAutomaticJournalProfiles(paperRows,current,userId)
      if (automatic.length && showLoading) {
        const fullInsert = await (supabase.from('journal_profiles') as any).insert(automatic).select('*')
        if (!fullInsert.error) current = [...((fullInsert.data || []) as JournalProfile[]).map(normalizeJournal), ...current]
        else {
          const legacyInsert = await (supabase.from('journal_profiles') as any).insert(automatic.map(legacyAutomaticJournalPayload)).select('*')
          if (legacyInsert.error) automatic.forEach(journal => pending.add(journal.id))
          current = legacyInsert.error ? [...automatic.map(normalizeJournal), ...current] : [...((legacyInsert.data || []) as JournalProfile[]).map(normalizeJournal), ...current]
        }
        invalidateOnlineJournalProfileCache()
      }
      if (version === readVersion.current) {
        pendingAutomatic.current = pending
        setJournals(current)
        setReadError('')
      }
    } catch (error) {
      if(version===readVersion.current)setReadError(error instanceof Error?error.message:'期刊目录读取失败；保留上次成功结果')
    } finally {
      if (version === readVersion.current) setLoading(false)
    }
  }, [userId])

  useEffect(() => { void load(); return () => { readVersion.current++ } }, [load])
  useSourceRefresh(() => load(false), !loading && !editor && !!userId)

  const index=useMemo(()=>buildJournalIndex(journals),[journals])
  const visible=useMemo(()=>selectJournalIndex(index,search,favoritesOnly),[index,search,favoritesOnly])

  const saveJournal = async (data: Partial<JournalProfile> & Pick<JournalProfile, 'name'>) => {
    const now = new Date().toISOString()
    if (data.id && !pendingAutomatic.current.has(data.id)) {
      await updatePreparationRecord(supabase as any, 'journal_profiles', userId, data.id, data.updated_at, cleanPayload(data))
    } else {
      const insert = await (supabase.from('journal_profiles') as any).insert({ ...cleanPayload(data), id: data.id || crypto.randomUUID(), user_id: userId, created_at: now, updated_at: now })
      if (insert.error) throw insert.error
      if (data.id) pendingAutomatic.current.delete(data.id)
    }
    invalidateOnlineJournalProfileCache()
    await load()
    onChanged?.()
  }

  const deleteJournal = async (id: string, expectedUpdatedAt?: string) => {
    await assertJournalUnreferenced(supabase as any, userId, id)
    await deletePreparationRecord(supabase as any, 'journal_profiles', userId, id, expectedUpdatedAt)
    invalidateOnlineJournalProfileCache()
    await load()
    onChanged?.()
  }

  return <section className="journal-center-workspace" aria-label="期刊中心">
    {uiMode === 'luminous-x' && <LuminousXStatusBar
      modeLabel="期刊中心"
      subtitle="集中管理期刊档案、投稿入口、评价指标、费用与横向比较。"
      recordCount={journals.length}
    />}

    <header className="journal-center-toolbar">
      <div className="journal-center-toolbar__title"><h1>期刊中心</h1><p>集中维护期刊档案、评价信息、投稿入口和费用；投稿准备中的期刊匹配直接读取这里的数据。</p></div>
      <div className="journal-center-toolbar__actions">
        <label className="journal-center-search"><Search size={15} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="搜索名称、ISSN、出版商或标签（空格分词）" /></label>
        <button type="button" className={favoritesOnly ? 'active' : ''} onClick={() => setFavoritesOnly(value => !value)}><Star size={14} fill={favoritesOnly ? 'currentColor' : 'none'} /> 收藏</button>
        <button type="button" className="primary" onClick={() => setEditor('new')}><Star size={14} /> 新增期刊</button>
      </div>
    </header>

    {readError&&<div className="journal-center-loading" role="alert">{readError} <button type="button" onClick={()=>void load()}>重试</button></div>}
    {loading ? <div className="journal-center-loading">正在加载期刊档案…</div> : <div className="journal-center-grid paper-grid journal-catalog-grid">
      {visible.map(journal => <JournalCatalogCard key={journal.id} journal={journal} onClick={() => setEditor(journal)} standalone thirdPartyLinkLimit={journal.third_party_links.length} />)}
      {!visible.length && <div className="journal-center-empty">{search || favoritesOnly ? '没有符合当前条件的期刊。' : '暂无期刊档案。'}</div>}
    </div>}

    {editor && <JournalFormEnhanced value={editor} onSave={saveJournal} onDelete={deleteJournal} onClose={() => setEditor(null)} onLookupRanks={lookupJournalRanks} />}
  </section>
}
