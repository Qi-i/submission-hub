import { useMemo, useState, type ReactNode } from 'react'
import { BadgeCheck, ExternalLink, RefreshCw, Save, Sparkles, Trash2, X } from 'lucide-react'
import { journalLookupHint, lookupJournalMetadata } from '../lib/journal-lookup'
import {
  lookupAnnualPublicationVolume,
  readJournalPublicMetrics,
  SELF_CITATION_BASIS_OPTIONS,
  writeJournalPublicMetrics,
  type SelfCitationBasis,
} from '../lib/journal-metrics'
import { journalPriorityForStarRating, journalStarRating } from '../lib/journal-display'
import { defaultRankDisplayKeys, rankFieldSuggestions, rankItemsFromValues, readRankDisplayKeys, writeRankDisplayKeys, type JournalRankLookupResult } from '../lib/journal-rank'
import type { ExternalLink as JournalLink, JournalProfile } from '../lib/preparation'
import { INDEXING_OPTIONS, OA_OPTIONS } from '../lib/preparation'
import './JournalCatalogCardTopMeta.css'

interface Props {
  value: JournalProfile | 'new'
  onSave: (data: Partial<JournalProfile> & Pick<JournalProfile, 'name'>) => Promise<void>
  onDelete: (id: string) => Promise<void>
  onClose: () => void
  onLookupRanks?: (publicationName: string) => Promise<JournalRankLookupResult>
}

type RankedJournal = JournalProfile & {
  rank_data?: Record<string, string> | null
  rank_updated_at?: string | null
}

const toList = (value: string) => Array.from(new Set(value.split(/[，,;；、\n]+/).map(item => item.trim()).filter(Boolean)))
const fromList = (value?: string[] | null) => (value || []).join(', ')
const safeUrl = (value?: string | null) => !!value && /^https?:\/\//i.test(value)
const numberOrNull = (value: string) => value.trim() === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null
const integerOrNull = (value: string) => { const parsed = numberOrNull(value); return parsed === null ? null : Math.max(0, Math.round(parsed)) }
const percentageOrNull = (value: string) => { const parsed = numberOrNull(value); return parsed === null ? null : Math.max(0, Math.min(100, parsed)) }

function parseLinks(value: string): JournalLink[] {
  return value.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const [label, ...urlParts] = line.split('|')
    const url = (urlParts.join('|') || label).trim()
    return { label: urlParts.length ? label.trim() : '链接', url }
  }).filter(link => safeUrl(link.url))
}

function formatLinks(links?: JournalLink[] | null) {
  return (links || []).map(link => `${link.label}|${link.url}`).join('\n')
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <div className={`prep-field ${wide ? 'wide' : ''}`}><span>{label}</span>{children}</div>
}

