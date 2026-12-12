import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './DashboardCompact.css'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useTheme } from '../lib/theme'
import { useSourceRefresh } from '../lib/use-source-refresh'
import type { Paper } from '../lib/types'
import { STATUSES } from '../lib/types'
import type { JournalProfile } from '../lib/preparation'
import { findJournalProfile } from '../lib/journal-paper-sync'
import { inferMainSubmissionStatus, inferRevisionRound } from '../lib/submission-intelligence'
import { changedPaperFields, nextPaperUpdatedAt, rebasePaperFields } from '../lib/paper-field-merge'
import { createOnlineBackup, importOnlineBackup } from '../lib/online-backup'
import { DEMO_PAPERS } from '../lib/demo-data'
import PaperCard from './PaperCard'
import PaperForm from './PaperForm'
import MetricCard from './MetricCard'
import ActionCenter from './ActionCenter'
import type { PreparationSection } from './preparation/PreparationNavigation'
import AccountSettingsModal from './AccountSettingsModal'
import LuminousXStatusBar, { type LuminousXLayoutMode } from './LuminousXStatusBar'
import { Search, Plus, Download, Upload, LogOut, ChevronDown, FileText, Filter, Sun, Moon, Monitor, BarChart3, Shield, X, Settings, Lightbulb, BookOpen, Mail, MessageSquareText, UserCircle, ExternalLink } from 'lucide-react'
import {readMemoryDraftRequest} from '../lib/memoryDraftHandoff'
const OnlinePreparationWorkspace=lazy(()=>import('./OnlinePreparationWorkspace'))
const JournalCenterWorkspace=lazy(()=>import('./JournalCenterWorkspace'))
const PersonalStats=lazy(()=>import('./PersonalStats'))
const AdminPanel=lazy(()=>import('./AdminPanel'))
const AcademicMailCenter=lazy(()=>import('./AcademicMailCenter'))
const SharedAiSettingsWorkspace=lazy(()=>import('./SharedAiSettingsWorkspace'))
const LedgerAiWorkspace=lazy(()=>import('./LedgerAiWorkspace'))
const BusinessAiWorkspace=lazy(()=>import('./BusinessAiWorkspace'))
const workspaceLoading=<div className="loading-screen" role="status"><div className="spinner"/><span>正在加载工作区…</span></div>

type ViewFilter = 'all' | 'me' | 'author'
type Tab = 'preparation' | 'journals' | 'dashboard' | 'mail' | 'stats' | 'admin' | 'ai'
type StatusFilter = 'all' | string

const TAB_LABELS: Record<Tab, string> = {
  preparation: '投稿准备工作区',
  journals: '期刊中心',
  dashboard: '投稿管理控制台',
  mail: '邮件聚合',
  ai: '共享 AI 服务',
  stats: '个人统计分析舱',
  admin: '后台管理中心',
}

const TAB_SUBTITLES: Record<Tab, string> = {
  preparation: '组织选题、论文草稿和目标期刊，形成清晰的投稿前流程。',
  journals: '集中管理期刊档案、投稿入口、评价指标、费用与横向比较。',
  dashboard: '集中管理与跟踪学术投稿的状态、作者、期刊和版本链。',
  mail: '统一收发、检索与归档学术邮件。',
  ai: '统一管理各端共用的模型、API 授权、任务线路与提示词。',
  stats: '从投稿状态、周期、期刊与作者维度审视个人成果进展。',
  admin: '管理系统账户、权限和后台配置。',
}

const localDateLabel = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function normalizePaperWorkflow(paper: Paper): Paper {
  return {
    ...paper,
    status: inferMainSubmissionStatus(paper.system_status, paper.status),
    revision_round: inferRevisionRound(paper.timeline, paper.system_status, Number(paper.revision_round || 0)),
  }
}

function normalizeJournalProfile(profile: JournalProfile): JournalProfile {
  return {
    ...profile,
    third_party_links: Array.isArray(profile.third_party_links) ? profile.third_party_links : [],
    subject_tags: Array.isArray(profile.subject_tags) ? profile.subject_tags : [],
    indexing: Array.isArray(profile.indexing) ? profile.indexing : [],
  }
}

