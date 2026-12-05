import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSourceRefresh } from '../lib/use-source-refresh'
import { Search, Star } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useTheme } from '../lib/theme'
import type { Paper } from '../lib/types'
import type { JournalProfile } from '../lib/preparation'
import { lookupJournalRanks } from '../lib/journal-rank-client'
import JournalFormEnhanced from './JournalFormEnhanced'
import JournalCatalogResults from './JournalCatalogResults'
import LuminousXStatusBar from './LuminousXStatusBar'
import { assertJournalUnreferenced, deletePreparationRecord, updatePreparationRecord } from '../lib/preparation-cas'
import {buildJournalIndex,selectJournalIndex} from '../lib/journal-query.mjs'
import {readAcademicRows} from '../lib/academic-read'
import {catalogIntents,reconcileAcademicCatalog} from '../lib/academic-catalog'

interface Props {
  userId: string
  onChanged?: () => void
}


function cleanPayload<T extends Record<string, any>>(data: T) {
  const { id, user_id, created_at, updated_at, ...payload } = data
  return payload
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
  const intents=useMemo(()=>catalogIntents(userId),[userId])

  const load = useCallback(async (showLoading = true) => {
    const version = ++readVersion.current
    if (showLoading) setLoading(true)
    try {
      const isCurrent=()=>version===readVersion.current
      const [journalRows,paperRows]=await Promise.all([
        readAcademicRows<JournalProfile>('journal_profiles',userId,'*',isCurrent),
        showLoading?readAcademicRows<Paper>('papers',userId,'id,user_id,journal,status,submitted_date,updated_at,last_status_date,journal_url,apc_amount,apc_currency,quartile_jcr,quartile_cas,journal_apc_note',isCurrent):Promise.resolve([] as Paper[]),
      ])
      const result=await reconcileAcademicCatalog(userId,journalRows,paperRows,pendingAutomatic.current,isCurrent,pending=>{pendingAutomatic.current=pending},showLoading)
      if(isCurrent()){
        setJournals(result.rows)
        setReadError(result.pending.size?'部分投稿历史期刊尚未确认写入；保留待核对档案，不自动重复写入。':'')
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
    // Keep the directory mounted and retain page/search after an edit.
    await load(false)
    onChanged?.()
  }

  const deleteJournal = async (id: string, expectedUpdatedAt?: string) => {
    if(pendingAutomatic.current.has(id))throw Error('该档案写入状态尚未确认，请先刷新核对后再删除。')
    await assertJournalUnreferenced(supabase as any, userId, id)
    await deletePreparationRecord(supabase as any, 'journal_profiles', userId, id, expectedUpdatedAt)
    // Keep the directory mounted and retain page/search after an edit.
    await load(false)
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