export default function JournalFormEnhanced({ value, onSave, onDelete, onClose, onLookupRanks }: Props) {
  const source = value === 'new' ? null : value as RankedJournal
  const initialMetrics = readJournalPublicMetrics(source?.rank_data)
  const [saving, setSaving] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [rankLookingUp, setRankLookingUp] = useState(false)
  const [metricLookingUp, setMetricLookingUp] = useState(false)
  const [lookupInput, setLookupInput] = useState(source?.issn || source?.eissn || source?.website_url || '')
  const [lookupMessage, setLookupMessage] = useState('')
  const [lookupSource, setLookupSource] = useState('')
  const [rankMessage, setRankMessage] = useState('')
  const [rankMessageError, setRankMessageError] = useState(false)
  const [metricMessage, setMetricMessage] = useState('')
  const [metricMessageError, setMetricMessageError] = useState(false)
  const [rankData, setRankData] = useState<Record<string, string>>(source?.rank_data || {})
  const [rankDisplayKeys, setRankDisplayKeys] = useState<string[] | null>(() => readRankDisplayKeys(source?.rank_data || {}))
  const [rankUpdatedAt, setRankUpdatedAt] = useState(source?.rank_updated_at || '')
  const [name, setName] = useState(source?.name || '')
  const [nameZh, setNameZh] = useState(source?.name_zh || '')
  const [officialAbbreviation, setOfficialAbbreviation] = useState(source?.official_abbreviation || '')
  const [publisher, setPublisher] = useState(source?.publisher || '')
  const [website, setWebsite] = useState(source?.website_url || '')
  const [guide, setGuide] = useState(source?.author_guide_url || '')
  const [submission, setSubmission] = useState(source?.submission_url || '')
  const [thirdParty, setThirdParty] = useState(formatLinks(source?.third_party_links))
  const [issn, setIssn] = useState(source?.issn || '')
  const [eissn, setEissn] = useState(source?.eissn || '')
  const [scope, setScope] = useState(source?.scope || '')
  const [scopeZh, setScopeZh] = useState(source?.scope_zh || '')
  const [tags, setTags] = useState(fromList(source?.subject_tags))
  const [selectionTags, setSelectionTags] = useState(fromList(source?.selection_tags))
  const [indexing, setIndexing] = useState<string[]>(source?.indexing || [])
  const [jcr, setJcr] = useState(source?.jcr_quartile || '')
  const [cas, setCas] = useState(source?.cas_quartile || '')
  const [impactFactor, setImpactFactor] = useState(source?.impact_factor?.toString() || '')
  const [oaType, setOaType] = useState<string>(source?.oa_type || 'unknown')
  const [apc, setApc] = useState(source?.apc_amount?.toString() || '')
  const [currency, setCurrency] = useState(source?.apc_currency || 'USD')
  const [feeNotes, setFeeNotes] = useState(source?.fee_notes || '')
  const [firstDecision, setFirstDecision] = useState(source?.first_decision_days?.toString() || '')
  const [totalReview, setTotalReview] = useState(source?.total_review_days?.toString() || '')
  const [acceptanceRate, setAcceptanceRate] = useState(source?.acceptance_rate?.toString() || '')
  const [annualCount, setAnnualCount] = useState(initialMetrics.annualPublicationCount?.toString() || '')
  const [annualYear, setAnnualYear] = useState(initialMetrics.annualPublicationYear?.toString() || String(new Date().getFullYear() - 1))
  const [annualSource, setAnnualSource] = useState(initialMetrics.annualPublicationSource || '')
  const [selfCitationRate, setSelfCitationRate] = useState(initialMetrics.selfCitationRate?.toString() || '')
  const [selfCitationBasis, setSelfCitationBasis] = useState<SelfCitationBasis>(initialMetrics.selfCitationBasis)
  const [selfCitationSource, setSelfCitationSource] = useState(initialMetrics.selfCitationSource || '')
  const [reviewSource, setReviewSource] = useState(initialMetrics.reviewSource || '')
  const [metricsUpdatedAt, setMetricsUpdatedAt] = useState(initialMetrics.metricsUpdatedAt || '')
  const [risk, setRisk] = useState<string>(source?.risk_level || 'normal')
  const [favorite, setFavorite] = useState(source?.is_favorite ?? true)
  const [starRating, setStarRating] = useState(() => journalStarRating(source))
  const [selectionNotes, setSelectionNotes] = useState(source?.selection_notes || '')
  const [notes, setNotes] = useState(source?.notes || '')

  const hint = useMemo(() => journalLookupHint(lookupInput), [lookupInput])
  const rankItems = useMemo(() => rankItemsFromValues(rankData), [rankData])
  const effectiveRankDisplayKeys = useMemo(() => rankDisplayKeys ?? defaultRankDisplayKeys(rankItems), [rankDisplayKeys, rankItems])
  const busy = saving || lookingUp || rankLookingUp || metricLookingUp

  const toggleRankDisplay = (key: string, checked: boolean) => {
    setRankDisplayKeys(previous => {
      const current = previous ?? defaultRankDisplayKeys(rankItems)
      return checked ? Array.from(new Set([...current, key])) : current.filter(item => item !== key)
    })
  }

  const lookup = async () => {
    if (!lookupInput.trim() || lookingUp) return
    setLookingUp(true)
    setLookupMessage('')
    setLookupSource('')
    try {
      const result = await lookupJournalMetadata(lookupInput)
      if (result.name) setName(result.name)
      const alternateName = result.alternateName || result.nameZh
      if (alternateName && alternateName !== result.name) setNameZh(alternateName)
      if (result.officialAbbreviation) setOfficialAbbreviation(result.officialAbbreviation)
      if (result.publisher) setPublisher(result.publisher)
      if (result.issn) setIssn(result.issn)
      if (result.eissn) setEissn(result.eissn)
      if (result.websiteUrl) setWebsite(result.websiteUrl)
      setLookupMessage(result.note)
      setLookupSource(result.sourceUrl)
      if (safeUrl(result.sourceUrl)) {
        const sourceLink = `${result.sourceLabel}|${result.sourceUrl}`
        setThirdParty(previous => previous.includes(result.sourceUrl) ? previous : [previous, sourceLink].filter(Boolean).join('\n'))
      }
    } catch (error) {
      setLookupMessage(error instanceof Error ? error.message : '自动识别失败，请手动填写。')
    } finally {
      setLookingUp(false)
    }
  }

  const lookupRanks = async () => {
    if (!onLookupRanks || rankLookingUp) return
    if (!name.trim() && !nameZh.trim()) {
      setRankMessageError(true)
      setRankMessage('请先填写期刊名称。')
      return
    }

    setRankLookingUp(true)
    setRankMessage('')
    setRankMessageError(false)
    try {
      let result: JournalRankLookupResult
      try { result = await onLookupRanks((name.trim() || nameZh.trim())) } catch (error) {
        if (!nameZh.trim() || nameZh.trim() === name.trim()) throw error
        result = await onLookupRanks(nameZh.trim())
      }
      const suggestions = rankFieldSuggestions(result.values)
      setRankData(previous => ({
        ...Object.fromEntries(Object.entries(previous).filter(([key]) => key.startsWith('metric_') || key.startsWith('ui_'))),
        ...result.values,
      }))
      setRankUpdatedAt(result.fetchedAt)
      if (suggestions.jcr) setJcr(suggestions.jcr)
      if (suggestions.cas) setCas(suggestions.cas)
      if (suggestions.impactFactor) setImpactFactor(suggestions.impactFactor)
      if (suggestions.indexing.length) setIndexing(previous => Array.from(new Set([...previous, ...suggestions.indexing])))
      if (suggestions.risk) setRisk(suggestions.risk)
      setRankMessage(`${result.cached ? '已读取缓存' : '查询完成'}：获取 ${result.items.length} 项等级信息，已更新当前表单；请点击“保存期刊”。`)
    } catch (error) {
      setRankMessageError(true)
      setRankMessage(error instanceof Error ? error.message : '期刊等级查询失败，请稍后再试。')
    } finally {
      setRankLookingUp(false)
    }
  }

  const lookupPublicMetrics = async () => {
    if (metricLookingUp) return
    setMetricLookingUp(true)
    setMetricMessage('')
    setMetricMessageError(false)
    try {
      const result = await lookupAnnualPublicationVolume({ issn, eissn, year: integerOrNull(annualYear) })
      setAnnualCount(String(result.annualPublicationCount))
      setAnnualYear(String(result.annualPublicationYear))
      setAnnualSource(result.annualPublicationSource)
      setMetricsUpdatedAt(result.metricsUpdatedAt)
      setMetricMessage(`已获取 ${result.annualPublicationYear} 年 Crossref DOI 记录 ${result.annualPublicationCount} 条。该值是公开索引统计，不等同于出版社公布的全部发文量。`)
    } catch (error) {
      setMetricMessageError(true)
      setMetricMessage(error instanceof Error ? error.message : '公开年发文量获取失败，请稍后重试。')
    } finally {
      setMetricLookingUp(false)
    }
  }

  const save = async () => {
    if ((!name.trim() && !nameZh.trim()) || saving) {
      if (!name.trim() && !nameZh.trim()) alert('请填写期刊名称。')
      return
    }

    const invalidUrl = [website, guide, submission, annualSource, selfCitationSource, reviewSource].find(item => item.trim() && !safeUrl(item.trim()))
    if (invalidUrl) {
      alert('官网、投稿入口及指标来源必须填写完整的 http:// 或 https:// 地址。')
      return
    }

    setSaving(true)
    try {
      const rankDataWithDisplay = writeRankDisplayKeys(rankData, rankDisplayKeys)
      const publicMetricsRankData = writeJournalPublicMetrics(rankDataWithDisplay, {
        annualPublicationCount: integerOrNull(annualCount),
        annualPublicationYear: integerOrNull(annualYear),
        annualPublicationSource: annualSource.trim() || null,
        selfCitationRate: percentageOrNull(selfCitationRate),
        selfCitationBasis,
        selfCitationSource: selfCitationSource.trim() || null,
        reviewSource: reviewSource.trim() || null,
        metricsUpdatedAt: metricsUpdatedAt || new Date().toISOString(),
      })
      const rankDataWithUi = { ...publicMetricsRankData, ui_star_rating: String(starRating) }
      const payload = {
        ...(source || {}), name: name.trim() || nameZh.trim(), name_zh: nameZh.trim() && nameZh.trim() !== (name.trim() || nameZh.trim()) ? nameZh.trim() : null,
        official_abbreviation: officialAbbreviation.trim() || null, publisher: publisher.trim() || null,
        website_url: website.trim() || null, author_guide_url: guide.trim() || null,
        submission_url: submission.trim() || null, third_party_links: parseLinks(thirdParty),
        issn: issn.trim() || null, eissn: eissn.trim() || null, scope: scope.trim() || null,
        scope_zh: scopeZh.trim() || null, subject_tags: toList(tags), selection_tags: toList(selectionTags),
        indexing, jcr_quartile: jcr.trim() || null, cas_quartile: cas.trim() || null,
        impact_factor: numberOrNull(impactFactor), oa_type: oaType as JournalProfile['oa_type'],
        apc_amount: numberOrNull(apc), apc_currency: currency.trim().toUpperCase() || 'USD',
        fee_notes: feeNotes.trim() || null, first_decision_days: integerOrNull(firstDecision),
        total_review_days: integerOrNull(totalReview), acceptance_rate: percentageOrNull(acceptanceRate),
        risk_level: risk as JournalProfile['risk_level'], is_favorite: favorite,
        priority: journalPriorityForStarRating(starRating), selection_notes: selectionNotes.trim() || null,
        notes: notes.trim() || null,
        rank_data: rankDataWithUi, rank_updated_at: rankUpdatedAt || null,
      }
      await onSave(payload as any)
      onClose()
    } catch (error) {
      console.error('Save journal failed:', error)
      alert(error instanceof Error ? `期刊档案保存失败：${error.message}` : '期刊档案保存失败。')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!source || !confirm('确认删除该期刊档案？')) return
    setSaving(true)
    try { await onDelete(source.id); onClose() }
    catch (error) { alert(error instanceof Error ? `删除失败：${error.message}` : '删除失败。') }
    finally { setSaving(false) }
  }

  return <div className="modal-overlay" onClick={() => !busy && onClose()}>
    <div className="modal prep-modal journal-form-modal" role="dialog" aria-modal="true" aria-labelledby="journal-form-title" onClick={event => event.stopPropagation()}>
      <div className="prep-modal-head journal-modal-head">
        <div><span className="journal-modal-kicker">JOURNAL LIBRARY</span><h3 id="journal-form-title">{source ? '编辑期刊档案' : '收藏期刊'}</h3><p>先识别基础信息，再记录真正影响投稿决策的分区、费用、公开指标与周期来源。</p></div>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} disabled={busy} aria-label="关闭期刊档案"><X size={18} /></button>
      </div>

      <div className="prep-modal-body">
        <section className="journal-lookup-panel">
          <div className="journal-lookup-icon"><Sparkles size={20} /></div>
          <div className="journal-lookup-copy"><strong>快速识别期刊</strong><span>粘贴任意一篇论文 DOI、doi.org 链接、ISSN 或期刊官网</span></div>
          <div className="journal-lookup-control"><input className="input" value={lookupInput} onChange={event => setLookupInput(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void lookup() } }} placeholder="例如 10.1002/esp.70113 或 1365-3091" /><button type="button" className="btn btn-primary" onClick={() => void lookup()} disabled={lookingUp || !lookupInput.trim()}>{lookingUp ? <RefreshCw size={15} className="spin" /> : <Sparkles size={15} />} {lookingUp ? '识别中' : '自动填充'}</button></div>
          <small className="journal-lookup-hint" aria-live="polite">{lookupMessage || hint}</small>
          {lookupSource && safeUrl(lookupSource) && <a className="journal-lookup-source" href={lookupSource} target="_blank" rel="noopener noreferrer">查看数据来源 <ExternalLink size={11} /></a>}
        </section>

        <section className="journal-form-section identity journal-identity-localized"><div className="journal-form-section-head"><b>基础身份</b><span>使用期刊原名，另一语言名称选填</span></div>
          <div className="prep-form-grid two"><Field label="期刊原名（中文或英文）" wide><input className="input" value={name} onChange={event => setName(event.target.value)} autoFocus={!source} maxLength={200} /></Field><Field label="另一语言名称（选填）"><input className="input" value={nameZh} onChange={event => setNameZh(event.target.value)} maxLength={200} placeholder="用于中文检索与快速辨认" /></Field><Field label="缩写"><input className="input" value={officialAbbreviation} onChange={event => setOfficialAbbreviation(event.target.value)} maxLength={80} placeholder="以期刊官网或数据库为准" /></Field></div>
          <div className="prep-form-grid three"><Field label="出版社"><input className="input" value={publisher} onChange={event => setPublisher(event.target.value)} /></Field><Field label="投稿星级"><div className="journal-star-rating-control" role="radiogroup" aria-label="投稿星级">{[1, 2, 3, 4, 5].map(value => <button key={value} type="button" className={value <= starRating ? 'active' : ''} aria-label={`${value} 星`} aria-pressed={value === starRating} title={`设为 ${value} 星`} onClick={() => setStarRating(value)}>★</button>)}<span>{starRating}/5</span></div></Field><Field label="选刊标签"><input className="input" value={selectionTags} onChange={event => setSelectionTags(event.target.value)} placeholder="主投, 备选, 审稿快, 岩土工程" /></Field></div>
          <div className="prep-form-grid four"><Field label="ISSN"><input className="input" value={issn} onChange={event => setIssn(event.target.value)} /></Field><Field label="EISSN"><input className="input" value={eissn} onChange={event => setEissn(event.target.value)} /></Field><Field label="JCR 分区"><input className="input" value={jcr} onChange={event => setJcr(event.target.value)} placeholder="Q1" /></Field><Field label="中科院分区"><input className="input" value={cas} onChange={event => setCas(event.target.value)} placeholder="一区" /></Field></div>
        </section>

        <section className="journal-form-section links"><div className="journal-form-section-head"><b>投稿入口</b><span>卡片底部直接打开</span></div><div className="prep-form-grid three"><Field label="期刊官网"><input className="input" value={website} onChange={event => setWebsite(event.target.value)} placeholder="https://..." /></Field><Field label="作者指南"><input className="input" value={guide} onChange={event => setGuide(event.target.value)} placeholder="https://..." /></Field><Field label="投稿系统"><input className="input" value={submission} onChange={event => setSubmission(event.target.value)} placeholder="https://..." /></Field></div></section>

        <section className="journal-rank-panel">
          <div className="journal-rank-head"><div><BadgeCheck size={17} /><span><strong>期刊等级记录</strong><small>{onLookupRanks ? '查询国内外收录、分区和影响因子；保存后生效' : '请按已核实数据填写'}</small></span></div>{onLookupRanks && <button type="button" className="btn btn-rank btn-sm" onClick={() => void lookupRanks()} disabled={rankLookingUp || (!name.trim() && !nameZh.trim())}>{rankLookingUp ? <RefreshCw size={13} className="spin" /> : <RefreshCw size={13} />} {rankItems.length ? '刷新等级' : '查询等级'}</button>}</div>
          {rankItems.length > 0 ? <>
            <div className="journal-rank-chips">{rankItems.slice(0, 18).map(item => <span key={item.key} data-group={item.group}><b>{item.label}</b>{item.value}</span>)}</div>
            <div className="journal-rank-display-control">
              <div className="journal-rank-display-head"><span><b>卡片外显</b><small>默认隐藏“中科院基础版”和“中科院升级版小类”</small></span><button type="button" className="btn btn-ghost btn-sm" onClick={() => setRankDisplayKeys(null)}>恢复默认</button></div>
              <div className="journal-rank-display-options">{rankItems.map(item => <label key={item.key} className={effectiveRankDisplayKeys.includes(item.key) ? 'selected' : ''}><input type="checkbox" checked={effectiveRankDisplayKeys.includes(item.key)} onChange={event => toggleRankDisplay(item.key, event.target.checked)} /><span><b>{item.label}</b>{item.value}</span></label>)}</div>
            </div>
          </> : <div className="journal-rank-empty">暂无等级记录，可查询或手动填写。</div>}
          {rankMessage && <small className={`journal-rank-time ${rankMessageError ? 'danger' : ''}`} role="status" aria-live="polite">{rankMessage}</small>}
          {rankUpdatedAt && <small className="journal-rank-time">更新时间：{new Date(rankUpdatedAt).toLocaleString()}</small>}
        </section>

        <section className="journal-form-section decision"><div className="journal-form-section-head"><b>投稿决策</b><span>费用和审稿周期需要人工核对</span></div>
          <div className="prep-form-grid four"><Field label="影响因子"><input type="number" step="0.001" min="0" className="input" value={impactFactor} onChange={event => setImpactFactor(event.target.value)} /></Field><Field label="开放获取"><select className="select" value={oaType} onChange={event => setOaType(event.target.value)}>{OA_OPTIONS.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</select></Field><Field label="OA 路径 APC"><input type="number" min="0" className="input" value={apc} onChange={event => setApc(event.target.value)} /></Field><Field label="币种"><input className="input" value={currency} onChange={event => setCurrency(event.target.value)} maxLength={8} /></Field></div>
          {oaType === 'hybrid' && <div className="journal-hybrid-note"><b>混合 OA 双路径：</b>订阅发表按“无 APC”展示；选择开放获取时才显示上方 APC。版面费、彩图费等其它费用请写入费用备注。</div>}
          <div className="prep-form-grid three"><Field label="首轮决定（天）"><input type="number" min="0" step="1" className="input" value={firstDecision} onChange={event => setFirstDecision(event.target.value)} /></Field><Field label="总审稿周期（天）"><input type="number" min="0" step="1" className="input" value={totalReview} onChange={event => setTotalReview(event.target.value)} /></Field><Field label="接收率（%）"><input type="number" min="0" max="100" step="0.1" className="input" value={acceptanceRate} onChange={event => setAcceptanceRate(event.target.value)} /></Field></div>
          <Field label="收录情况" wide><div className="prep-check-row">{INDEXING_OPTIONS.map(option => <label key={option}><input type="checkbox" checked={indexing.includes(option)} onChange={event => setIndexing(previous => event.target.checked ? Array.from(new Set([...previous, option])) : previous.filter(item => item !== option))} /> {option}</label>)}</div></Field>
        </section>

        <section className="journal-form-section public-metrics">
          <div className="journal-form-section-head"><b>公开指标与来源</b><span>发文量可自动获取；自引率和审稿周期须保留口径与来源</span><button type="button" className="btn btn-ghost btn-sm" onClick={() => void lookupPublicMetrics()} disabled={metricLookingUp || (!issn.trim() && !eissn.trim())}>{metricLookingUp ? <RefreshCw size={13} className="spin" /> : <RefreshCw size={13} />} 获取年发文量</button></div>
          <div className="prep-form-grid four"><Field label="统计年份"><input type="number" min="1900" max={new Date().getFullYear()} className="input" value={annualYear} onChange={event => setAnnualYear(event.target.value)} /></Field><Field label="年发文量（篇）"><input type="number" min="0" step="1" className="input" value={annualCount} onChange={event => setAnnualCount(event.target.value)} /></Field><Field label="期刊自引率（%）"><input type="number" min="0" max="100" step="0.01" className="input" value={selfCitationRate} onChange={event => setSelfCitationRate(event.target.value)} /></Field><Field label="自引率口径"><select className="select" value={selfCitationBasis} onChange={event => setSelfCitationBasis(event.target.value as SelfCitationBasis)}>{SELF_CITATION_BASIS_OPTIONS.map(option => <option key={option.key} value={option.key}>{option.label}</option>)}</select></Field></div>
          <div className="prep-form-grid three"><Field label="年发文量来源"><input className="input" value={annualSource} onChange={event => setAnnualSource(event.target.value)} placeholder="https://api.crossref.org/..." /></Field><Field label="自引率来源"><input className="input" value={selfCitationSource} onChange={event => setSelfCitationSource(event.target.value)} placeholder="JCR / Scopus / 估算说明链接" /></Field><Field label="审稿周期来源"><input className="input" value={reviewSource} onChange={event => setReviewSource(event.target.value)} placeholder="出版社或第三方统计页面" /></Field></div>
          {metricMessage && <small className={`journal-metric-message ${metricMessageError ? 'danger' : ''}`} role="status" aria-live="polite">{metricMessage}</small>}
          <div className="journal-metric-caveat">公开年发文量按 Crossref 中该 ISSN、指定年份的 journal-article DOI 记录数统计；自引率不从无授权来源伪造，正式值需从 JCR/Scopus 核对，开放数据计算值必须标记为“估算”。{metricsUpdatedAt && ` 最近更新：${new Date(metricsUpdatedAt).toLocaleString()}`}</div>
        </section>

        <section className="journal-form-section notes selection-profile"><div className="journal-form-section-head"><b>选刊信息与简介</b><span>保留原文、中文翻译与个人判断，便于检索和横向比较</span></div>
          <div className="prep-form-grid two"><Field label="研究领域标签"><input className="input" value={tags} onChange={event => setTags(event.target.value)} placeholder="地质灾害, 滑坡, 岩土工程, 遥感" /></Field><Field label="风险状态"><select className="select" value={risk} onChange={event => setRisk(event.target.value)}><option value="normal">正常</option><option value="watch">关注</option><option value="warning">预警 / 谨慎</option></select></Field></div>
          <Field label="期刊简介（原文）" wide><textarea className="textarea journal-scope-source" value={scope} onChange={event => setScope(event.target.value)} placeholder="粘贴官网 Aims & Scope 或自行概括" /></Field>
          <Field label="另一语言简介（选填）" wide><textarea className="textarea journal-scope-translation" value={scopeZh} onChange={event => setScopeZh(event.target.value)} placeholder="概括收稿范围、偏好方法、常见研究对象及不适合方向" /></Field>
          <Field label="选刊备注" wide><textarea className="textarea journal-selection-notes" value={selectionNotes} onChange={event => setSelectionNotes(event.target.value)} placeholder="例如：主投；偏工程地质；接收机器学习但需机理讨论；不适合纯遥感分类" /></Field>
          <Field label="第三方介绍与数据来源" wide><textarea className="textarea" value={thirdParty} onChange={event => setThirdParty(event.target.value)} placeholder={'每行：LetPub|https://...\nCrossref|https://...'} /></Field>
          <div className="prep-form-grid two"><Field label="费用与开放获取备注"><textarea className="textarea" value={feeNotes} onChange={event => setFeeNotes(event.target.value)} /></Field><Field label="其它备注"><textarea className="textarea" value={notes} onChange={event => setNotes(event.target.value)} /></Field></div>
          <label className="prep-switch"><input type="checkbox" checked={favorite} onChange={event => setFavorite(event.target.checked)} /><span>加入收藏期刊</span></label>
        </section>
      </div>

      <div className="prep-modal-footer">{source ? <button type="button" className="btn btn-danger btn-sm" onClick={() => void remove()} disabled={busy}><Trash2 size={14} /> 删除</button> : <span />}<div><button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>取消</button><button type="button" className="btn btn-primary" onClick={() => void save()} disabled={busy}><Save size={14} /> {saving ? '保存中...' : '保存期刊'}</button></div></div>
    </div>
  </div>
}