export default function Dashboard() {
  const { user, signOut, isDemo, exitDemo } = useAuth()
  const { mode, setMode, uiMode } = useTheme()
  const [papers, setPapers] = useState<Paper[]>([])
  const [journalProfiles, setJournalProfiles] = useState<JournalProfile[]>([])
  const [loading, setLoading] = useState(!isDemo)
  const [paperLoadError, setPaperLoadError] = useState('')
  const [search, setSearch] = useState('')
  const [viewFilter, setViewFilter] = useState<ViewFilter>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [filterAuthor, setFilterAuthor] = useState('')
  const [showFilterDrop, setShowFilterDrop] = useState(false)
  const [showTools, setShowTools] = useState(false)
  const [editing, setEditing] = useState<Paper | 'new' | null>(null)
  const [tab, setTab] = useState<Tab>(()=>new URLSearchParams(window.location.search).get('view')==='ai-settings'&&!isDemo?'ai':'dashboard')
  const [layoutMode, setLayoutMode] = useState<LuminousXLayoutMode>('workflow')
  const [preparationSection, setPreparationSection] = useState<PreparationSection>('overview')
  const [showSettings, setShowSettings] = useState(false)
  const [memoryHandoff]=useState(()=>readMemoryDraftRequest(window.location.search))
  const [businessAiKind,setBusinessAiKind]=useState<'paper'|'journal'|'manuscript'|'topic'|'concert'|null>(()=>{if(window.location.hash==='#memory-ai'&&memoryHandoff)return 'concert';const kind=new URLSearchParams(window.location.search).get('intake');return kind==='paper'||kind==='journal'||kind==='manuscript'||kind==='topic'?kind:null})
  const [ledgerAiOpen,setLedgerAiOpen]=useState(()=>window.location.hash==='#ledger-ai')
  useEffect(()=>{const open=()=>{if(window.location.hash==='#ledger-ai')setLedgerAiOpen(true)};window.addEventListener('hashchange',open);return()=>window.removeEventListener('hashchange',open)},[])
  const closeLedgerAi=()=>{setLedgerAiOpen(false);if(window.location.hash==='#ledger-ai')history.replaceState(null,'',window.location.pathname+window.location.search)}
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const accountMenuRef = useRef<HTMLDivElement>(null)
  const [accountMenuPosition, setAccountMenuPosition] = useState({ top: 0, right: 10 })
  const [transferring, setTransferring] = useState(false)
  const paperReadVersion = useRef(0)
  const journalReadVersion = useRef(0)

  const canAccessAdmin = user?.is_admin === true && !isDemo
  const effectiveLayoutMode = uiMode === 'luminous-x' ? layoutMode : 'workflow'

  useEffect(() => {
    if (tab === 'admin' && !canAccessAdmin) setTab('dashboard')
    if ((tab === 'mail' || tab === 'ai') && !canAccessAdmin) setTab('dashboard')
  }, [tab, canAccessAdmin])

  useEffect(() => {
    if (!userMenuOpen) return
    const onPointer = (event: PointerEvent) => {
      if (!userMenuRef.current?.contains(event.target as Node) && !accountMenuRef.current?.contains(event.target as Node)) setUserMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setUserMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    const reposition = () => {
      const rect = userMenuRef.current?.getBoundingClientRect()
      if (!rect) return
      setAccountMenuPosition({top: Math.min(rect.bottom + 9, Math.max(10, window.innerHeight - 280)),
        right: Math.max(10, window.innerWidth - rect.right)})
    }
    reposition()
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
  }, [userMenuOpen])

  const closeTools = () => {
    setShowTools(false)
    setShowFilterDrop(false)
  }

  const changeTab = (next: Tab) => {
    if ((next === 'mail' || next === 'admin' || next === 'ai') && !canAccessAdmin) return
    closeTools()
    setUserMenuOpen(false)
    if(next!=='ai'){
      const url=new URL(window.location.href)
      if(url.searchParams.get('view')==='ai-settings'){
        url.searchParams.delete('view')
        history.replaceState(history.state,'',url.pathname+url.search+url.hash)
      }
    }
    if (next === 'preparation') setPreparationSection('overview')
    setTab(next)
  }

  const openPaperForm = (target: Paper | 'new') => {
    closeTools()
    setEditing(target)
  }

  const cycleTheme = () => {
    const next: Record<string, 'light' | 'dark' | 'system'> = { light: 'dark', dark: 'system', system: 'light' }
    setMode(next[mode])
  }

  const loadPapers = useCallback(async () => {
    const version = ++paperReadVersion.current
    if (isDemo) {
      setPapers(DEMO_PAPERS.map(normalizePaperWorkflow))
      setLoading(false)
      return
    }
    const { data, error } = await supabase
      .from('papers')
      .select('*').eq('user_id', user?.id || '')
      .order('submitted_date', { ascending: false, nullsFirst: false })
    if (version !== paperReadVersion.current) return
    if (error) {
      console.error('Load papers error:', error)
      setPaperLoadError('投稿记录刷新失败，仍显示最近成功读取的数据。')
    } else {
      setPaperLoadError('')
      setPapers(((data || []) as Paper[]).map(normalizePaperWorkflow))
    }
    setLoading(false)
  }, [isDemo, user?.id])

  const loadJournalProfiles = useCallback(async () => {
    const version = ++journalReadVersion.current
    if (isDemo) {
      setJournalProfiles([])
      return
    }
    const { data, error } = await (supabase.from('journal_profiles') as any)
      .select('*').eq('user_id', user?.id || '')
      .order('updated_at', { ascending: false })
    if (version !== journalReadVersion.current) return
    if (error) {
      console.error('Load journal profiles for submission cards failed:', error)
      return
    }
    setJournalProfiles(((data || []) as JournalProfile[]).map(normalizeJournalProfile))
  }, [isDemo, user?.id])

  useEffect(() => {
    void loadPapers()
    void loadJournalProfiles()
    return () => { paperReadVersion.current++; journalReadVersion.current++ }
  }, [loadPapers, loadJournalProfiles])

  useEffect(() => {
    if (tab === 'dashboard') void loadJournalProfiles()
  }, [tab, loadJournalProfiles])

  useSourceRefresh(() => Promise.all([loadPapers(), loadJournalProfiles()]),
    !isDemo && !!user && !loading && !editing && !transferring && !showSettings && (tab === 'dashboard' || tab === 'stats'))

  const allAuthors = Array.from(new Set(papers.flatMap(paper => paper.authors || []))).sort()
  const matchName = user?.author_name || user?.username || ''
  const sameName = (left: string, right: string) => left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase()

  let filtered = papers
  if (statusFilter !== 'all') filtered = filtered.filter(paper => paper.status === statusFilter)
  if (viewFilter === 'me' && user) {
    filtered = filtered.filter(paper => (paper.authors || []).some(name => sameName(name, user.username) || (!!user.author_name && sameName(name, user.author_name))))
  } else if (viewFilter === 'author' && filterAuthor) {
    filtered = filtered.filter(paper => (paper.authors || []).some(name => sameName(name, filterAuthor)))
  }
  if (search.trim()) {
    const query = search.trim().toLocaleLowerCase()
    filtered = filtered.filter(paper =>
      (paper.title || '').toLocaleLowerCase().includes(query) ||
      (paper.title_zh || '').toLocaleLowerCase().includes(query) ||
      (paper.journal || '').toLocaleLowerCase().includes(query) ||
      (paper.manuscript_no || '').toLocaleLowerCase().includes(query) ||
      (paper.system_status || '').toLocaleLowerCase().includes(query) ||
      (paper.doi || '').toLocaleLowerCase().includes(query) ||
      (paper.publication_info || '').toLocaleLowerCase().includes(query) ||
      (paper.citation || '').toLocaleLowerCase().includes(query) ||
      (paper.journal_url || '').toLocaleLowerCase().includes(query) ||
      (paper.authors || []).some(author => author.toLocaleLowerCase().includes(query)) ||
      (paper.files || []).some(file => `${file.n || ''} ${file.p || ''} ${file.t || ''}`.toLocaleLowerCase().includes(query))
    )
  }

  const stats = STATUSES.map(status => ({ ...status, count: papers.filter(paper => paper.status === status.key).length }))
  const hasActiveTools = !!search.trim() || viewFilter !== 'all' || statusFilter !== 'all'

  const clearTools = () => {
    setSearch('')
    setViewFilter('all')
    setStatusFilter('all')
    setFilterAuthor('')
    setShowFilterDrop(false)
  }

  const handleExport = async () => {
    if (transferring) return
    setTransferring(true)
    try {
      const content = await createOnlineBackup(papers)
      const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `SubmissionHub_Backup_${localDateLabel()}.json`
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch (error) {
      console.error('Create backup failed:', error)
      alert(error instanceof Error ? `备份失败：${error.message}` : '备份失败。')
    } finally {
      setTransferring(false)
    }
  }

  const handleImport = () => {
    if (transferring) return
    closeTools()
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = async event => {
      const file = (event.target as HTMLInputElement).files?.[0]
      if (!file || !user) return
      setTransferring(true)
      try {
        const result = await importOnlineBackup(await file.text(), user.id, papers)
        await Promise.all([loadPapers(), loadJournalProfiles()])
        alert(`导入完成：投稿 ${result.papers} 条、期刊 ${result.journals} 条、选题 ${result.topics} 条、草稿 ${result.drafts} 条。`)
      } catch (error) {
        console.error('Import backup failed:', error)
        alert(error instanceof Error ? `导入失败：${error.message}` : '导入失败。')
      } finally {
        setTransferring(false)
      }
    }
    input.click()
  }

  const filterLabel =
    viewFilter === 'all' ? '全部记录' :
    viewFilter === 'me' ? `我的 (${matchName || user?.username || '未设置'})` :
    filterAuthor

  const toolPanel = showTools && tab === 'dashboard' && (
    <div className="tool-popover header-tool-popover">
      <div className="search-wrap">
        <Search size={15} className="search-icon" />
        <input className="search-input" placeholder="搜索标题、期刊、作者、稿件编号、DOI、引用格式或附件..." value={search} onChange={event => setSearch(event.target.value)} autoFocus />
      </div>
      <div className="dropdown smart-filter-dropdown">
        <button className="btn btn-ghost btn-sm" onClick={() => setShowFilterDrop(!showFilterDrop)} style={{ gap: 6 }}><Filter size={13} /> {filterLabel} <ChevronDown size={12} /></button>
        <div className="dropdown-menu" style={{ display: showFilterDrop ? 'flex' : 'none' }}>
          <div className={`dropdown-item ${viewFilter === 'all' ? 'active' : ''}`} onClick={() => { setViewFilter('all'); setShowFilterDrop(false) }}>查看全部记录</div>
          <div className={`dropdown-item ${viewFilter === 'me' ? 'active' : ''}`} onClick={() => { setViewFilter('me'); setShowFilterDrop(false) }}>仅看我的 ({matchName || user?.username})</div>
          {allAuthors.length > 0 && <><div className="dropdown-sep">指定作者</div>{allAuthors.filter(author => !sameName(author, user?.username || '') && !sameName(author, user?.author_name || '')).map(author => <div key={author} className={`dropdown-item ${viewFilter === 'author' && filterAuthor === author ? 'active' : ''}`} onClick={() => { setViewFilter('author'); setFilterAuthor(author); setShowFilterDrop(false) }}>{author}</div>)}</>}
        </div>
      </div>
      {hasActiveTools && <button className="btn btn-ghost btn-sm toolbar-clear" onClick={clearTools}>清除条件</button>}
    </div>
  )

  const renderPaperCard = (paper: Paper, index: number) => (
    <PaperCard
      key={paper.id}
      paper={paper}
      journalProfile={findJournalProfile(journalProfiles, paper.journal)}
      currentUsername={user?.username || ''}
      authorName={user?.author_name || ''}
      allPapers={papers}
      index={index}
      onClick={isDemo ? undefined : () => openPaperForm(paper)}
    />
  )

  const journalGroups = useMemo(() => {
    const groups = new Map<string, Paper[]>()
    filtered.forEach(paper => {
      const key = paper.journal?.trim() || '未指定期刊'
      groups.set(key, [...(groups.get(key) || []), paper])
    })
    return Array.from(groups.entries()).sort(([left], [right]) => left.localeCompare(right))
  }, [filtered])

  const paperCollection = filtered.length === 0 ? (
    <div className="paper-grid"><div className="empty-state"><div className="empty-icon">📑</div><div className="empty-text">{papers.length === 0 ? '还没有投稿记录' : '没有符合条件的记录'}</div><div className="empty-sub">{papers.length === 0 && '点击「新建投稿」开始记录'}</div></div></div>
  ) : effectiveLayoutMode === 'board' ? (
    <div className="lx-board-view">
      {STATUSES.map(status => {
        const items = filtered.filter(paper => paper.status === status.key)
        return (
          <section className="lx-board-column" key={status.key} style={{ ['--lx-column-accent' as any]: status.color }}>
            <header><span>{status.emoji} {status.label}</span><b>{items.length}</b></header>
            <div className="lx-board-stack">{items.length ? items.map((paper, index) => renderPaperCard(paper, index)) : <div className="lx-column-empty">暂无记录</div>}</div>
          </section>
        )
      })}
    </div>
  ) : effectiveLayoutMode === 'journal' ? (
    <div className="lx-journal-view">
      {journalGroups.map(([journal, items]) => (
        <section className="lx-journal-group" key={journal}>
          <header><div><small>JOURNAL GROUP</small><h2>{journal}</h2></div><b>{items.length} 篇</b></header>
          <div className="paper-grid lx-journal-group-grid">{items.map((paper, index) => renderPaperCard(paper, index))}</div>
        </section>
      ))}
    </div>
  ) : (
    <div className="paper-grid lx-workflow-view">{filtered.map((paper, index) => renderPaperCard(paper, index))}</div>
  )

  if (loading) return <div className="loading-screen"><div className="spinner" /><span style={{ fontSize: 13 }}>加载数据中...</span></div>

  return (
    <div className={(tab === 'mail' || tab === 'ai') ? 'app-layout app-layout-mail' : 'app-layout'}>
      {isDemo && <div className="demo-banner"><span>游客预览 · 投稿与统计为示例；期刊、投稿准备及科研组图仅保存在本浏览器，不与账号同步</span><button className="btn btn-sm btn-ghost" onClick={exitDemo}><X size={14} /> 返回登录</button></div>}

      <header className="app-header app-header-refined">
        <div className="header-left-cluster">
          <div className="header-brand"><div className="header-logo">SH</div><div><div className="header-title">Submission Hub</div><div className="header-subtitle">学术投稿与成果管理</div></div></div>
          <nav className="header-tabs" aria-label="主导航">
            <button data-main-nav-key="dashboard" className={tab === 'dashboard' ? 'active' : ''} onClick={() => changeTab('dashboard')}><FileText size={14} /> 投稿管理</button>
            <button data-main-nav-key="journals" className={tab === 'journals' ? 'active' : ''} onClick={() => changeTab('journals')}><BookOpen size={14} /> 期刊中心</button>
            {canAccessAdmin && <button data-main-nav-key="mail" className={tab === 'mail' ? 'active' : ''} onClick={() => changeTab('mail')}><Mail size={14} /> 邮件聚合</button>}
            <button data-main-nav-key="preparation" className={tab === 'preparation' ? 'active' : ''} onClick={() => changeTab('preparation')}><Lightbulb size={14} /> 投稿准备</button>
            <button data-main-nav-key="stats" className={tab === 'stats' ? 'active' : ''} onClick={() => changeTab('stats')}><BarChart3 size={14} /> 个人统计</button>
            {canAccessAdmin && <button data-main-nav-key="admin" className={tab === 'admin' ? 'active' : ''} onClick={() => changeTab('admin')}><Shield size={14} /> 后台管理</button>}
          </nav>
        </div>

        <div id="luminous-header-center-slot" className="luminous-header-center-slot" aria-label="当前页面操作" />

        <div className="header-actions">
          <div className="header-utility-stack">
            {tab === 'dashboard' && <div className={`header-toolbox ${showTools ? 'open' : ''}`}><button className={`btn btn-ghost btn-sm toolbar-toggle ${hasActiveTools ? 'active' : ''}`} onClick={() => { setShowTools(!showTools); setShowFilterDrop(false) }}><Filter size={13} /> 检索筛选 <span className="toolbar-count-mini">{filtered.length}</span> <ChevronDown size={12} className={showTools ? 'rotated' : ''} /></button>{toolPanel}</div>}
            <div className="header-utility-grid">
              <button className="btn btn-ghost btn-sm btn-icon theme-toggle-btn" onClick={cycleTheme} title={mode === 'light' ? '浅色模式' : mode === 'dark' ? '深色模式' : '跟随系统'}>{mode === 'light' ? <Sun size={15} /> : mode === 'dark' ? <Moon size={15} /> : <Monitor size={15} />}</button>
              {!isDemo && <button className="btn btn-ghost btn-sm" onClick={handleImport} disabled={transferring} title="导入完整备份"><Upload size={14} /> 导入</button>}
              {!isDemo && <button className="btn btn-ghost btn-sm" onClick={() => void handleExport()} disabled={transferring} title="备份投稿和准备数据"><Download size={14} /> {transferring ? '处理中' : '备份'}</button>}
            </div>
            {canAccessAdmin && ['dashboard','journals','preparation'].includes(tab) && <button className="btn btn-ghost btn-sm" onClick={()=>setBusinessAiKind(tab==='journals'?'journal':tab==='preparation'?'manuscript':'paper')}><FileText size={14}/> AI 录入</button>}
            {!isDemo && tab === 'dashboard' && <button className="btn btn-primary btn-sm lx-new-paper" onClick={() => openPaperForm('new')}><Plus size={14} /> 新建投稿</button>}
            {user && <div className="header-user-menu" ref={userMenuRef}>
              <button type="button" className="header-user header-user-trigger" aria-haspopup="menu" aria-expanded={userMenuOpen}
                onClick={() => setUserMenuOpen(open => !open)} title="账户菜单">
                {user.avatar_url ? <img src={user.avatar_url} alt="" /> : <UserCircle size={21}/>}
                <span>{user.display_name || user.username}</span><ChevronDown size={13} className={userMenuOpen ? 'rotated' : ''}/>
              </button>
              {userMenuOpen && createPortal(<div ref={accountMenuRef} className="header-account-dropdown" style={accountMenuPosition} role="menu" aria-label="账户操作">
                <div className="header-account-identity">{user.display_name || user.username}<small>Submission Hub</small></div>
                {!isDemo && <button type="button" role="menuitem" onClick={() => { setUserMenuOpen(false); setShowSettings(true) }}>
                  <Settings size={15}/> 个人设置</button>}
                {canAccessAdmin && <button type="button" role="menuitem" onClick={()=>{setUserMenuOpen(false);setLedgerAiOpen(true)}}><FileText size={15}/> 账单智能识别</button>}
                {canAccessAdmin && <a role="menuitem" href="?view=ai-settings" target="_blank" rel="noopener noreferrer" onClick={()=>setUserMenuOpen(false)}><Settings size={15}/> 共享 AI 模型库 <ExternalLink size={12}/></a>}
                {canAccessAdmin && <a role="menuitem" href="https://qihub.pages.dev/" target="_blank" rel="noopener noreferrer" onClick={()=>setUserMenuOpen(false)}><ExternalLink size={15}/> QiHub 工作台</a>}
                <button type="button" role="menuitem" onClick={() => { cycleTheme(); setUserMenuOpen(false) }}>
                  {mode === 'light' ? <Moon size={15}/> : mode === 'dark' ? <Monitor size={15}/> : <Sun size={15}/>} 切换主题</button>
                <div className="header-account-divider"/>
                <a role="menuitem" href="https://github.com/Qi-i/submission-hub/issues/new?template=bug_report.yml"
                  target="_blank" rel="noopener noreferrer" onClick={() => setUserMenuOpen(false)}>
                  <MessageSquareText size={15}/> 问题反馈 <ExternalLink size={12}/></a>
                <a role="menuitem" href="https://github.com/Qi-i/submission-hub/issues/new?template=feature_request.yml"
                  target="_blank" rel="noopener noreferrer" onClick={() => setUserMenuOpen(false)}>
                  <Lightbulb size={15}/> 功能建议 <ExternalLink size={12}/></a>
                <div className="header-account-divider"/>
                <button type="button" role="menuitem" onClick={() => { setUserMenuOpen(false); if (isDemo) exitDemo(); else void signOut() }}>
                  <LogOut size={15}/> {isDemo ? '返回登录' : '退出登录'}</button>
              </div>, document.body)}
            </div>}
          </div>
        </div>
      </header>

      {uiMode === 'luminous-x' && tab !== 'journals' && tab !== 'mail' && tab !== 'ai' && <LuminousXStatusBar
        modeLabel={TAB_LABELS[tab]}
        subtitle={TAB_SUBTITLES[tab]}
        recordCount={papers.length}
        layoutMode={layoutMode}
        onLayoutModeChange={tab === 'dashboard' ? setLayoutMode : undefined}
        preparationSection={preparationSection}
      />}

      <Suspense fallback={workspaceLoading}>
      {tab === 'preparation' && user && <OnlinePreparationWorkspace userId={user.id} guest={isDemo} section={preparationSection} onSectionChange={setPreparationSection} onOpenJournalCenter={() => changeTab('journals')} onPaperCreated={() => { void loadPapers(); void loadJournalProfiles() }} />}

      {tab === 'journals' && user && <JournalCenterWorkspace userId={user.id} guest={isDemo} onChanged={() => { void loadJournalProfiles() }} />}

      {tab === 'mail' && user && canAccessAdmin && <AcademicMailCenter userId={user.id} />}
      {tab === 'ai' && user && canAccessAdmin && <SharedAiSettingsWorkspace key={user.id} userId={user.id} />}
      </Suspense>

      {paperLoadError && !isDemo && tab === 'dashboard' && createPortal(
        <div className="paper-load-notice dashboard-floating-feedback" role="alert">
          <span>{paperLoadError}</span><button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadPapers()}>重新读取</button>
        </div>, document.body
      )}

      {tab === 'dashboard' && <>
        <div className="metric-grid dashboard-metrics dashboard-intrinsic-metrics">
          {stats.map(status => <MetricCard key={status.key} icon={status.emoji} value={status.count} label={status.label} helper="点击筛选" color={status.color} tone={`${status.color}18`} active={statusFilter === status.key} onClick={() => setStatusFilter(statusFilter === status.key ? 'all' : status.key)} />)}
          <MetricCard icon="📊" value={papers.length} label="总计" helper="全部记录" color="var(--text-primary)" tone="var(--bg-elevated)" active={statusFilter === 'all'} onClick={() => setStatusFilter('all')} />
        </div>
        <ActionCenter papers={papers} onOpen={isDemo ? undefined : openPaperForm} />
        {paperCollection}
      </>}

      <Suspense fallback={workspaceLoading}>
      {tab === 'stats' && <PersonalStats papers={papers} currentUsername={user?.username || ''} authorName={user?.author_name || ''} />}
      {tab === 'admin' && canAccessAdmin && <AdminPanel />}
      </Suspense>

      {editing && <PaperForm paper={editing} allPapers={papers} currentUsername={user?.username || ''} onSave={async data => {
        if (editing === 'new') {
          const { error } = await supabase.from('papers').insert({ ...data, id: crypto.randomUUID(), user_id: user!.id, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } as any)
          if (error) throw error
        } else {
          const opened = editing as unknown as Record<string, unknown>
          const changes = changedPaperFields(opened, data as Record<string, unknown>)
          if (!Object.keys(changes).length) {
            setEditing(null)
            return
          }
          const saveChangedFields = (patch: Record<string, unknown>, observedAt?: string | null) => {
            const query = (supabase.from('papers') as any)
              .update({ ...patch, updated_at: nextPaperUpdatedAt(observedAt) })
              .eq('id', editing.id)
            return (observedAt ? query.eq('updated_at', observedAt) : query.is('updated_at', null))
              .select('id, updated_at')
          }

          const readCurrent = async () => {
            const { data: latest, error } = await (supabase.from('papers') as any)
              .select('*').eq('id', editing.id).maybeSingle()
            if (error) throw error
            if (!latest) throw new Error('此稿件已被删除或无权更新；未覆盖云端数据。')
            return latest as Record<string, unknown>
          }
          // Read once before writing. Legacy clients can change fields without
          // advancing updated_at because production has no timestamp trigger yet.
          const initialLatest = await readCurrent()
          const initialRebase = rebasePaperFields(opened, initialLatest, changes)
          if (initialRebase.conflicts.length) {
            throw new Error('另一设备修改了相同字段：' + initialRebase.conflicts.join('、') +
              '。请核对后重试；当前表单内容仍保留。')
          }
          if (!Object.keys(initialRebase.patch).length) {
            setEditing(null)
            await loadPapers()
            return
          }

          const first = await saveChangedFields(initialRebase.patch, initialLatest.updated_at as string | null)
          if (first.error) throw first.error
          if (!first.data?.length) {
            const latest = await readCurrent()
            const rebased = rebasePaperFields(opened, latest, changes)
            if (rebased.conflicts.length) {
              throw new Error('另一设备修改了相同字段：' + rebased.conflicts.join('、') +
                '。请核对后重试；当前表单内容仍保留。')
            }
            if (Object.keys(rebased.patch).length) {
              const retry = await saveChangedFields(rebased.patch, latest.updated_at as string | null)
              if (retry.error) throw retry.error
              if (!retry.data?.length) {
                throw new Error('保存过程中再次检测到其他设备的编辑，当前表单内容已保留，请重新保存。')
              }
            }
          }
        }
        setEditing(null)
        await Promise.all([loadPapers(), loadJournalProfiles()])
      }} onDelete={async id => {
        if (editing === 'new' || editing.id !== id) return
        if (!confirm('确认删除这条投稿记录？')) return
        const { data: current, error: readError } = await (supabase.from('papers') as any)
          .select('*').eq('id', id).maybeSingle()
        if (readError || !current) {
          alert(readError ? '无法确认云端稿件当前状态，未执行删除。' : '稿件已不存在或无法访问，未执行删除。')
          return
        }
        const changed = changedPaperFields(editing as unknown as Record<string, unknown>, current)
        // The listing normalizes these two display-only values on load.
        delete changed.status
        delete changed.revision_round
        if (current.updated_at !== editing.updated_at || Object.keys(changed).length) {
          alert('稿件已在其他设备发生变化，未执行删除。请重新核对。')
          await loadPapers()
          return
        }
        const { data: deleted, error } = await ((supabase.from('papers') as any)
          .delete().eq('id', id)
          .eq('updated_at', editing.updated_at)
          .select('id'))
        if (error) { alert('删除失败: ' + error.message); return }
        if (!deleted?.length) {
          alert('稿件已在其他设备发生变化，未执行删除。请重新核对。')
          await loadPapers()
          return
        }
        setEditing(null)
        await loadPapers()
      }} onClose={() => setEditing(null)} />}

      {showSettings && <AccountSettingsModal onClose={() => setShowSettings(false)} />}
      <Suspense fallback={workspaceLoading}>{businessAiKind&&user&&canAccessAdmin&&<BusinessAiWorkspace key={user.id+businessAiKind} userId={user.id} initialKind={businessAiKind} memoryHandoff={memoryHandoff} onClose={()=>{setBusinessAiKind(null);const url=new URL(window.location.href);url.searchParams.delete('intake');if(url.hash==='#memory-ai')url.hash='';history.replaceState(history.state,'',url.pathname+url.search+url.hash);requestAnimationFrame(()=>window.dispatchEvent(new Event('submission-hub:source-changed')))}} onCommitted={()=>{void Promise.all([loadPapers(),loadJournalProfiles()])}}/>}</Suspense>
      <Suspense fallback={workspaceLoading}>{ledgerAiOpen&&user&&canAccessAdmin&&<LedgerAiWorkspace key={user.id} userId={user.id} onClose={closeLedgerAi}/>}</Suspense>
    </div>
  )
}
