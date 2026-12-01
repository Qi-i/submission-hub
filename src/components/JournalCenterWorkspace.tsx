import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSourceRefresh } from '../lib/use-source-refresh'
import { Search, Star } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useTheme } from '../lib/theme'
import type { Paper } from '../lib/types'
import type { JournalProfile } from '../lib/preparation'
import { deriveAutomaticJournalProfiles, normalizeJournalIdentity } from '../lib/journal-auto-catalog'
import { lookupJournalRanks } from '../lib/journal-rank-client'
import JournalFormEnhanced from './JournalFormEnhanced'
import JournalCatalogResults from './JournalCatalogResults'
import LuminousXStatusBar from './LuminousXStatusBar'
import { invalidateOnlineJournalProfileCache } from './OnlinePaperCard'
import { assertJournalUnreferenced, deletePreparationRecord, updatePreparationRecord } from '../lib/preparation-cas'
import {buildJournalIndex,selectJournalIndex,readAllById,reconcilePendingCatalog,definitiveLegacySchemaError,automaticJournalId,automaticJournalIntentStore} from '../lib/journal-query.mjs'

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
  const pendingAutomatic = useRef(new Map<string,JournalProfile>())
  const intents=useMemo(()=>{
    let storage:Storage|undefined
    try{storage=globalThis.localStorage}catch{/* Storage blocked: defer automatic writes. */}
    return automaticJournalIntentStore(userId,storage)
  },[userId])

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
      const pending=new Map(reconcilePendingCatalog(current,[...pendingAutomatic.current.values()],normalizeJournalIdentity).map(journal=>[journal.id,journal] as const))
      // Only a confirmed remote row can clear its durable intent.
      for(const row of current)if(intents.has(row.id))intents.clear(row.id)
      const confirmedIds=new Set(current.map(row=>row.id));
      for(const id of pendingAutomatic.current.keys())if(!pending.has(id))intents.clear(id)
      const derived=deriveAutomaticJournalProfiles(paperRows,[...current,...pending.values()],userId)
      const automatic:JournalProfile[]=[]
      for(const journal of derived){
        // Stable across reloads and devices, regardless of a lost response.
        const id=await automaticJournalId(userId,normalizeJournalIdentity(journal.name))
        if(version!==readVersion.current)return
        // A previously auto-catalogued journal may have been manually renamed.
        // The stable primary key is authoritative even when its title changed.
        if(confirmedIds.has(id)){intents.clear(id);continue}
        const candidate={...journal,id}
        pending.set(id,candidate)
        // An ambiguous earlier write is not retried automatically. If the
        // local intent store is unavailable, keep the candidate for review.
        if(!intents.has(id)&&intents.mark(id))automatic.push(candidate)
      }
      if(automatic.length&&showLoading){
        pendingAutomatic.current=pending
        let result=await (supabase.from('journal_profiles') as any).insert(automatic).select('*')
        if(version!==readVersion.current)return
        if(definitiveLegacySchemaError(result.error)){
          result=await (supabase.from('journal_profiles') as any).insert(automatic.map(legacyAutomaticJournalPayload)).select('*')
        }
        if(version!==readVersion.current)return
        if(!result.error){
          const confirmed=((result.data||[]) as JournalProfile[]).map(normalizeJournal)
          for(const row of confirmed){pending.delete(row.id);intents.clear(row.id)}
          current=[...confirmed,...current]
          invalidateOnlineJournalProfileCache()
        }
      }
      current=[...pending.values(),...current]
      if (version === readVersion.current) {
        pendingAutomatic.current = pending
        setJournals(current)
        setReadError(pending.size?'部分投稿历史期刊尚未确认写入；保留待核对档案，不自动重复写入。':'')
      }
    } catch (error) {
      if(version===readVersion.current)setReadError(error instanceof Error?error.message:'期刊目录读取失败；保留上次成功结果')
    } finally {
      if (version === readVersion.current) setLoading(false)
    }
  }, [userId,intents])

  useEffect(() => { void load(); return () => { readVersion.current++ } }, [load])
  useSourceRefresh(() => load(false), !loading && !editor && !!userId)

  const index=useMemo(()=>buildJournalIndex(journals),[journals])
  const visible=useMemo(()=>selectJournalIndex(index,search,favoritesOnly),[index,search,favoritesOnly])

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
      const insert = await (supabase.from('journal_profiles') as any).insert({ ...cleanPayload(data), id: data.id || crypto.randomUUID(), user_id: userId, created_at: now, updated_at: now })
      if (insert.error) throw insert.error
      if (data.id){pendingAutomatic.current.delete(data.id);intents.clear(data.id)}
    }
    invalidateOnlineJournalProfileCache()
    await load()
    onChanged?.()
  }

  const deleteJournal = async (id: string, expectedUpdatedAt?: string) => {
    if(pendingAutomatic.current.has(id))throw Error('该档案写入状态尚未确认，请先刷新核对后再删除。')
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
    {loading ? <div className="journal-center-loading">正在加载期刊档案…</div> : <JournalCatalogResults rows={visible} filterKey={JSON.stringify([search,favoritesOnly])} onOpen={setEditor} emptyText={search||favoritesOnly?'没有符合当前条件的期刊。':'暂无期刊档案。'}/>}


    {editor && <JournalFormEnhanced value={editor} onSave={saveJournal} onDelete={deleteJournal} onClose={() => setEditor(null)} onLookupRanks={lookupJournalRanks} />}
  </section>
}
