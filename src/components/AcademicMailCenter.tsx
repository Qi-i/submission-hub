import {mailProblem, activeMailLease} from '../../supabase/functions/_shared/mail-recovery.mjs'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as PtrEvent, type KeyboardEvent as KeyEvent } from 'react'
import { supabase } from '../lib/supabase'
import {
  AlertCircle, Archive, ArrowLeft, Check, ChevronRight, Clock3,
  FileText, Inbox, Link2, Mail, MailCheck, Plus, RefreshCw, Search, Settings2,
  ShieldCheck, Sparkles, KeyRound, Copy, ExternalLink, CheckCircle2, Folder, Tag, Languages, StickyNote, Trash2, X
} from 'lucide-react'
import MailPersonalization, {DEFAULT_MAIL_VIEWS,MAIL_VIEW_KINDS,type MailViewKind,type MailSettings} from './MailPersonalization'
import MailToast, {type MailToastKind} from './MailToast'
import {sameRoutingValue} from './mailAiRouting'
import './AcademicMailCenter.css'
import './mail-workspace.css'
import './MailSettingsCompact.css'
import {readableMailText,readableMailView,stripMailDisplayArtifacts} from '../lib/mail-visible'
import {messageSourceUrl,webmailHome} from '../lib/mail-source-link'
import {mailAccountShortcuts,accountBrandSymbol,accountBrandImage} from '../lib/mail-account-shortcuts'
import MailStructuredDocument,{parseSemanticMailDocument,semanticMailText,safeMappedMailText,type SemanticMailDocument} from './MailStructuredDocument'
import {sensitiveMail,isChineseMail,modelMailText,mailLinkParts,safeMailUrl} from '../../supabase/functions/_shared/mail-readable.mjs'

type Account = {
  id: string
  address: string
  display_name: string
  provider: string
  enabled: boolean
  last_sync_at: string | null
  last_error: string | null
  cloud_state: string
  imap_host: string | null
  smtp_host: string | null
  imap_port: number; smtp_port: number; imap_security: string; smtp_security: string
  imap_username: string | null; smtp_username: string | null
  last_checked_at: string | null
  consecutive_failures: number
  next_attempt_at: string | null
  last_processed: number
  last_scanned_folders: number
  smtp_has_separate_key: boolean
  oauth_client_id: string | null
  oauth_identity: string | null
  auth_kind: string
  short_label: string
  logo_symbol: string
  logo_url: string | null
}
type Message = {
  id: string
  account_id: string
  subject: string
  sender_name: string | null
  sender_address: string | null
  received_at: string | null
  first_folder: string
  last_folder: string
  body_text?: string
  snippet: string
  storage_tier: 'full'|'text'|'index'
  category: string
  importance: number
  deadline: string | null
  paper_id: string | null
  review_response: string | null
  archived_locally: boolean
  cloud_archive_path: string | null
  extraction: Record<string, unknown> | null
  ai_category: string | null
  ai_summary: string | null
  ai_tags: string[] | null
  ai_action: string | null
  ai_priority: number | null
  ai_state: string
  user_note: string
  user_labels: string[]
  virtual_folder_id: string | null
  internet_message_id?: string | null
}
type MailFolder = {id:string; name:string; color:string; sort_order:number}
type MailLabel = {id:string; name:string; color:string}
type MailTranslation = {translated_text:string; source_hash:string; model_name:string; redacted?:boolean; unchangedLanguage?:"zh"|"en";document_hash?:string;translation_map?:unknown}
type AccountProgress = {account_id:string;archived_count:number;full_count:number;text_count:number;index_count:number;scanned_folders:number;backfill_pending:number;history_complete:boolean;last_added_at:string|null;last_added_count:number}
type Paper = { id: string; title: string; journal: string | null; manuscript_no: string | null }
type Scope = MailViewKind
type Workspace = 'inbox' | 'accounts' | 'personalize'
type CountSummary = { all: number; review: number; pending: number; important: number; spam: number; submission: number }
const PAGE_SIZE = 40
const categories: Record<string, string> = {
  review_invite: '审稿邀请', submission_update: '投稿进展', editorial: '编辑往来',
  suspicious: '疑似风险', other: '其他',
}
const categoryTones: Record<string,string> = { review_invite: 'important', submission_update: 'accent', editorial: 'source', suspicious: 'warning' }
const responseLabels: Record<string,string> = {
  pending: '待答复', accepted: '已接受', declined: '已拒绝', completed: '已完成',
}
const folderColors=['#4F83E9','#9B75D9','#36A897','#E6A465','#E37A91']
function AccountLogo({account,imageOnly=false}:{account?:Account|null;imageOnly?:boolean}){
 const label=account?accountBrandSymbol(account):'@',url=accountBrandImage(account?.logo_url)
 const [failedUrl,setFailedUrl]=useState<string|null>(null)
 if(imageOnly&&(!url||failedUrl===url))return null
 return <span className="am-local-logo" title={account?.short_label||account?.display_name||''} data-long={Array.from(label).length>4||undefined}>{url&&failedUrl!==url?<img src={url} alt={label} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={()=>setFailedUrl(url)}/>:label}</span>
}
function MailText({parts}:{parts:ReturnType<typeof mailLinkParts>}){
 return <>{parts.map((p,i)=>p.href?<a key={i} href={p.href} target="_blank" rel="noopener noreferrer nofollow">{p.text} ↗</a>:<span key={i}>{p.text}</span>)}</>
}
function MailDocument({blocks}:{blocks:ReturnType<typeof readableMailView>['blocks']}){
 return <div className="am-document-body">{blocks.map((b,i)=>b.kind==='heading'?<h4 key={i}><MailText parts={mailLinkParts(b.text)}/></h4>:b.kind==='list'?<div className="am-document-listitem" key={i}><MailText parts={mailLinkParts(b.text)}/></div>:<p key={i}><MailText parts={mailLinkParts(b.text)}/></p>)}</div>
}
function initialRatio(key:string,fallback:number){
 try{const value=Number(window.localStorage.getItem(key));return value>=.25&&value<=.7?value:fallback}catch{return fallback}
}
const logoLabel=(a:Account)=>a.short_label?.trim()||a.display_name?.trim()||a.address.split('@')[0]
const providerLabels: Record<string,string> = {
  other: '自定义 IMAP / SMTP',
  coremail: 'Coremail', qq: 'QQ 邮箱', '126': '126 邮箱',
  gmail: 'Gmail', outlook: 'Outlook',
}
const niceDate = (date?: string | null) => date
  ? new Date(date).toLocaleString('zh-CN', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  : '尚无记录'
const shortDate = (date?: string | null) => date ? new Date(date).toLocaleDateString('zh-CN') : '未知日期'
const isSpam = (message: Message) => /spam|junk|垃圾/i.test(message.first_folder + ' ' + message.last_folder)
const isSupported = (account: Account) => ['coremail','qq','126','gmail','other'].includes(account.provider)
const describeStatus = (account: Account) => {
  if (!account.enabled) return '已暂停'
  if (activeMailLease(account)) return '检查中'
  if (account.cloud_state==='ready' && account.next_attempt_at && account.last_error) return '等待重试'
  if (account.provider==='outlook')return account.cloud_state==='ready'?'Graph 已连接':account.cloud_state==='error'?'Graph 连接异常':account.last_sync_at?'ChatGPT 手动归档':'等待 Microsoft 授权'
  if (!isSupported(account)) return '需要 OAuth2 授权'
  if (account.cloud_state === 'error') return account.last_sync_at?'同步中断':'连接待排查'
  if (account.cloud_state === 'ready') return '自动采集中'
  return '待配置'
}
const folderQuery = 'first_folder.ilike.%junk%,first_folder.ilike.%spam%,first_folder.ilike.%垃圾%,last_folder.ilike.%junk%,last_folder.ilike.%spam%,last_folder.ilike.%垃圾%'
export default function AcademicMailCenter({userId}: {userId: string}) {
  const [workspace, setWorkspace] = useState<Workspace>(()=>new URLSearchParams(window.location.search).get('view')==='ai-settings'?'personalize':'inbox')
  const [pref,setPref] = useState<MailSettings|null>(null)
  const prefSaveScope=useRef(userId),prefSaveSequence=useRef(0),prefSaveLock=useRef<string|null>(null)
  prefSaveScope.current=userId
  useEffect(()=>()=>{prefSaveSequence.current++},[userId])
  const [accountSnapshot,setAccountSnapshot]=useState<{owner:string;rows:Account[]}>({owner:userId,rows:[]})
  const accounts=useMemo(()=>accountSnapshot.owner===userId?accountSnapshot.rows:[],[accountSnapshot,userId])
  const [accountProgress,setAccountProgress]=useState<Record<string,AccountProgress>>({})
  const [folders,setFolders] = useState<MailFolder[]>([])
  const [labels,setLabels] = useState<MailLabel[]>([])
  const [folderFilter,setFolderFilter] = useState('all')
  const [typeFilter,setTypeFilter]=useState<string[]>([])
  const [hideNoise,setHideNoise]=useState(()=>{try{return window.localStorage.getItem('am-hide-noise-'+userId)!=='false'}catch{return true}})
  const [listRatio,setListRatio]=useState(()=>initialRatio('am-list-ratio-'+userId,.39))
  const [translationRatio,setTranslationRatio]=useState(()=>initialRatio('am-translation-ratio-'+userId,.5))
  const outerRef=useRef<HTMLElement|null>(null),innerRef=useRef<HTMLDivElement|null>(null)
  const dragTarget=useRef<'outer'|'inner'|null>(null)
  const [labelFilter,setLabelFilter] = useState('all')
  const [folderNew,setFolderNew] = useState('')
  const [labelNew,setLabelNew] = useState('')
  const [manageCollections,setManageCollections] = useState(false)
  const [noteDraft,setNoteDraft] = useState('')
  const [translation,setTranslation] = useState<MailTranslation|null>(null)
  const [translationLang,setTranslationLang] = useState<'zh'|'en'>('zh')
  const [translationVisible,setTranslationVisible] = useState(false)
  const [translationLoading,setTranslationLoading] = useState(false)
  const [translationProgress,setTranslationProgress] = useState<{done:number;total:number}|null>(null)
  const translationJob=useRef(0)
  const translationInFlight=useRef<string|null>(null),translationResult=useRef<string|null>(null)
  const manualComparison=useRef<string|null>(null),autoAttempts=useRef(new Set<string>())
  const [translationError,setTranslationError]=useState('')
  const [plainTranslateAvailable,setPlainTranslateAvailable]=useState(false)
  const [translationStatus,setTranslationStatus]=useState<'retry_required'|'needs_review'|'pending'|'continue'|null>(null)
  const [plainRecovery,setPlainRecovery]=useState<{chunk:number,useOriginal:boolean}|null>(null)
  const [brandReceipt,setBrandReceipt]=useState('')
  const brandLock=useRef<string|null>(null)
  const [brandShort,setBrandShort] = useState('')
  const [brandSymbol,setBrandSymbol] = useState('')
  const [brandUrl,setBrandUrl] = useState('')
  const [oauthClientId,setOauthClientId] = useState('')
  const [oauthPanelId,setOauthPanelId] = useState<string|null>(null)
  const [oauth,setOauth] = useState<{accountId:string;userCode:string;interval:number;
    expiresAt:number;verificationUri:string;waiting:boolean}|null>(null)
  const [papers, setPapers] = useState<Paper[]>([])
  const [messages, setMessages] = useState<Message[]>([])
  const [counts, setCounts] = useState<CountSummary>({all:0,review:0,pending:0,important:0,spam:0,submission:0})
  const [scope, setScope] = useState<Scope>('all')
  const [accountFilter, setAccountFilter] = useState('all')
  useEffect(()=>setAccountFilter('all'),[userId])
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [active, setActive] = useState<Message | null>(null)
  const selected=active?.id??null
  const [activeBody, setActiveBody] = useState('')
  const [bodyReady,setBodyReady]=useState<{owner:string,id:string}|null>(null)
  const [fullOriginal,setFullOriginal]=useState<{id:string,view:ReturnType<typeof readableMailView>,document?:SemanticMailDocument,documentHash?:string}|null>(null)
  const fullFetchInFlight=useRef<number|null>(null)
  const [fullLoading,setFullLoading]=useState(false)
  const fullJob=useRef(0)
  const [bodyLoading, setBodyLoading] = useState(false)
  const [mobileDetail, setMobileDetail] = useState(false)
  const [moreFilters, setMoreFilters]=useState(false)
  const [translationOnly,setTranslationOnly]=useState(false)
  const [readerFocus, setReaderFocus] = useState(false)
  const readerRef = useRef<HTMLElement | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing,setRefreshing]=useState(false)
  const refreshLock=useRef(false), syncLock=useRef(false), activeOwner=useRef(userId)
  activeOwner.current=userId
  const [refreshResult,setRefreshResult]=useState('')
  const [syncReceipt,setSyncReceipt]=useState<Record<string,string>>({})
  useEffect(()=>{setRefreshResult('');setSyncReceipt({})},[userId])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [warning, setWarning] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [newAddress, setNewAddress] = useState('')
  const [newProvider, setNewProvider] = useState('coremail')
  const [setupId, setSetupId] = useState<string | null>(null)
  const [detailAccountId,setDetailAccountId] = useState<string|null>(null)
  useEffect(()=>{setDetailAccountId(null);setSetupId(null);setOauthPanelId(null);setBrandShort('');setBrandSymbol('');setBrandUrl('');setBrandReceipt('')},[userId])
  const [imapHost, setImapHost] = useState('')
  const [appPassword, setAppPassword] = useState('')
  const [smtpHost,setSmtpHost] = useState('')
  const [smtpPassword,setSmtpPassword] = useState('')
  const [smtpUseImapCredential,setSmtpUseImapCredential] = useState(true)
  const [imapPort,setImapPort] = useState(993)
  const [smtpPort,setSmtpPort] = useState(465)
  const [imapSecurity,setImapSecurity] = useState('ssl')
  const [smtpSecurity,setSmtpSecurity] = useState('ssl')
  const [imapUsername,setImapUsername] = useState('')
  const [smtpUsername,setSmtpUsername] = useState('')
  const [suggestions,setSuggestions] = useState<{type:'imap'|'smtp';host:string;port:number;security:string;source:string}[]>([])
  const [connectionResults,setConnectionResults] = useState<Record<string,{ok:boolean;message:string}>>({})
  const [showCompose,setShowCompose] = useState(false)
  const [composeAccount,setComposeAccount] = useState('')
  const [composeTo,setComposeTo] = useState('')
  const [composeSubject,setComposeSubject] = useState('')
  const [composeBody,setComposeBody] = useState('')
  const [composeFiles,setComposeFiles] = useState<File[]>([])
  const [replyId,setReplyId] = useState('')
  const listSequence = useRef(0)
  // Concurrent refreshes (return-to-tab, INSERT event and manual action)
  // must not let an older account/folder snapshot replace a newer one.
  const metadataSequence = useRef(0)
  useEffect(()=>{try{window.localStorage.setItem('am-hide-noise-'+userId,String(hideNoise))}catch{}},[hideNoise,userId])
  useEffect(()=>{try{window.localStorage.setItem('am-list-ratio-'+userId,String(listRatio))}catch{}},[listRatio,userId])
  useEffect(()=>{try{window.localStorage.setItem('am-translation-ratio-'+userId,String(translationRatio))}catch{}},[translationRatio,userId])
  const toggleType=(id:string)=>{
    const all=['unfiled',...folders.map(f=>f.id)]
    setTypeFilter(v=>{const old=v.length?v:all;const next=old.includes(id)?old.filter(x=>x!==id):[...old,id];return next.length===all.length?[]:next})
  }
  const setRatioFromPointer=(which:'outer'|'inner',x:number)=>{
    const r=(which==='outer'?outerRef.current:innerRef.current)?.getBoundingClientRect()
    if(!r?.width)return
    const minLeft=which==='outer'?260:170,minRight=which==='outer'?290:170
    const low=Math.max(.25,minLeft/r.width),high=Math.min(.7,1-minRight/r.width)
    if(low>high)return
    const ratio=Math.max(low,Math.min(high,(x-r.left)/r.width))
    if(which==='outer')setListRatio(ratio);else setTranslationRatio(ratio)
  }
  const pointerStart=(which:'outer'|'inner',e:PtrEvent<HTMLDivElement>)=>{
    if(e.button!==0)return
    dragTarget.current=which;e.currentTarget.setPointerCapture(e.pointerId)
    setRatioFromPointer(which,e.clientX);e.preventDefault()
  }
  const pointerMove=(which:'outer'|'inner',e:PtrEvent<HTMLDivElement>)=>{if(dragTarget.current===which)setRatioFromPointer(which,e.clientX)}
  const pointerStop=(e:PtrEvent<HTMLDivElement>)=>{
    dragTarget.current=null
    if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const dividerKey=(which:'outer'|'inner',e:KeyEvent<HTMLDivElement>)=>{
    if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return
    e.preventDefault()
    const setter=which==='outer'?setListRatio:setTranslationRatio
    setter(v=>e.key==='Home'?(which==='outer'?.39:.5):Math.max(.25,Math.min(.7,v+(e.key==='ArrowLeft'?-.03:.03))))
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [search])
  useEffect(() => {
    // A changed mailbox filter invalidates the focused message. Restore the
    // list immediately; never leave the reader covering an empty result set.
    setPage(0);
    setActive(null);
    setMobileDetail(false);
    setReaderFocus(false);
  }, [scope, accountFilter, folderFilter, labelFilter, typeFilter, hideNoise, debouncedSearch])

  const loadMetadata = useCallback(async (strict=false) => {
    const sequence = ++metadataSequence.current
    const preferenceRevision=prefSaveSequence.current
    const accountQuery = (supabase.from('mail_accounts') as any)
      .select('id,address,display_name,provider,enabled,last_sync_at,last_error,cloud_state,imap_host,smtp_host,imap_port,smtp_port,imap_security,smtp_security,imap_username,smtp_username,last_checked_at,consecutive_failures,next_attempt_at,last_processed,last_scanned_folders,smtp_has_separate_key,oauth_client_id,oauth_identity,auth_kind,short_label,logo_symbol,logo_url')
      .eq('user_id', userId).order('created_at', {ascending: true})
    const papersQuery = (supabase.from('papers') as any)
      .select('id,title,journal,manuscript_no').eq('user_id', userId)
      .order('updated_at',{ascending:false}).limit(300)
    const base = () => (supabase.from('mail_messages') as any).select('id',{count:'exact',head:true}).eq('user_id',userId)
    const [a,p,all,review,pending,important,spam,submission,prefResult,folderResult,labelResult,progressResult] = await Promise.all([
      accountQuery, papersQuery, base().neq('storage_tier','index'), base().or('category.eq.review_invite,ai_category.eq.review_invite'),
      base().or('category.eq.review_invite,ai_category.eq.review_invite').or('review_response.is.null,review_response.eq.pending'),
      base().or('importance.gte.2,ai_priority.gte.2'), base().or(folderQuery),
       base().or('category.eq.submission_update,ai_category.eq.submission_update'),
      (supabase.from('mail_preferences') as any).select('*').eq('user_id',userId).maybeSingle(),
       (supabase.from('mail_folders') as any).select('id,name,color,sort_order').eq('user_id',userId).order('sort_order').order('name'),
       (supabase.from('mail_labels') as any).select('id,name,color').eq('user_id',userId).order('name'),
       (supabase as any).rpc('mail_account_progress'),
    ])
    if (sequence !== metadataSequence.current || activeOwner.current!==userId) {if(strict)throw Error('另一项更新正在刷新状态');return}
    const failed = [a,p,all,review,pending,important,spam,submission,prefResult,folderResult,labelResult,progressResult].find(x=>x.error)
    if (failed?.error) {if(strict)throw Error('邮箱状态读取失败，请重试');setError(failed.error.message); return}
    const accountRows=(a.data||[]) as Account[]
    setAccountSnapshot({owner:userId,rows:accountRows})
    setAccountFilter(old=>old==='all'||accountRows.some(row=>row.id===old)?old:'all')
    setAccountProgress(Object.fromEntries(((progressResult.data||[]) as AccountProgress[]).map(v=>[v.account_id,v])))
    setFolders(old=>JSON.stringify(old)===JSON.stringify(folderResult.data||[])?old:folderResult.data||[])
    setLabels(labelResult.data||[])
    if(prefSaveScope.current===userId&&prefSaveLock.current!==userId&&preferenceRevision===prefSaveSequence.current)setPref(prefResult.data||null)
    setPapers(p.data||[])
    setCounts({all:all.count||0,review:review.count||0,pending:pending.count||0,important:important.count||0,spam:spam.count||0,submission:submission.count||0})
  }, [userId])

  const loadMessages = useCallback(async (strict=false, background=false) => {
    const sequence = ++listSequence.current
    if(!background)setLoading(true)
    let q=(supabase.from('mail_messages') as any)
      .select('id,account_id,subject,sender_name,sender_address,received_at,first_folder,last_folder,snippet,storage_tier,category,importance,deadline,paper_id,review_response,archived_locally,cloud_archive_path,internet_message_id,extraction,ai_category,ai_summary,ai_tags,ai_action,ai_priority,ai_state,user_note,user_labels,virtual_folder_id',
        {count:'exact'})
      .eq('user_id',userId).order('received_at',{ascending:false,nullsFirst:false})
      .range(page*PAGE_SIZE,(page+1)*PAGE_SIZE-1)
    if(scope==='review_invite'||scope==='pending'||scope==='submission_update'){const target=scope==='pending'?'review_invite':scope;q=q.or('category.eq.'+target+',ai_category.eq.'+target)}
    if(scope==='pending') q=q.or('review_response.is.null,review_response.eq.pending')
    if(scope==='important') q=q.or('importance.gte.2,ai_priority.gte.2')
    if(scope==='all'&&accountFilter==='all'&&!debouncedSearch)q=q.neq('storage_tier','index')
    if(accountFilter!=='all') q=q.eq('account_id',accountFilter)
    if(folderFilter==='unfiled')q=q.is('virtual_folder_id',null)
    else if(folderFilter!=='all')q=q.eq('virtual_folder_id',folderFilter)
    if(labelFilter!=='all')q=q.contains('user_labels',[labelFilter])
    if(typeFilter.length){
      const ids=typeFilter.filter(v=>v!=='unfiled'&&folders.some(f=>f.id===v))
      const parts=[...(typeFilter.includes('unfiled')?['virtual_folder_id.is.null']:[]),...(ids.length?['virtual_folder_id.in.('+ids.join(',')+')']:[])]
      if(parts.length)q=q.or(parts.join(','))
    }
    if(scope==='all'&&hideNoise){
      const ads=folders.filter(f=>/征稿|推广|广告|营销|促销/i.test(f.name)).map(f=>f.id)
      if(ads.length)q=q.or('virtual_folder_id.is.null,virtual_folder_id.not.in.('+ads.join(',')+')')
      q=q.or('sender_address.is.null,and(sender_address.not.ilike.%github%,sender_address.not.ilike.%codex%)')
      q=q.or('sender_name.is.null,and(sender_name.not.ilike.%github%,sender_name.not.ilike.%codex%)')
      q=q.or('subject.is.null,and(subject.not.ilike.%github%,subject.not.ilike.%codex%)')
    }
    const term=debouncedSearch.replace(/[^一-鿿\p{L}\p{N}\s._-]/gu,' ').slice(0,100).trim()
    const keywordOr=term?'subject.ilike.%'+term+'%,sender_address.ilike.%'+term+'%,body_text.ilike.%'+term+'%':''
    if(scope==='spam'&&keywordOr) q=q.or('and(or('+folderQuery+'),or('+keywordOr+'))')
    else if(scope==='spam') q=q.or(folderQuery)
    else if(keywordOr) q=q.or(keywordOr)
    const result=await q
    if(sequence!==listSequence.current){if(strict)throw Error('另一项更新正在刷新列表');return}
    setLoading(false)
    if(result.error) {if(strict)throw Error('归档列表读取失败，请重试');setError(result.error.message);return}
    const items=(result.data||[]) as Message[]
    setMessages(items)
    setTotal(result.count||0)
    setActive(current=>{const matching=current&&items.find(m=>m.id===current.id);return matching||(background&&current?current:items[0]||null)})
  },[userId,page,scope,accountFilter,folderFilter,labelFilter,typeFilter,hideNoise,folders,debouncedSearch])

  useEffect(()=>{void loadMetadata()},[loadMetadata])
  useEffect(()=>{void loadMessages()},[loadMessages])
  // Focus/visibility changes do not reload the list or current document.
  // Explicit refresh and coalesced insert events are the data refresh paths.

  // New archived messages appear without refreshing every minute.
  // Coalesce a batch of Supabase INSERT events into one metadata/list query.
  useEffect(()=>{
    let scheduled:ReturnType<typeof setTimeout>|undefined
    const channel=supabase.channel('academic-mail-insert-'+userId)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'mail_messages',
        filter:'user_id=eq.'+userId},()=>{
        if(scheduled!==undefined)window.clearTimeout(scheduled)
        scheduled=window.setTimeout(()=>{void loadMetadata();void loadMessages(false,true)},800)
      }).subscribe()
    return ()=>{
      if(scheduled!==undefined)window.clearTimeout(scheduled)
      void supabase.removeChannel(channel)
    }
  },[userId,loadMetadata,loadMessages])

  useEffect(()=>{
    if (!active && !loading && readerFocus) setReaderFocus(false)
  }, [active, loading, readerFocus])
  useEffect(()=>{
    if(!readerFocus)return
    const onEscape=(event:KeyboardEvent)=>{
      if(event.key!=='Escape')return
      event.preventDefault()
      event.stopImmediatePropagation()
      setReaderFocus(false)
    }
    document.addEventListener('keydown',onEscape,true)
    return()=>document.removeEventListener('keydown',onEscape,true)
  },[readerFocus])
  useEffect(()=>{
    // Switching mail invalidates a previous translation job's UI updates.
    translationJob.current++
    fullJob.current++;fullFetchInFlight.current=null;setFullOriginal(null);setFullLoading(false)
    translationInFlight.current=null;translationResult.current=null;manualComparison.current=null
    setTranslationLoading(false);setTranslationProgress(null);setTranslation(null);setTranslationError('');setPlainTranslateAvailable(false);setTranslationStatus(null)
    setTranslationVisible(false);setTranslationOnly(false)
    return ()=>{translationJob.current++}
  },[selected,userId])
  const stopTranslation=()=>{translationJob.current++;translationInFlight.current=null;translationResult.current=null;setTranslationLoading(false);setTranslationProgress(null);setTranslation(null);setTranslationError('');setPlainTranslateAvailable(false);setTranslationStatus(null);setPlainRecovery(null)}
  useEffect(()=>{
    setBodyReady(null)
    if(!selected){setActiveBody('');setBodyLoading(false);return}
    let cancelled=false
    setActiveBody('')
    setBodyLoading(true)
    void (async()=>{
      const {data,error:detailError}=await (supabase.from('mail_messages') as any)
        .select('body_text').eq('user_id',userId).eq('id',selected).maybeSingle()
      if(cancelled)return
      setBodyLoading(false)
      if(detailError){setError(detailError.message);return}
      setActiveBody(data?.body_text||'');setBodyReady({owner:userId,id:selected})
    })()
    return ()=>{cancelled=true}
  },[selected,userId])
  // Each selected message starts at its title; do not carry over the scroll
  // offset from a previously viewed long newsletter or review correspondence.
  useEffect(()=>{if(readerRef.current)readerRef.current.scrollTop=0},[selected])
  useEffect(()=>{setNoteDraft(active?.user_note||'')},[active?.id,active?.user_note])
  const displayView=useMemo(()=>fullOriginal?.id===selected?fullOriginal.view:readableMailView(activeBody||active?.snippet),[fullOriginal,selected,activeBody,active?.snippet])
  const displayBody=displayView.text
  const sameLanguage=translationLang==='zh'&&isChineseMail(displayBody)
  const isSecurityMail=sensitiveMail(active?.subject,displayBody)
  const bodyReadyForSelection=bodyReady?.owner===userId&&bodyReady.id===selected
  // The server validates each cache by source hash; the temporary reader result
  // is scoped to exactly the loaded body, original variant, language and owner.
  const translationContext=useMemo(()=>JSON.stringify([userId,selected,fullOriginal?.id===selected,fullOriginal?.documentHash||null,displayBody]),[userId,selected,fullOriginal?.id,fullOriginal?.documentHash,displayBody])
  const translationContextRef=useRef(translationContext);translationContextRef.current=translationContext
  const currentTranslation=translationResult.current===JSON.stringify([translationContext,translationLang])?translation:null
  const currentDocument=fullOriginal&&fullOriginal.id===selected?fullOriginal.document:undefined
  const currentMap=useMemo(()=>currentDocument&&fullOriginal?.documentHash===currentTranslation?.document_hash?safeMappedMailText(currentDocument,currentTranslation?.translation_map):null,[currentDocument,fullOriginal?.documentHash,currentTranslation])
  const selectedAccount=useMemo(()=>accounts.find(a=>a.id===active?.account_id),[accounts,active])
  const selectedSource=useMemo(()=>selectedAccount&&active?messageSourceUrl(selectedAccount,active):null,[selectedAccount,active])
  const suggestedPaper = useMemo(()=>{
    if(!active?.extraction?.manuscript_no||active.paper_id)return null
    const target=String(active.extraction.manuscript_no).trim().toLowerCase()
    return papers.find(p=>p.manuscript_no?.trim().toLowerCase()===target)||null
  },[active,papers])
  const canGoNext=(page+1)*PAGE_SIZE<total
  const savedViews=(pref?.workspace?.views?.length?pref.workspace.views:DEFAULT_MAIL_VIEWS).filter(v=>v&&MAIL_VIEW_KINDS[v.kind])
  const cloudReady=accounts.filter(a=>a.enabled&&a.cloud_state==='ready').length

  const callFunction=async(path:string,payload:Record<string,unknown>)=>{
    const {data,error:authError}=await supabase.auth.getSession()
    if(authError||!data.session?.access_token) throw new Error('登录已失效，请重新登录')
    const response=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/'+path,{
      method:'POST',
      headers:{'authorization':'Bearer '+data.session.access_token,'content-type':'application/json'},
      body:JSON.stringify(payload),
    })
    const result=await response.json()
    if(!response.ok||result.error)throw new Error(result.detail||result.error||'云端操作失败')
    return result
  }
  const addAccount=async()=>{
    const address=newAddress.trim().toLowerCase()
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)){setError('请输入有效的邮箱地址');return}
    setBusy('add')
    try{
      const {error:saveError}=await (supabase.from('mail_accounts') as any).insert({
        user_id:userId,address,display_name:address,provider:newProvider,
      })
      if(saveError)throw saveError
      setShowAdd(false);setNewAddress('');setNotice('邮箱已添加，请完成 IMAP 授权')
      await loadMetadata()
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(null)}
  }
  const showOutlook=(a:Account)=>{
    setOauthPanelId(a.id);setOauthClientId(a.oauth_client_id||'')
  }
  const startOutlook=async(a:Account)=>{
    setBusy('oauth-'+a.id)
    try{
      const data=await callFunction('mail-outlook-oauth',{
       action:'start',account_id:a.id,client_id:oauthClientId.trim()
      })
      setOauth({accountId:a.id,userCode:data.user_code,interval:Math.max(5,Number(data.interval||7)),
       expiresAt:Date.now()+Number(data.expires_in||900)*1000,
       verificationUri:data.verification_uri,waiting:true})
      setNotice('微软授权码已生成。点击「打开微软授权」并输入验证码，同意权限后会自动检测。')
      await loadMetadata()
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(null)}
  }
  const disconnectOutlook=async(a:Account)=>{
    if(!window.confirm('断开 Microsoft OAuth2 授权？本系统保存的令牌将被撤销，既有邮件归档保留。'))return
    setBusy('disconnect-'+a.id)
    try{
     const data=await callFunction('mail-outlook-oauth',{action:'disconnect',account_id:a.id})
     setOauth(null);setOauthPanelId(null)
     setNotice(data.message||'已断开 Outlook')
     await loadMetadata()
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(null)}
  }
  useEffect(()=>{
    if(!oauth?.waiting)return
    let cancelled=false,timeout:ReturnType<typeof setTimeout>|undefined
    const poll=async()=>{
      if(cancelled)return
      if(Date.now()>oauth.expiresAt){
        setOauth(null);setError('Microsoft 授权码已过期，重新点击「开始授权」即可。');return
      }
      try{
        const data=await callFunction('mail-outlook-oauth',{action:'poll',account_id:oauth.accountId})
        if(cancelled)return
        if(data.connected){
          setOauth(null)
          setNotice('Outlook 已完成 OAuth2 授权；可手动检查并收取。')
          await loadMetadata()
          return
        }
        const next=Math.max(oauth.interval,Number(data.interval||oauth.interval))
        timeout=setTimeout(poll,next*1000)
      }catch(e){
        if(cancelled)return
        setOauth(null)
        setError(e instanceof Error?e.message:String(e))
      }
    }
    timeout=setTimeout(poll,Math.max(5,oauth.interval)*1000)
    return()=>{cancelled=true;if(timeout)clearTimeout(timeout)}
  // Bind only to the current authorization session; avoid resetting timers on every rerender.
  },[oauth?.accountId,oauth?.expiresAt,oauth?.interval,oauth?.waiting])
  const maySetup=(a:Account)=>a.provider!=='outlook'&&a.enabled&&a.cloud_state==='not_configured'&&!a.imap_host
  const canCollect=(a:Account)=>a.enabled&&['ready','error'].includes(a.cloud_state)&&(a.provider!=='outlook'||a.auth_kind==='oauth2')
  const setupAccount=(a:Account)=>{
    if(!maySetup(a))return
    setSetupId(a.id)
    setImapHost(a.imap_host||(a.provider==='qq'?'imap.qq.com':a.provider==='126'?'imap.126.com':a.provider==='gmail'?'imap.gmail.com':''))
    setSmtpHost(a.smtp_host||(a.provider==='qq'?'smtp.qq.com':a.provider==='126'?'smtp.126.com':a.provider==='gmail'?'smtp.gmail.com':''))
    setImapPort(a.imap_port||993);setSmtpPort(a.smtp_port||465)
    setImapSecurity(a.imap_security||'ssl');setSmtpSecurity(a.smtp_security||'ssl')
    setImapUsername(a.imap_username||a.address);setSmtpUsername(a.smtp_username||a.address)
    setAppPassword('');setSmtpPassword('');setSmtpUseImapCredential(!a.smtp_has_separate_key)
    setSuggestions([]);setConnectionResults({})
  }
  const discover=async(id:string)=>{
    setBusy('discover')
    try{
      const data=await callFunction('mail-config',{action:'discover',account_id:id})
      setSuggestions(data.candidates||[])
      setNotice((data.candidates||[]).length?'已获取服务商及 DNS 配置建议，选择后请测试连接':'未发现公开的自动配置记录，请手动填写官方参数')
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(null)}
  }
  const saveConfiguration=async()=>{
    const existing=accounts.find(a=>a.id===setupId)
    if(!setupId||!imapHost||!existing||!maySetup(existing)||!appPassword)return
    setBusy('configure')
    try{
      if(!smtpUseImapCredential&&!smtpPassword&&!existing?.smtp_has_separate_key)
        throw Error('已选用独立 SMTP 授权码，请填写对应的授权码')
      await callFunction('mail-config',{action:'configure',account_id:setupId,
        host:imapHost.trim(),imap_port:imapPort,imap_security:imapSecurity,imap_username:imapUsername.trim(),
        smtp_host:smtpHost.trim(),smtp_port:smtpPort,smtp_security:smtpSecurity,smtp_username:smtpUsername.trim(),
        password:appPassword,smtp_password:smtpUseImapCredential?'':smtpPassword,
        smtp_use_imap_credential:smtpUseImapCredential})
      setAppPassword('');setSmtpPassword('')
      const tested=await callFunction('mail-config',{action:'test',account_id:setupId})
      setConnectionResults(tested.results||{})
      await loadMetadata()
      if(tested.ok){
        const smtpResult=tested.results?.smtp
        setNotice(!existing?.enabled?'连接已验证；保留原暂停状态':smtpResult&&!smtpResult.ok?'IMAP 登录成功，已启动收信；SMTP 验证失败，请检查独立发信授权':'IMAP/SMTP 已完成验证，自动收信已启用')
      }else{
        setError('设置已保存，但 IMAP 登录测试未通过；后台不会使用此配置自动重试，请检查下方连接结果')
      }
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(null)}
  }
  // One serial pass per explicit action; one failure never hides the others.
  const manualSync=async(accountId:string)=>{
    const owner=userId
    if(syncLock.current||busy!==null)return
    const selected=accountId==='all'?accounts:accounts.filter(a=>a.id===accountId)
    const targets=selected.filter(canCollect)
    const skipped=selected.length-targets.length
    if(!targets.length){setRefreshResult('没有可收取的邮箱；请核对连接或暂停状态。');return}
    syncLock.current=true;setBusy('sync-'+accountId)
    let done=0,failed=0,deferred=0,added=0
    for(const account of targets){
      if(owner!==activeOwner.current)break
      const receipt=(message:string)=>{if(owner===activeOwner.current)setSyncReceipt(v=>({...v,[account.id]:message}))}
      setRefreshResult('正在收取 '+(done+failed+deferred+1)+'/'+targets.length+' 个邮箱…')
      receipt('正在用已保存的授权连接并收取…')
      try{
        const result=await callFunction('mail-cloud-collector',{account_id:account.id})
        if(owner!==activeOwner.current)break
        if(result.in_progress||result.recently_checked){deferred++;receipt('邮箱正在检查或刚完成；稍后刷新状态。')}
        else if(!result.checked){deferred++;receipt('未执行检查：请查看账户是否启用及授权状态。')}
        else if(result.state_write_failed){failed++;receipt('收信扫描已结束，状态写入未核实；请刷新。')}
        else{done++;added+=Number(result.processed||0);receipt('已收取：新增 '+Number(result.processed||0)+' 封，检查 '+Number(result.folders||0)+' 个文件夹。')}
      }catch(e){failed++;receipt('未完成：'+mailProblem(e).message)}
    }
    try{
      if(owner===activeOwner.current){
        const reread=await Promise.allSettled([loadMetadata(true),...(workspace==='inbox'?[loadMessages(true)]:[])])
        if(owner===activeOwner.current)setRefreshResult('收取 '+done+'/'+targets.length+' · 新增 '+added+' 封'+(failed?' · 失败 '+failed:'')+(deferred?' · 未执行 '+deferred:'')+(skipped?' · 未连接/暂停 '+skipped:'')+(reread.some(r=>r.status==='rejected')?' · 状态需刷新':''))
      }
    }finally{syncLock.current=false;setBusy(null)}
  }
  const saveMessage=async(changes:Record<string,unknown>)=>{
    if(!active)return
    const id=active.id
    setBusy('message')
    try{
      const {data:saved,error:saveError}=await (supabase.from('mail_messages') as any)
        .update(changes).eq('id',id).eq('user_id',userId).select('id')
      if(saveError)throw saveError
      if(!Array.isArray(saved)||saved.length!==1||saved[0]?.id!==id){
        throw Error('邮件归档已变化或无权修改，未保存备注、标签或文件夹；请刷新列表')
      }
      // Never claim a note or cross-mailbox label was saved when RLS or a
      // concurrent archive deletion made the UPDATE match zero rows.
      setMessages(current=>current.map(m=>m.id===id?{...m,...changes} as Message:m))
      setActive(current=>current?.id===id?{...current,...changes} as Message:current)
      setNotice('邮件信息已更新')
      void loadMetadata()
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(null)}
  }
  const addFolder=async()=>{
    const name=folderNew.trim()
    if(!name||name.length>40)return
    setBusy('folder')
    try{
      const {error:e}=await (supabase.from('mail_folders') as any).insert({
        user_id:userId,name,color:folderColors[folders.length%folderColors.length],sort_order:folders.length
      })
      if(e)throw e
      setFolderNew('');await loadMetadata();setNotice('跨邮箱文件夹已建立，不会移动原邮箱的邮件')
    }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(null)}
  }
  const deleteFolder=async(folder:MailFolder)=>{
    if(!window.confirm('删除文件夹「'+folder.name+'」？邮件保留，仅取消虚拟归类。'))return
    const {error:e}=await (supabase.from('mail_folders') as any).delete().eq('id',folder.id).eq('user_id',userId)
    if(e)setError(e.message)
    else{if(folderFilter===folder.id)setFolderFilter('all');await loadMetadata();void loadMessages()}
  }
  const addLabel=async()=>{
    const name=labelNew.trim()
    if(!name||name.length>28)return
    setBusy('label')
    try{
      const {error:e}=await (supabase.from('mail_labels') as any).insert({
        user_id:userId,name,color:folderColors[(labels.length+1)%folderColors.length]
      })
      if(e)throw e
      setLabelNew('');await loadMetadata();setNotice('跨邮箱标签已创建')
    }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(null)}
  }
  const deleteLabel=async(label:MailLabel)=>{
    if(!window.confirm('删除标签「'+label.name+'」及所有邮件上的这一标签？邮件本身不会删除。'))return
    const {error:e}=await (supabase as any).rpc('mail_delete_label',{p_label_id:label.id})
    if(e)setError(e.message)
    else{if(labelFilter===label.name)setLabelFilter('all');await Promise.all([loadMetadata(),loadMessages()])}
  }
  const toggleLabel=async(name:string)=>{
    if(!active)return
    const current=active.user_labels||[]
    const next=current.includes(name)?current.filter(v=>v!==name):[...current,name]
    await saveMessage({user_labels:next})
  }
  const saveBrand=async(account:Account)=>{
    const owner=userId
    if(brandLock.current||activeOwner.current!==owner||!accounts.some(a=>a.id===account.id))return
    const short_label=brandShort.trim(),logo_symbol=brandSymbol.trim(),link=brandUrl.trim(),logo_url=link?accountBrandImage(link):null
    setBrandReceipt('')
    if(short_label.length>18||Array.from(logo_symbol).length>8){setBrandReceipt('来源简称或图标过长');return}
    if(link&&!logo_url){setBrandReceipt('请使用有效的 HTTPS 图片地址');return}
    const lock=owner+':'+account.id
    brandLock.current=lock;setBusy('brand')
    try{
      const changes={short_label,logo_symbol,logo_url}
      const {data,error:e}=await (supabase.from('mail_accounts') as any).update(changes).eq('user_id',owner).eq('id',account.id).select('id,short_label,logo_symbol,logo_url')
      if(e)throw e
      if(!Array.isArray(data)||data.length!==1||data[0]?.id!==account.id)throw Error('邮箱已变化或无权修改，未保存')
      const {data:checked,error:readError}=await (supabase.from('mail_accounts') as any).select('id,short_label,logo_symbol,logo_url').eq('user_id',owner).eq('id',account.id).maybeSingle()
      if(readError||!checked||checked.id!==account.id||checked.short_label!==short_label||checked.logo_symbol!==logo_symbol||(checked.logo_url||null)!==logo_url)throw Error('保存状态未核实，请刷新后重试')
      if(activeOwner.current!==owner)return
      metadataSequence.current++
      setAccountSnapshot(snapshot=>snapshot.owner===owner?{...snapshot,rows:snapshot.rows.map(row=>row.id===account.id?{...row,...changes}:row)}:snapshot)
      setBrandUrl(logo_url||'');setBrandReceipt('已保存')
    }catch(e){if(activeOwner.current===owner)setBrandReceipt(e instanceof Error?e.message:'保存失败，请重试')}
    finally{if(brandLock.current===lock){brandLock.current=null;setBusy(v=>v==='brand'?null:v)}}
  }
  const openFullOriginal=async()=>{
    if(!active?.cloud_archive_path||fullLoading)return
    const id=active.id,job=++fullJob.current
    setFullLoading(true)
    try{
      const r=await callFunction('mail-translate',{action:'read_body',message_id:id})
      if(job!==fullJob.current)return
      if(!r.document||typeof r.document.text!=='string')throw Error('无法读取完整原文')
      const text=stripMailDisplayArtifacts(r.document.text.slice(0,500000))
      const links=(Array.isArray(r.document.links)?r.document.links:[]).slice(0,100).flatMap((item:any)=>{
        const safe=typeof item?.href==='string'?safeMailUrl(item.href):null;return safe?[safe]:[]
      })
      const blocks=Array.isArray(r.document.blocks)?r.document.blocks.slice(0,20000).flatMap((b:any)=>typeof b?.text==='string'&&['paragraph','heading','list'].includes(b.kind)?[{kind:b.kind,text:stripMailDisplayArtifacts(b.text.slice(0,500000))}]:[]):[]
      stopTranslation();setFullOriginal({id,view:{text,parts:mailLinkParts(text),blocks:blocks.length?blocks:readableMailView(text).blocks,links}})
    }catch(e){if(job===fullJob.current)setError(e instanceof Error?e.message:'无法读取完整原文')}
    finally{if(job===fullJob.current)setFullLoading(false)}
  }
  // Read the archived, safe structured document for only the selected email;
  // no raw HTML, remote image loads or model call. Old installations continue
  // to show the existing text and the explicit full-text action.
  useEffect(()=>{
    if(!active?.cloud_archive_path||!bodyReadyForSelection||fullOriginal||fullFetchInFlight.current!==null)return
    const id=active.id,job=++fullJob.current
    let cancelled=false
    fullFetchInFlight.current=job;setFullLoading(true)
    const context=translationContext
    const valid=()=>!cancelled&&job===fullJob.current&&activeOwner.current===userId&&translationContextRef.current===context
    void (async()=>{
      try{
        const cap=await callFunction('mail-document',{action:'capabilities'})
        if(!valid()||cap.document_version!=='mail-document-v1'||cap.inline_png!==true)return
        const r=await callFunction('mail-document',{action:'read_document',message_id:id})
        if(!valid()||r.archive_state!=='mime'||typeof r.document_hash!=='string'||!(/^[a-f0-9]{64}$/i.test(r.document_hash)))return
        const doc=parseSemanticMailDocument(r.document)
        if(!doc||doc.origin!=='mime')return
        stopTranslation();setFullOriginal({id,view:readableMailView(semanticMailText(doc)),document:doc,documentHash:r.document_hash})
      }catch{/* keep the existing original-text reader */}
      finally{if(valid()){fullFetchInFlight.current=null;setFullLoading(false)}}
    })()
    return ()=>{cancelled=true;if(fullFetchInFlight.current===job){fullFetchInFlight.current=null;fullJob.current++;setFullLoading(false)}}
  },[userId,selected,bodyReadyForSelection,active?.cloud_archive_path])
  const showRecoveryStatus=(status:unknown)=>{
    if(status==='retry_required'){setTranslationStatus('retry_required');setTranslationError('翻译未发送，请重试。');return true}
    if(status==='needs_review'){setTranslationStatus('needs_review');setTranslationError('翻译结果未确认。');return true}
    if(status==='pending'){setTranslationStatus('pending');setTranslationError('译文处理中，可稍后查看。');return true}
    return false
  }
  const acceptDocumentResult=(r:any,key:string)=>{
    if(!r.complete||!['cached','translated'].includes(r.status)||typeof r.translation!=='string'||!r.translation.trim()||typeof r.source_hash!=='string'||!(/^[a-f0-9]{64}$/i.test(r.source_hash)))return false
    translationResult.current=key
    setTranslationStatus(null);setTranslationError('')
    setTranslation({translated_text:r.translation,source_hash:r.source_hash,model_name:'Translate',
      document_hash:typeof r.document_hash==='string'?r.document_hash:undefined,translation_map:r.translation_map})
    return true
  }
  // The enrolled personal owner has dedicated Translate; ordinary Web accounts retain their own v11 routes.
  const plainRouteScope=(cap:any)=>cap.dedicated_models===true&&cap.personal_translate_only===true&&cap.translate_only===true&&cap.plain_recovery===true?'personal':cap.dedicated_models===false&&cap.personal_translate_only===false&&cap.translate_only===false&&cap.plain_recovery===false?'generic':null
  const acceptPlainResult=(r:any,key:string)=>{
    if(!r.complete||typeof r.translation!=='string')return false
    translationResult.current=key
    setPlainRecovery(null);setTranslationStatus(null);setTranslationError('')
    setTranslation({translated_text:r.translation,source_hash:r.source_hash||'',model_name:r.model||'Translate',redacted:r.redacted===true,unchangedLanguage:r.unchanged_language==='zh'||r.unchanged_language==='en'?r.unchanged_language:undefined})
    return true
  }
  const runTranslation=async(target:'zh'|'en'=translationLang,plain=false,retryDocument=false,continueRecovery=false)=>{
    if(!active||!bodyReadyForSelection||bodyLoading||fullLoading||fullFetchInFlight.current!==null||!displayBody||(target==='zh'&&isChineseMail(displayBody)))return
    const context=translationContext
    const key=JSON.stringify([context,target])
    if(translationInFlight.current===key||translationResult.current===key)return
    const job=++translationJob.current
    translationInFlight.current=key
    translationResult.current=null
    const isCurrent=()=>job===translationJob.current&&translationContextRef.current===context
    const id=active.id,lang=target,flatRecovery=(retryDocument||continueRecovery)&&target===translationLang?plainRecovery:null
    const useOriginal=flatRecovery?.useOriginal??(fullOriginal?.id===id)
    setTranslation(null);setTranslationLoading(true);setTranslationProgress(null);setTranslationError('');setPlainTranslateAvailable(false);setTranslationStatus(null);setPlainRecovery(null)
    let completedAny=false,structuredSent=false,plainSent=false,personalRecovery=false,index=flatRecovery?.chunk??0
    try{
      if((currentDocument||retryDocument||continueRecovery)&&!plain&&!flatRecovery){
        let capabilities
        try{capabilities=await callFunction('mail-auto-translate',{action:'capabilities'})}catch{if(!isCurrent())return;if(retryDocument||continueRecovery)setTranslationStatus(retryDocument?'retry_required':'continue');throw Error('图文翻译暂不可用')}
        if(!isCurrent())return
        if(capabilities.schema===1&&capabilities.dedicated_models===false&&capabilities.personal_translate_only===false&&capabilities.translate_only===false&&!retryDocument&&!continueRecovery){
          // Non-enrolled owners still use their ordinary v11 explicit manual text path.
        }else{
        if(capabilities.schema!==1||capabilities.dedicated_models!==true||capabilities.personal_translate_only!==true||capabilities.translate_only!==true||capabilities.manual_document!==true||(retryDocument&&capabilities.retry_document!==true)){if(retryDocument||continueRecovery)setTranslationStatus(retryDocument?'retry_required':'continue');throw Error('图文翻译暂不可用')}
        for(let attempts=0;attempts<100;attempts++){
          if(!isCurrent())return
          structuredSent=true
          const r=await callFunction('mail-auto-translate',{action:retryDocument?'retry_document':'manual_document',message_id:id,target_language:lang})
          structuredSent=false
          if(!isCurrent())return
          if(acceptDocumentResult(r,key))return
          if(r.status==='ineligible'&&r.manual_plain_available===true&&!retryDocument&&!continueRecovery){setPlainTranslateAvailable(true);throw Error('此邮件需使用正文翻译')}
          if(r.status==='pending'&&r.more===true){
            if(retryDocument){setTranslationStatus('continue');setTranslationError('部分译文已完成，继续翻译。');return}
          }else if(showRecoveryStatus(r.status))return
          else {showRecoveryStatus('needs_review');return}
          await new Promise<void>(resolve=>window.setTimeout(resolve,1500))
        }
        setTranslationStatus('continue');setTranslationError('部分译文已完成，继续翻译。');return
        }
      }
      // Require the versioned server-side URL/alt/CSS privacy gate for *all* requests.
      try{
        const capabilities=await callFunction('mail-translate',{action:'capabilities'})
        if(!isCurrent())return
        if(capabilities.body_format!=='mail-visible-v2'||capabilities.sensitive_mail_gate!==true)throw Error('服务端正文保护尚未生效，这封邮件未提交翻译'); const scope=plainRouteScope(capabilities);if(!scope||(flatRecovery&&scope!=='personal'))throw Error('Translate 翻译线路暂不可用'); personalRecovery=scope==='personal'; if(isSecurityMail&&capabilities.sensitive_mail_redaction!==true)throw Error('当前服务尚未支持敏感字段遮蔽，这封邮件未提交翻译')
      }catch(e){throw Error(e instanceof Error&&e.message?e.message:'服务端正文保护尚未生效，这封邮件未提交翻译')}
      for(let attempts=0;attempts<1000;attempts++){
        if(!isCurrent())return
        plainSent=true
        const r=await callFunction('mail-translate',{
          ...(flatRecovery&&retryDocument?{action:'retry_plain'}:{}),
          message_id:id,target_language:lang,chunk_index:index,use_original:useOriginal
        })
        plainSent=false
        if(!isCurrent())return
        if(personalRecovery&&showRecoveryStatus(r.status)){setPlainRecovery({chunk:index,useOriginal});return}
        if(acceptPlainResult(r,key))return
        if(!Number.isSafeInteger(r.next_index)||r.next_index<=index){
          if(!personalRecovery)throw Error('分段翻译进度无效')
          setPlainRecovery({chunk:index,useOriginal});showRecoveryStatus('needs_review');return
        }
        completedAny=true;setTranslationProgress({done:r.completed??index+1,total:r.chunk_total??1})
        index=r.next_index
        if(flatRecovery&&retryDocument){setPlainRecovery({chunk:index,useOriginal});setTranslationStatus('continue');setTranslationError('部分译文已完成，继续翻译。');return}
        // One in-flight request at a time; don't flood free-model concurrency.
        if(!r.cached)await new Promise<void>(done=>window.setTimeout(done,1500))
      }
      if(!personalRecovery)throw Error('段落过多，请重试以续传')
      setPlainRecovery({chunk:index,useOriginal});setTranslationStatus('continue');setTranslationError('部分译文已完成，继续翻译。')
    }catch(e){
      if(isCurrent()){if(structuredSent)showRecoveryStatus('needs_review');else if(plainSent&&personalRecovery){setPlainRecovery({chunk:index,useOriginal});showRecoveryStatus('needs_review')}else {if(flatRecovery){setPlainRecovery(flatRecovery);setTranslationStatus(retryDocument?'retry_required':'continue')}setTranslationError((e instanceof Error?e.message:String(e))+(completedAny?'；可续传':''))}}
    }finally{
      if(isCurrent()){translationInFlight.current=null;setTranslationLoading(false)}
    }
  }
  // User-requested read-only verification for a pending/uncertain dispatch.
  // This does not call a provider, even when no translation is found.
  const checkCachedDocument=async()=>{
    if(!active||!bodyReadyForSelection||!displayBody||translationInFlight.current!==null)return
    const context=translationContext,key=JSON.stringify([context,translationLang]),job=++translationJob.current
    translationInFlight.current=key;setTranslationLoading(true)
    const valid=()=>job===translationJob.current&&translationContextRef.current===context
    try{
      if(plainRecovery){
        const cap=await callFunction('mail-translate',{action:'capabilities'})
        if(!valid()||cap.body_format!=='mail-visible-v2'||cap.sensitive_mail_gate!==true||plainRouteScope(cap)!=='personal'||(isSecurityMail&&cap.sensitive_mail_redaction!==true))return
        const r=await callFunction('mail-translate',{action:'cached_plain',message_id:active.id,target_language:translationLang,chunk_index:plainRecovery.chunk,use_original:plainRecovery.useOriginal})
        if(!valid())return
        if(acceptPlainResult(r,key)||showRecoveryStatus(r.status))return
        if(Number.isSafeInteger(r.next_index)&&r.next_index>plainRecovery.chunk){
          setPlainRecovery({...plainRecovery,chunk:r.next_index});setTranslationStatus('continue');setTranslationError('部分译文已完成，继续翻译。');return
        }
        // A cache miss does not prove that a previously ambiguous request was never sent.
        if(r.status==='miss'&&translationStatus!=='needs_review'){
          setTranslationStatus('continue');setTranslationError('暂无缓存，可继续翻译。');return
        }
        setTranslationError('暂未获取译文。');return
      }
      const cap=await callFunction('mail-auto-translate',{action:'capabilities'})
      if(!valid()||cap.schema!==1||cap.dedicated_models!==true||cap.personal_translate_only!==true||cap.translate_only!==true||cap.manual_document!==true)return
      const r=await callFunction('mail-auto-translate',{action:'cached_document',message_id:active.id,target_language:translationLang})
      if(!valid())return
      if(acceptDocumentResult(r,key))return
      if(!showRecoveryStatus(r.status))setTranslationError('暂未获取译文。')
    }catch{if(valid())setTranslationError('暂未获取译文。')}
    finally{if(valid()){translationInFlight.current=null;setTranslationLoading(false)}}
  }
  const toggleComparison=()=>{
    if(fullFetchInFlight.current!==null)return
    manualComparison.current=translationContext
    if(translationVisible){setTranslationVisible(false);return}
    setTranslationVisible(true);setTranslationOnly(false)
    // Hiding and opening the current comparison does not restart an existing request.
    if(!translationError)void runTranslation()
  }
  const changeTranslationLanguage=(target:'zh'|'en')=>{
    if(target===translationLang)return
    manualComparison.current=translationContext
    stopTranslation();setTranslationLang(target);void runTranslation(target)
  }
  // Foreground auto comparison is separate from the explicit Translate request.
  // Only the server decides whether an important non-Chinese message is eligible.
  useEffect(()=>{
    if(!active||!bodyReadyForSelection||bodyLoading||fullLoading||fullFetchInFlight.current!==null||(fullOriginal?.id===selected&&!fullOriginal?.document)||!displayBody||sameLanguage||isSecurityMail||translationLang!=='zh'||(active.ai_priority??active.importance)<2)return
    const context=translationContext,key=JSON.stringify([context,'zh']),id=active.id
    let cancelled=false,started:number|null=null
    const stillSelected=()=>!cancelled&&translationContextRef.current===context
    const canStart=()=>stillSelected()&&manualComparison.current!==context&&translationInFlight.current===null&&translationResult.current!==key
    void (async()=>{
      try{
        const capabilities=await callFunction('mail-auto-translate',{action:'capabilities'})
        if(!canStart()||capabilities.schema!==1||capabilities.dedicated_models!==true||capabilities.personal_translate_only!==true||capabilities.translate_only!==true||capabilities.cache_lookup!==true)return
        const cached=await callFunction('mail-auto-translate',{action:'cached_translation',message_id:id,target_language:'zh'})
        if(!canStart())return
        if(acceptDocumentResult(cached,key)||showRecoveryStatus(cached.status)){setTranslationVisible(true);setTranslationOnly(false);return}
        if(capabilities.auto_important!==true||cached.status!=='miss'||cached.eligible!==true||!globalThis.crypto?.subtle)return
        // Hash the scope before retaining it: no mail text is kept in a cross-message list.
        const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
        const digest=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
        if(!canStart()||autoAttempts.current.has(digest))return
        if(autoAttempts.current.size>=128)return // server/owner remains authoritative; fail closed for this session
        autoAttempts.current.add(digest)
        started=++translationJob.current
        translationInFlight.current=key
        setTranslationLoading(true);setTranslationProgress(null);setTranslationError('')
        setTranslationVisible(true);setTranslationOnly(false)
        const result=await callFunction('mail-auto-translate',{action:'auto_important',message_id:id,target_language:'zh'})
        if(!stillSelected()||started!==translationJob.current)return
        if(!acceptDocumentResult(result,key)&&!showRecoveryStatus(result.status))showRecoveryStatus('needs_review')
      }catch{
        // Unavailable/old backend or cache failure must never fall back to manual/paid translation.
        if(started!==null&&stillSelected()&&started===translationJob.current){setTranslationStatus('needs_review');setTranslationError('翻译结果未确认。')}
      }finally{
        if(started!==null&&stillSelected()&&started===translationJob.current){translationInFlight.current=null;setTranslationLoading(false)}
      }
    })()
    return ()=>{cancelled=true;if(started!==null&&started===translationJob.current){translationJob.current++;translationInFlight.current=null;setTranslationLoading(false)}}
  },[userId,selected,bodyReadyForSelection,bodyLoading,fullLoading,fullOriginal?.id,fullOriginal?.documentHash,translationContext,sameLanguage,isSecurityMail,translationLang,active?.ai_priority,active?.importance])
    const savePref=async(change:Partial<MailSettings>):Promise<boolean>=>{
    if(prefSaveLock.current===userId)return false
    prefSaveLock.current=userId
    const revision=++prefSaveSequence.current,valid=()=>prefSaveScope.current===userId&&prefSaveSequence.current===revision
    const matching=(row:MailSettings|null|undefined)=>row?.user_id===userId&&Object.entries(change).every(([key,value])=>sameRoutingValue(row[key as keyof MailSettings],value))
    setBusy('pref')
    try{
      // Persist only changed columns, rather than overwriting another device's
      // newer model routing, credential state or task preferences.
      let query=(supabase.from('mail_preferences') as any).update(change).eq('user_id',userId)
      if(change.ai_task_routes!==undefined)query=query.eq('ai_task_routes',JSON.stringify(pref?.ai_task_routes||{}))
      const updated=await query.select('*').maybeSingle()
      if(updated.error)throw updated.error
      if(!valid())return false
      if(updated.data){if(!matching(updated.data))throw Error('设置回读与提交不一致，请重新载入核对');setPref(updated.data as MailSettings);return true}
      if(pref)throw Error('设置已在其他端改变，请刷新后重试')
      const inserted=await (supabase.from('mail_preferences') as any).insert({user_id:userId,...change}).select('*').single()
      if(inserted.error)throw inserted.error
      if(!valid())return false
      if(!matching(inserted.data))throw Error('设置回读与提交不一致，请重新载入核对')
      setPref(inserted.data as MailSettings);return true
    }catch(e){if(valid())setError(e instanceof Error?e.message:String(e));return false}
    finally{if(valid()){prefSaveLock.current=null;prefSaveSequence.current++;setBusy(null)}}
  }
  const saveAIKey=async(key:string):Promise<void>=>{
    setBusy('ai-key')
    try{
      await callFunction('mail-ai-settings',{action:'save_key',api_key:key})
      setNotice('API Key 已在云端加密保存')
      await loadMetadata()
    }catch(e){setError(e instanceof Error?e.message:String(e));throw e}
    finally{setBusy(null)}
  }
    const compose=(reply=false)=>{
    setComposeAccount(active?.account_id||accounts.find(a=>a.enabled&&(a.smtp_host||(a.provider==='outlook'&&a.cloud_state==='ready')))?.id||'')
    setComposeTo(reply?(active?.sender_address||''):'')
    setComposeSubject(reply?(active?.subject?.startsWith('Re:')?active.subject:'Re: '+(active?.subject||'')):'')
    setComposeBody('')
    setComposeFiles([])
    setReplyId(reply?(active?.internet_message_id||''):'')
    setShowCompose(true)
  }
  const addComposeFiles=(files:FileList|null)=>{
    const next=[...composeFiles,...Array.from(files||[])]
    if(next.length>10||next.some(file=>!file.size)||next.reduce((sum,file)=>sum+file.size,0)>2*1024*1024){
      setError('每封邮件最多 10 个非空附件，合计不超过 2 MiB。');return
    }
    setComposeFiles(next)
  }
  const sendMail=async()=>{
    if(!composeAccount||!composeTo.trim()||!composeSubject.trim()||!composeBody.trim())return
    if(!confirm(`确认向 ${composeTo.trim()} 发送邮件${composeFiles.length?`（含 ${composeFiles.length} 个附件）`:''}？发送后无法撤回。`))return
    setBusy('send')
    try{
      const attachments=await Promise.all(composeFiles.map(async file=>{
        const bytes=new Uint8Array(await file.arrayBuffer());let binary=''
        for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192))
        return {name:file.name,content_type:file.type||'application/octet-stream',content_base64:btoa(binary)}
      }))
      const response=await callFunction('mail-send',{account_id:composeAccount,to:composeTo.trim(),
        subject:composeSubject.trim(),content:composeBody,reply_to:replyId,attachments})
      setShowCompose(false);setComposeBody('');setComposeFiles([])
      setNotice(response.message||'邮件已被服务器接受，稍后可在已发送文件夹核对')
    }catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{setBusy(null)}
  }
    const pickScope=(next:Scope)=>{setScope(next);setPage(0)}
  const showToast=useCallback((kind:MailToastKind,message:string)=>{
    if(kind==='error')setError(message)
    else if(kind==='warning')setWarning(message)
    else setNotice(message)
  },[])
  const dismissError=useCallback(()=>setError(''),[])
  const dismissNotice=useCallback(()=>setNotice(''),[])
  const dismissWarning=useCallback(()=>setWarning(''),[])
    const goToAccounts=()=>{setWorkspace('accounts');setNotice('');setError('')}
  const refresh=async()=>{
    if(refreshLock.current||syncLock.current)return
    const owner=userId,at=workspace
    refreshLock.current=true;setRefreshing(true);setRefreshResult('')
    try{
      await Promise.all([loadMetadata(true),...(at==='inbox'?[loadMessages(true)]:[])])
      if(activeOwner.current===owner)setRefreshResult(at==='accounts'?'已刷新连接状态（未收取邮件）':at==='inbox'?'已刷新归档列表':'已刷新设置')
    }catch(e){if(activeOwner.current===owner)setRefreshResult(e instanceof Error?e.message:'刷新失败，请重试')}
    finally{refreshLock.current=false;setRefreshing(false)}
  }
  const openAccountSettings=(a:Account)=>{
    setDetailAccountId(a.id);setBrandShort(a.short_label||'');setBrandSymbol(a.logo_symbol||'');setBrandUrl(a.logo_url||'');setBrandReceipt('');setConnectionResults({});setSetupId(null);setOauthPanelId(null);setNotice('');setError('');setWarning('')
  }
  const closeAccountSettings=()=>{if(busy!==null)return;setDetailAccountId(null);setSetupId(null);setOauthPanelId(null);setBrandReceipt('')}
  const openConnection=(a:Account)=>{
    openAccountSettings(a)
    if(a.provider==='outlook')showOutlook(a)
  }

  const feedback=<MailToast error={error} notice={notice} warning={warning}
      onDismissError={dismissError} onDismissNotice={dismissNotice} onDismissWarning={dismissWarning}/>
  const filtering=Number(folderFilter!=='all')+Number(labelFilter!=='all')+Number(!!typeFilter.length)
  const accountShortcuts=useMemo(()=>mailAccountShortcuts(accounts),[accounts])
  return <main className={'academic-mail-center mail-desk am-mode-'+workspace}>
    <header className="am-header am-command-header">
      <div className="am-header-copy">
        <h2>学术邮件与审稿</h2>
      </div>
      <nav className="am-tabs" aria-label="邮件中心导航">
        <button type="button" className={workspace==='inbox'?'active':''} onClick={()=>setWorkspace('inbox')}><Inbox size={16}/> 邮件工作台</button>
        <button type="button" className={workspace==='accounts'?'active':''} onClick={goToAccounts}><Settings2 size={16}/> 邮箱与同步</button>
        <button type="button" className={workspace==='personalize'?'active':''} onClick={()=>{setWorkspace('personalize');setNotice('');setError('')}}><Sparkles size={16}/> 自定义与 AI</button>
      </nav>
      {workspace==='inbox'&&pref?.workspace?.show_statistics!==false&&<nav className="am-stats am-dynamic-views am-quick-scopes" aria-label="邮件分类">
        {([{kind:'all',title:'全部邮件',count:counts.all},{kind:'important',title:'重要',count:counts.important},{kind:'submission_update',title:'投稿',count:counts.submission},{kind:'spam',title:'垃圾',count:counts.spam}] as {kind:Scope;title:string;count:number}[]).map(view=>
          <button type="button" key={view.kind} title={savedViews.find(v=>v.kind===view.kind)?.title||view.title} aria-pressed={scope===view.kind} className={scope===view.kind?'active':''} onClick={()=>pickScope(view.kind)}><span>{view.title}</span><strong>{view.count}</strong></button>)}
      </nav>}
      {workspace==='inbox'&&<div className={"am-filterbar"+(pref?.workspace?.show_statistics===false?" no-views":"")}>
      <div className="am-controls">
        <label className="am-search"><Search size={17}/><input aria-label="跨邮箱全文检索" placeholder="搜索邮件…" title="可搜索稿件编号、期刊、主题、发件人及正文" value={search} onChange={e=>setSearch(e.target.value)}/>{search&&<button type="button" onClick={()=>setSearch('')} aria-label="清空搜索"><X size={14}/></button>}</label>
        <div className="am-account-shortcuts" role="group" aria-label="按邮箱筛选">
          <button type="button" aria-label="所有邮箱" aria-pressed={accountFilter==='all'} title="所有邮箱" onClick={()=>setAccountFilter('all')}>全部</button>
          {accountShortcuts.map(a=><button type="button" key={a.id} aria-label={a.title} title={a.title} aria-pressed={accountFilter===a.id} onClick={()=>setAccountFilter(a.id)}><AccountLogo account={accounts.find(row=>row.id===a.id)} imageOnly/>{a.label}</button>)}
        </div>
        <button className="am-filter-toggle" type="button" aria-expanded={moreFilters} aria-controls="am-extra-filters" onClick={()=>setMoreFilters(v=>!v)}><Settings2 size={14}/>筛选{filtering>0?' · '+filtering:''}</button>
      </div>
      </div>}
      <div className="am-header-actions">
        <div className="am-command-status" aria-label="邮件服务状态">
          <span className="am-status-account" title="已连接并启用自动采集的邮箱"><span className="am-status-dot"/>邮箱 {cloudReady}/{accounts.length}</span>
        </div>
        <span className="am-mail-refresh-status" role="status">{refreshing?'正在刷新…':refreshResult}</span>
        <button type="button" className="am-icon-button" disabled={refreshing||busy?.startsWith('sync-')} aria-busy={refreshing} onClick={()=>void refresh()} title={workspace==='inbox'?'刷新归档列表（不收取邮件）':'刷新状态（不收取邮件）'} aria-label="刷新数据"><RefreshCw size={17}/></button>
        {workspace!=='personalize'&&<>
          <button type="button" className="am-main-button" disabled={busy!==null||refreshing||!accounts.some(canCollect)} aria-busy={busy==='sync-all'} onClick={()=>void manualSync('all')} title="依次收取所有已连接并启用的邮箱"><MailCheck size={15}/> 全部收取</button>
          {workspace==='inbox'&&accountFilter!=='all'&&<button type="button" className="am-main-button" disabled={busy!==null||refreshing||!accounts.some(a=>a.id===accountFilter&&canCollect(a))} aria-busy={busy==='sync-'+accountFilter} onClick={()=>void manualSync(accountFilter)}><MailCheck size={15}/> 收取选中邮箱</button>}
        </>}
        <button type="button" className="am-main-button" onClick={()=>compose(false)}><Plus size={15}/> 写邮件</button>
      </div>
    </header>

    {!showCompose&&!(workspace==='accounts'&&(showAdd||detailAccountId))&&feedback}

    {workspace==='inbox'?<>
      {moreFilters&&<div id="am-extra-filters" className="am-organizer-bar" aria-label="跨邮箱虚拟文件夹与标签">
        <select aria-label="筛选视图" value={scope} onChange={e=>pickScope(e.target.value as Scope)}>
          {(Object.entries(MAIL_VIEW_KINDS) as [MailViewKind,string][]).map(([kind,label])=><option key={kind} value={kind}>{savedViews.find(v=>v.kind===kind)?.title||label}</option>)}
        </select>
        <div className="am-organizer-folders">
          <Folder size={14}/>
          <button type="button" className={folderFilter==='all'?'active':''} onClick={()=>setFolderFilter('all')}>全部邮件</button>
          <button type="button" className={folderFilter==='unfiled'?'active':''} onClick={()=>setFolderFilter('unfiled')}>未整理</button>
          {folders.map(folder=><button key={folder.id} type="button" className={folderFilter===folder.id?'active':''}
            onClick={()=>setFolderFilter(folder.id)}><span className="am-color-point" style={{background:folder.color}}/>{folder.name}</button>)}
        </div>
        <select aria-label="按自定义标签筛选" value={labelFilter} onChange={e=>setLabelFilter(e.target.value)}>
          <option value="all">所有标签</option>{labels.map(t=><option key={t.id} value={t.name}>{t.name}</option>)}
        </select>
        <details className="am-type-picker">
          <summary>类型复选{typeFilter.length?' · '+typeFilter.length+' 类':' · 全部'}</summary>
          <div className="am-type-options" aria-label="跨邮箱邮件类型复选">
            <button type="button" onClick={()=>setTypeFilter([])}>全部类型</button>
            {folders.map(f=><label key={f.id}><input type="checkbox"
              checked={!typeFilter.length||typeFilter.includes(f.id)} onChange={()=>toggleType(f.id)}/>
              <span className="am-color-point" style={{background:f.color}}/>{f.name}</label>)}
            <label><input type="checkbox" checked={!typeFilter.length||typeFilter.includes('unfiled')}
              onChange={()=>toggleType('unfiled')}/>未分类</label>
          </div>
        </details>
        <label className="am-noise-toggle" title="只在全部邮件视图隐藏 GitHub、Codex 和征稿推广邮件，不删除邮件">
          <input type="checkbox" checked={hideNoise} onChange={e=>setHideNoise(e.target.checked)}/>隐藏开发 / 广告
        </label>
        <button type="button" className={'am-organizer-manage '+(manageCollections?'active':'')} onClick={()=>setManageCollections(v=>!v)}>
          <Settings2 size={13}/>整理
        </button>
      </div>}
      {moreFilters&&manageCollections&&<div className="am-organizer-manager">
        <section><strong><Folder size={15}/>管理虚拟文件夹</strong>
          <p>跨邮箱统一分类，不移动或删除服务器邮件。</p>
          <div className="am-inline-create"><input value={folderNew} maxLength={40} placeholder="例如：投稿进展、审稿、学术交流" onChange={e=>setFolderNew(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void addFolder()}}/>
            <button type="button" disabled={!!busy||!folderNew.trim()} onClick={()=>void addFolder()}><Plus size={13}/>新建</button></div>
          <div className="am-managed-items">{folders.map(t=><span key={t.id}><i style={{background:t.color}}/>{t.name}<button type="button" title={'删除 '+t.name} onClick={()=>void deleteFolder(t)}><Trash2 size={13}/></button></span>)}</div>
        </section>
        <section><strong><Tag size={15}/>管理跨邮箱标签</strong>
          <div className="am-inline-create"><input value={labelNew} maxLength={28} placeholder="例如：重要、待回复、需要翻译" onChange={e=>setLabelNew(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void addLabel()}}/>
            <button type="button" disabled={!!busy||!labelNew.trim()} onClick={()=>void addLabel()}><Plus size={13}/>新建</button></div>
          <div className="am-managed-items">{labels.map(t=><span key={t.id}><i style={{background:t.color}}/>{t.name}<button type="button" title={'删除 '+t.name} onClick={()=>void deleteLabel(t)}><Trash2 size={13}/></button></span>)}</div>
        </section>
      </div>}

      {accounts.length===0&&<div className="am-onboarding">
        <div className="am-onboarding-icon"><MailCheck size={25}/></div>
        <div><strong>添加学术邮箱</strong></div>
        <button type="button" className="am-main-button" onClick={()=>{setWorkspace('accounts');setShowAdd(true)}}>添加邮箱 <ChevronRight size={16}/></button>
      </div>}

      <section ref={outerRef} style={{'--am-list-width':(listRatio*100).toFixed(2)+'%'} as CSSProperties}
        className={'am-workspace '+(mobileDetail?'show-detail':'')+(pref?.workspace?.compact?' am-compact':'')+(readerFocus?' am-reader-focus':'')} aria-label="邮件列表和阅读区">
        <aside className="am-list-pane">
          <div className="am-list-heading"><span>邮件列表 <small>{total.toLocaleString('zh-CN')} 封匹配</small></span><span>{page+1} / {Math.max(1,Math.ceil(total/PAGE_SIZE))} 页</span></div>
          <div className="am-message-list" aria-busy={loading}>
            {loading&&!messages.length&&<div className="am-empty"><RefreshCw size={20}/>正在读取邮件索引…</div>}
            {!loading&&!messages.length&&<div className="am-empty"><Inbox size={27}/><strong>没有匹配的邮件</strong><span>可以更换筛选条件或先同步邮箱</span></div>}
            {messages.map(m=><button type="button" key={m.id} aria-pressed={selected===m.id} className={'am-message '+(selected===m.id?'selected':'')} data-category={m.category} data-spam={isSpam(m)?'true':'false'} onClick={()=>{setActive(m);setMobileDetail(true)}}>
              <div className="am-msg-from"><div className="am-from-group">
                {accounts.find(a=>a.id===m.account_id)&&<span className="am-source-badge"
                  title={accounts.find(a=>a.id===m.account_id)?.address}>
                  <AccountLogo account={accounts.find(a=>a.id===m.account_id)}/>
                  </span>}
                {accounts.find(a=>a.id===m.account_id)?.short_label&&<span className="am-list-account-name" title={accounts.find(a=>a.id===m.account_id)?.address}>{accounts.find(a=>a.id===m.account_id)?.short_label}</span>}
                <strong>{m.sender_name||m.sender_address||'未知发件人'}</strong>
                </div><time>{shortDate(m.received_at)}</time></div>
              <div className="am-msg-subject">{m.subject||'（无主题）'}</div>
              <p>{modelMailText(readableMailText(m.ai_summary||m.snippet))||'暂无预览'}</p>
              <div className="am-msg-labels">{m.category!=='other'&&!m.virtual_folder_id&&categories[m.category]&&<span className={'am-chip am-cat-'+m.category} data-sh-tone={categoryTones[m.category]}>{categories[m.category]}</span>}{(m.ai_priority??m.importance)>=2&&<span className="am-chip" data-sh-tone="important">重要</span>}{isSpam(m)&&<span className="am-chip am-spam" data-sh-tone="warning">垃圾箱来源</span>}{m.deadline&&<span className="am-chip am-deadline" data-sh-tone="warning"><Clock3 size={11}/>{m.deadline}</span>}{m.ai_category&&m.ai_category!=='other'&&m.ai_category!==m.category&&!m.virtual_folder_id&&<span className="am-chip am-ai-label" data-sh-tone="accent">AI：{categories[m.ai_category]||m.ai_category}</span>}
              
              {m.virtual_folder_id&&folders.find(f=>f.id===m.virtual_folder_id)&&<span className="am-chip am-folder-chip"><Folder size={10}/>{folders.find(f=>f.id===m.virtual_folder_id)?.name}</span>}
              {(m.user_labels||[]).slice(0,3).map(tag=><span key={tag} className="am-chip am-user-tag">{tag}</span>)}
              {m.user_note&&<span className="am-chip am-note-icon" title="有备注"><StickyNote size={11}/></span>}</div>
            </button>)}
          </div>
          <div className="am-pager"><button type="button" disabled={page===0} onClick={()=>setPage(n=>Math.max(0,n-1))}>上一页</button><span>{total?Math.min(page*PAGE_SIZE+1,total)+'–'+Math.min((page+1)*PAGE_SIZE,total):'0'} / {total}</span><button type="button" disabled={!canGoNext} onClick={()=>setPage(n=>n+1)}>下一页</button></div>
        </aside>
        <div className="am-pane-divider" role="separator" tabIndex={0} aria-orientation="vertical"
          aria-label="调整邮件列表与阅读区宽度" aria-valuemin={25} aria-valuemax={70} aria-valuenow={Math.round(listRatio*100)}
          onPointerDown={e=>pointerStart('outer',e)} onPointerMove={e=>pointerMove('outer',e)}
          onPointerUp={pointerStop} onPointerCancel={pointerStop} onKeyDown={e=>dividerKey('outer',e)}/>
        <article className="am-reader" ref={readerRef}>
          {!active?<div className="am-reader-empty"><FileText size={28}/><strong>选择一封邮件</strong></div>:<>
            <button type="button" className="am-back" onClick={()=>setMobileDetail(false)}><ArrowLeft size={15}/> 返回列表</button>
            <div className="am-reader-top">
              {(active.category!=='other'&&categories[active.category]||isSpam(active))&&<div className="am-reader-heading-row">
                <div className="am-reader-subtype">
                  {active.category!=='other'&&categories[active.category]&&<span className={'am-chip am-cat-'+active.category} data-sh-tone={categoryTones[active.category]}>{categories[active.category]}</span>}
                  {isSpam(active)&&<span className="am-chip am-spam" data-sh-tone="warning">原垃圾箱邮件</span>}
                </div>

              </div>}
              <h3>{active.subject||'（无主题）'}</h3>
            </div>
            <div className="am-reader-byline"><b>{active.sender_name||active.sender_address||'未知发件人'}</b><time>{niceDate(active.received_at)}</time>
              <details className="am-mail-identity" key={active.id}><summary>信封信息</summary><dl>
                <div><dt>发件地址</dt><dd>{active.sender_address||'未提供'}</dd></div>
                <div><dt>来源邮箱</dt><dd>{selectedAccount?.address||'未知'} · {active.first_folder}</dd></div>
                <div><dt>保存方式</dt><dd>{active.storage_tier==='index'?'仅索引':active.storage_tier==='text'?'正文 · 不存附件':active.cloud_archive_path?'完整原文归档':'正文记录'}</dd></div>
              </dl></details>
              {selectedSource&&<a className="am-source-webmail" href={selectedSource.href} target="_blank" rel="noopener noreferrer"><ExternalLink size={13}/> {selectedSource.label}</a>}
                          <div className="am-reader-actions" aria-label="阅读操作">
                <button type="button" className="am-reader-focus-toggle"
                  aria-pressed={readerFocus} onClick={()=>setReaderFocus(value=>!value)}
                  title={readerFocus?'恢复邮件列表':'展开阅读区，便于直接截图'}>
                  {readerFocus?'返回分栏':'专注阅读'}
                </button>
                <button type="button" aria-pressed={translationVisible} disabled={!bodyReadyForSelection||bodyLoading||fullLoading} onClick={toggleComparison}><Languages size={14}/>对照</button>
                {translationVisible&&<><label className="am-lang-label"><select aria-label="译文语言" value={translationLang} onChange={e=>changeTranslationLanguage(e.target.value as 'zh'|'en')}><option value="zh">中文</option><option value="en">English</option></select></label>
                {!currentTranslation&&!sameLanguage&&<button type="button" disabled={translationLoading||bodyLoading||!displayBody} onClick={()=>translationStatus==='pending'||translationStatus==='needs_review'?void checkCachedDocument():void runTranslation(translationLang,plainTranslateAvailable,translationStatus==='retry_required',translationStatus==='continue')}>{translationLoading?'翻译中…':translationStatus==='pending'||translationStatus==='needs_review'?'查看译文':translationStatus==='continue'?'继续翻译':plainTranslateAvailable?'翻译正文':translationError?'重试翻译':isSecurityMail?'遮蔽后翻译':'翻译此邮件'}</button>}
                {currentTranslation&&<button type="button" aria-pressed={translationOnly} onClick={()=>setTranslationOnly(v=>!v)}>{translationOnly?'双栏':'只看译文'}</button>}</>}
                <button type="button" disabled={!active.sender_address} onClick={()=>compose(true)}>回复</button>
                {active.cloud_archive_path&&<button type="button" disabled={fullLoading||fullOriginal?.id===active.id} onClick={()=>void openFullOriginal()}>{fullLoading?'读取中…':fullOriginal?.id===active.id?'完整原文':'查看完整原文'}</button>}
              </div>
            </div>
            {active.deadline&&<div className="am-deadline-note" data-sh-tone="warning"><Clock3 size={17}/> 截止日期：<strong>{active.deadline}</strong></div>}
            {(active.ai_category||active.ai_summary)&&<details className="am-supporting" key={'ai-'+active.id}><summary><Sparkles size={14}/>邮件分析</summary>
              {active.ai_category&&<p>建议分类：{categories[active.ai_category]||active.ai_category}</p>}
              {active.ai_summary&&<p>{readableMailText(active.ai_summary)}</p>}
              {active.ai_tags?.length? <p>{active.ai_tags.join(' · ')}</p>:null}
              {active.ai_action&&<p>{active.ai_action}</p>}</details>}
            {suggestedPaper&&<div className="am-link-suggestion">
              <div><Link2 size={16}/><span>根据稿件编号，可能关联：<strong>{suggestedPaper.title}</strong></span></div>
              <button type="button" disabled={busy==='message'} onClick={()=>void saveMessage({paper_id:suggestedPaper.id})}>确认关联</button>
            </div>}

            <div className="am-reader-content">
              {translationVisible&&translationLoading&&translationProgress&&<small role="status">已完成 {translationProgress.done}/{translationProgress.total} 段</small>}
              <div ref={innerRef} style={translationVisible?{'--am-original-width':(translationRatio*100).toFixed(2)+'%'} as CSSProperties:undefined}
                className={translationVisible?'am-parallel-text'+(translationOnly?' am-translation-only':''):'am-single-text'}>
                <div className="am-original-col"><strong>原文{currentDocument?.omitted_images? ' · 部分图片不可用':''}</strong>{bodyLoading?<p className="am-document-placeholder" role="status">正在读取邮件正文…</p>:currentDocument?<MailStructuredDocument document={currentDocument}/>:displayBody?<MailDocument blocks={displayView.blocks}/>:<p>无可读取的正文</p>}{displayView.links.length>0&&<details className="am-document-links"><summary>原邮件链接 · {displayView.links.length}</summary>{displayView.links.map((l,i)=><a key={i} href={l.href} target="_blank" rel="noopener noreferrer nofollow">{l.label} ↗</a>)}</details>}</div>
                {translationVisible&&<div className="am-parallel-divider" role="separator" tabIndex={0}
                   aria-label="调整原文与译文宽度" aria-orientation="vertical"
                   aria-valuemin={25} aria-valuemax={70} aria-valuenow={Math.round(translationRatio*100)}
                   onPointerDown={e=>pointerStart('inner',e)} onPointerMove={e=>pointerMove('inner',e)}
                   onPointerUp={pointerStop} onPointerCancel={pointerStop} onKeyDown={e=>dividerKey('inner',e)}/>}
                 {translationVisible&&<div className="am-translation-col"><strong>译文 · {translationLang==='zh'?'中文':'English'} {currentTranslation?.redacted?'· 已隐藏敏感信息':currentTranslation?.unchangedLanguage?'· 原文语言一致':currentTranslation?.model_name?'· '+currentTranslation.model_name:''}</strong>
                  {currentTranslation&&currentMap&&currentDocument?<MailStructuredDocument document={currentDocument} mapping={currentMap}/>:currentTranslation?.translated_text?<MailDocument blocks={readableMailView(modelMailText(readableMailText(currentTranslation.translated_text))).blocks}/>:<p role={translationError&&translationStatus!=='pending'&&translationStatus!=='continue'?'alert':'status'}>{currentTranslation?.unchangedLanguage?'原文语言一致，无需翻译':sameLanguage?'原文已是中文，无需翻译':translationLoading?'正在翻译邮件…':translationError||'等待翻译'}</p>}</div>}
              </div>
            </div>
            <details key={'tools-'+active.id} className="am-supporting"><summary><Folder size={14}/> 整理、备注与关联投稿</summary>
            <div className="am-annotation-panel">
              <div className="am-annotation-title"><StickyNote size={15}/>备注与跨邮箱整理</div>
              <div className="am-annotation-grid">
                <label><Folder size={13}/> 虚拟文件夹
                  <select value={active.virtual_folder_id||''} disabled={busy==='message'} onChange={e=>void saveMessage({virtual_folder_id:e.target.value||null})}>
                    <option value="">未整理</option>{folders.map(folder=><option key={folder.id} value={folder.id}>{folder.name}</option>)}
                  </select>
                </label>
                <div className="am-label-chooser"><span><Tag size={13}/> 自定义标签</span>
                  <div>{labels.length?labels.map(t=><button type="button" key={t.id} disabled={busy==='message'}
                    className={(active.user_labels||[]).includes(t.name)?'selected':''}
                    onClick={()=>void toggleLabel(t.name)} style={{'--tag-color':t.color} as CSSProperties}>
                    <span className="am-color-point" style={{background:t.color}}/>{t.name}{(active.user_labels||[]).includes(t.name)&&<Check size={12}/>}</button>):
                    <button type="button" onClick={()=>{setMoreFilters(true);setManageCollections(true)}}>先在顶部「整理」中新建标签</button>}</div>
                </div>
              </div>
              <label className="am-note-editor">私人备注
                <textarea rows={2} maxLength={10000} value={noteDraft} onChange={e=>setNoteDraft(e.target.value)}
                  placeholder="记录回复计划、处理进度、稿件关联线索……"/>
              </label>
              <div className="am-annotation-save"><button type="button" disabled={busy==='message'||noteDraft===(active.user_note||'')}
                onClick={()=>void saveMessage({user_note:noteDraft})}><Check size={14}/>保存备注</button></div>
            </div>
            <div className="am-review-controls">
              <label>学术邮件类型<select value={active.category} disabled={busy==='message'} onChange={e=>void saveMessage({category:e.target.value})}>{Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
              {active.category==='review_invite'&&<label>审稿处理状态<select value={active.review_response||'pending'} disabled={busy==='message'} onChange={e=>void saveMessage({review_response:e.target.value})}>{Object.entries(responseLabels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>}
              <label><Link2 size={13}/> 关联投稿<select value={active.paper_id||''} disabled={busy==='message'} onChange={e=>void saveMessage({paper_id:e.target.value||null})}><option value="">暂不关联稿件</option>{papers.map(p=><option value={p.id} key={p.id}>{p.title} · {p.journal||p.manuscript_no||'未指定期刊'}</option>)}</select></label>
            </div></details>
          </>}
        </article>
      </section>
    </>:workspace==='accounts'?<section className="mail-settings-shell ms-account-settings">
      <header className="mail-settings-top"><h3>邮箱连接与同步</h3><button type="button" className="ms-control ms-control-primary" onClick={()=>setShowAdd(true)}><Plus size={15}/> 添加邮箱</button></header>
      {showAdd&&<div className="am-account-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&busy===null)setShowAdd(false)}}>
        <div className="am-account-dialog am-account-add-dialog" role="dialog" aria-modal="true" aria-label="添加邮箱">
        {feedback}
         <header className="am-dialog-header"><strong>添加邮箱</strong><button type="button" aria-label="关闭添加邮箱" onClick={()=>setShowAdd(false)}><X size={18}/></button></header>
         <div className="am-form-panel"><strong>邮箱账户信息</strong><div className="am-add-form">
        <label>邮箱地址<input type="email" placeholder="name@stu.xju.edu.cn" value={newAddress} onChange={e=>setNewAddress(e.target.value)} autoComplete="email"/></label>
        <label>服务商<select value={newProvider} onChange={e=>setNewProvider(e.target.value)}><option value="coremail">Coremail（新疆大学 / CUGB）</option><option value="qq">QQ 邮箱</option><option value="126">126 邮箱</option><option value="gmail">Gmail（应用专用密码）</option><option value="outlook">Outlook / Hotmail（Microsoft OAuth2）</option><option value="other">其他邮箱（自定义 IMAP/SMTP）</option></select></label>
        <button type="button" className="am-main-button" disabled={busy!==null} onClick={()=>void addAccount()}>保存账户</button><button type="button" className="am-quiet-button" onClick={()=>setShowAdd(false)}>取消</button>
      </div></div></div></div>}
      <div className="am-account-overview ms-account-list" aria-label="多邮箱连接概览">
        {accounts.length===0&&<div className="am-empty"><Mail size={24}/>尚未添加任何邮箱</div>}
        {accounts.map(a=>{
          const stats=accountProgress[a.id]
          const home=webmailHome(a)
          const status=describeStatus(a)
          const showState=(!a.enabled||a.cloud_state!=='ready'||activeMailLease(a)||!!(a.next_attempt_at&&a.last_error))
          const manualOutlook=a.provider==='outlook'&&a.cloud_state==='not_configured'&&!!a.last_sync_at
          return <article key={a.id} className="am-account-summary ms-account" data-state={!a.enabled?'paused':a.cloud_state}>
           <div className="ms-account-identity">
            <AccountLogo account={a}/>
            <div><strong className="ms-account-title">{logoLabel(a)}</strong><small className="ms-account-address">{a.address}</small></div>
           </div>
           <div className="ms-account-activity">
            {showState&&<span className="ms-account-status">{status}</span>}
            <span>归档 <b>{stats?.archived_count??0}</b> 封 <span>（完整 {stats?.full_count??0} · 轻量 {(stats?.text_count??0)+(stats?.index_count??0)}）</span></span>
            {a.last_sync_at&&<span>{manualOutlook?'上次归档 ':'成功同步 '}<time dateTime={a.last_sync_at}>{niceDate(a.last_sync_at)}</time></span>}
            {stats?.last_added_at&&<span>上次新增 {stats.last_added_count} 封 · <time dateTime={stats.last_added_at}>{niceDate(stats.last_added_at)}</time></span>}
            {manualOutlook&&<small className="ms-account-note">ChatGPT 手动归档；网站自动同步尚未授权</small>}
            {!manualOutlook&&stats&&!stats.history_complete&&!!(stats.scanned_folders||a.last_scanned_folders)&&
             <small className="ms-account-note">历史归档进行中 · 已记录 {stats.scanned_folders}/{a.last_scanned_folders||0} 个文件夹</small>}
            {(syncReceipt[a.id]||a.last_error)&&<small className="ms-account-note" role="status">
              {syncReceipt[a.id]||mailProblem(a.last_error).message}
              {a.next_attempt_at&&!activeMailLease(a)&&a.consecutive_failures>0?' · 下次尝试 '+niceDate(a.next_attempt_at):''}</small>}
           </div>
           <div className="ms-account-actions">
            {canCollect(a)&&<button type="button" className="ms-control ms-control-primary" disabled={busy!==null} onClick={()=>void manualSync(a.id)}>
              <RefreshCw size={14}/>{busy==='sync-'+a.id?'正在检查…':a.cloud_state==='error'?'重连并收取':'立即收取'}</button>}
            {a.provider==='outlook'&&['error','not_configured'].includes(a.cloud_state)&&
             <button type="button" className="ms-control ms-control-primary" disabled={busy!==null} onClick={()=>openConnection(a)}>
              <KeyRound size={14}/>Microsoft 授权</button>}
            {home&&<a className="ms-control" href={home} target="_blank" rel="noopener noreferrer">打开原邮箱 <ExternalLink size={13}/></a>}
            <button type="button" className="ms-control" onClick={()=>openAccountSettings(a)}><Settings2 size={14}/> 设置</button>
           </div>
          </article>
        })}
      </div>

      {detailAccountId&&<div className="am-account-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)closeAccountSettings()}} onKeyDown={e=>{if(e.key==='Escape')closeAccountSettings()}}>
       <div className="am-account-dialog" role="dialog" aria-modal="true" aria-label="邮箱详情与设置">
        <header className="am-dialog-header"><strong>邮箱详情与设置</strong><button type="button" aria-label="关闭邮箱设置" disabled={busy!==null} onClick={closeAccountSettings}><X size={18}/></button></header>
        {(error||warning||notice)&&<div className="am-dialog-feedback" role={error?'alert':'status'}>{error||warning||notice}</div>}
        <div className="am-account-list">
        {accounts.length===0&&<div className="am-empty"><Mail size={24}/>尚未添加任何邮箱</div>}
        {accounts.filter(a=>a.id===detailAccountId).map(a=><section key={a.id} className="am-account-card" data-provider={a.provider}>
          <div className="am-account-heading"><div className="am-account-mark am-brand-mark"><AccountLogo account={a}/></div>
             <div className="am-account-name"><strong>{logoLabel(a)}</strong><small>{a.address} · {providerLabels[a.provider]||a.provider}</small></div>
             {(a.cloud_state!=='ready'||!a.enabled)&&<span className={'am-account-state '+(a.cloud_state==='error'?'error':'')}>{describeStatus(a)}</span>}</div>
          <div className="am-account-data">
              <div><span>上次成功检查</span><strong>{niceDate(a.last_sync_at)}</strong></div>
              <div><span>最近检查 / 本次新增</span><strong>{niceDate(a.last_checked_at)} · 新增 {a.last_processed||0} 封</strong></div>
              <div><span>{a.provider==='outlook'?'Microsoft Graph / 文件夹':'服务器 / 扫描文件夹'}</span>
               <strong>{a.provider==='outlook'?'Graph OAuth2':a.imap_host||'尚未设置'} · {a.last_scanned_folders||0} 个</strong></div>
            </div>
            {a.cloud_state==='error'&&<p className="am-account-retry"><AlertCircle size={14}/> 最近采集中断；此前归档保留。{canCollect(a)?'可用已有授权立即检查，无需重填。':'此账户当前不能直接重试。'}</p>}
          {a.last_error&&<p className="am-account-error"><AlertCircle size={14}/>{mailProblem(a.last_error).message}</p>}
          <div className="am-brand-editor am-inline-brand-editor">
            <label>来源简称<input maxLength={18} value={brandShort} onChange={e=>setBrandShort(e.target.value)} placeholder="例如：新大教工邮箱、CUGB"/></label>
            <label>图标文字 / Emoji<input maxLength={8} value={brandSymbol} onChange={e=>setBrandSymbol(e.target.value)} placeholder={accountBrandSymbol({...a,logo_symbol:''})}/></label>
            <label>自定义图标图片地址<input value={brandUrl} onChange={e=>setBrandUrl(e.target.value)} placeholder="HTTPS 图片地址（可选）"/></label>
          </div>
          <div className="am-account-actions am-inline-account-actions">
            <button type="button" className="am-brand-save" disabled={busy!==null} onClick={()=>void saveBrand(a)}>{busy==='brand'?'保存中…':'保存来源标识'}</button>
            {brandReceipt&&<span className="am-brand-receipt" role={brandReceipt==='已保存'?'status':'alert'}>{brandReceipt}</span>}
            {syncReceipt[a.id]&&<span className="am-account-receipt" role="status">{syncReceipt[a.id]}</span>}
            {isSupported(a)?<>
              {maySetup(a)&&<button type="button" onClick={()=>setupAccount(a)}><Settings2 size={14}/>配置收发信</button>}
              {canCollect(a)&&<button type="button" disabled={busy!==null} onClick={()=>void manualSync(a.id)}><RefreshCw size={14}/>{busy==='sync-'+a.id?'检查中…':'立即检查并收取'}</button>}
            </>:a.provider==='outlook'?<>
              <button type="button" onClick={()=>showOutlook(a)}><KeyRound size={14}/>{a.cloud_state==='ready'?'管理 Microsoft 授权':'连接 Microsoft 账户'}</button>
              {a.enabled&&a.cloud_state==='ready'&&<button type="button" disabled={busy!==null}
               onClick={()=>void manualSync(a.id)}><RefreshCw size={14}/> 立即同步 Graph</button>}
              {a.cloud_state==='ready'&&<button type="button" disabled={busy!==null}
               onClick={()=>void disconnectOutlook(a)}>断开授权</button>}
            </>:<span>该服务商需要 OAuth2 授权，尚未连接。</span>}
          </div>
          {a.provider==='outlook'&&oauthPanelId===a.id&&<div className="am-oauth-panel">
            <div className="am-oauth-panel-head"><div className="am-oauth-icon"><KeyRound size={18}/></div>
             <div><strong>Microsoft 官方账户授权</strong>
               <p>以 Microsoft Graph 读取所有文件夹（包括垃圾邮件），并在明确确认后发送邮件。无需邮箱密码，也不需要始终开着电脑。</p></div></div>
            <div className="am-oauth-form">
              <button type="button" className="am-main-button" disabled={busy!==null}
               onClick={()=>void startOutlook(a)}>{busy==='oauth-'+a.id?'申请中…':'使用 Microsoft 账户授权'}</button>
              <small>在微软设备登录页授权。</small>
            </div>
            <details className="am-oauth-help"><summary>高级设置 · Microsoft 公共应用客户端 ID</summary>
              <label>客户端 ID（站点管理员可统一配置；个人一般不用填写）
                <input value={oauthClientId} onChange={e=>setOauthClientId(e.target.value)}
                  placeholder="站点尚未统一配置时，由应用管理员提供" spellCheck={false}/></label>
              <p>网站运营者需先在 Microsoft Entra 注册公共客户端（设备代码授权），并在服务端配置 MAIL_MICROSOFT_CLIENT_ID；仅此配置步骤需访问 Entra。允许个人账户与工作/学校账户，委托权限 User.Read、Mail.Read、Mail.Send、offline_access。</p>
              <a href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade" target="_blank" rel="noopener noreferrer">管理员注册入口</a>
            </details>
            {oauth?.accountId===a.id&&<div className="am-device-auth" aria-live="polite">
              <span>微软设备登录验证码（临时）</span><strong>{oauth.userCode}</strong>
              <div><button type="button" className="am-quiet-button" onClick={()=>void navigator.clipboard.writeText(oauth.userCode)}>
                <Copy size={14}/> 复制验证码</button>
                <a className="am-main-button" href={oauth.verificationUri} target="_blank" rel="noopener noreferrer">
                 <ExternalLink size={14}/> 打开微软授权页</a></div>
              <small>有效期剩余 {Math.max(0,Math.ceil((oauth.expiresAt-Date.now())/60000))} 分钟</small>
            </div>}
            {a.cloud_state==='ready'&&<p className="am-oauth-connected"><CheckCircle2 size={15}/>
              已授权：{a.oauth_identity||a.address} · Microsoft Graph 读取及发送邮件</p>}
          </div>}
          {setupId===a.id&&<div className="am-form-panel am-config-form">
            <div className="am-section-heading"><strong>收发信配置</strong><button type="button" className="am-quiet-button" disabled={busy!==null} onClick={()=>void discover(a.id)}>自动发现服务器</button></div>
            <p>可使用官方参数或 DNS SRV 建议。仅允许加密连接：IMAP 993/SSL、143/STARTTLS；SMTP 465/SSL、587/STARTTLS。当前云端运行环境不支持 SMTP 587/25 出站，请选 465/SSL。</p>
            {a.address.toLowerCase().endsWith('@email.cugb.edu.cn')&&<div className="am-cugb-preset">
              <button type="button" className="am-quiet-button" onClick={()=>{
                setImapHost('imap.email.cugb.edu.cn');setSmtpHost('smtp.email.cugb.edu.cn');
                setImapPort(993);setSmtpPort(465);setImapSecurity('ssl');setSmtpSecurity('ssl')
              }}>填入 CUGB 官方 IMAP / SMTP（993 / 465）</button>
              <button type="button" className="am-quiet-button" onClick={()=>{
                setImapHost('www.email.cugb.edu.cn');setSmtpHost('www.email.cugb.edu.cn');
                setImapPort(993);setSmtpPort(465);setImapSecurity('ssl');setSmtpSecurity('ssl')
              }}>学校公开指南备选（www.email）</button>
              <a href="https://www.cugb.edu.cn/yxsy" target="_blank" rel="noopener noreferrer">学校配置指南</a>
              <small>认证失败时，请核对完整邮箱地址和客户端授权码。</small>
            </div>}
            {!!suggestions.length&&<div className="am-server-suggestions">{suggestions.map((s,i)=>
              <button type="button" key={s.type+s.host+i} onClick={()=>{
                if(s.type==='imap'){setImapHost(s.host);setImapPort(s.port);setImapSecurity(s.security)}
                else{setSmtpHost(s.host);setSmtpPort(s.port);setSmtpSecurity(s.security)}
              }}><span>{s.type.toUpperCase()}</span> {s.host}:{s.port} · {s.security==='ssl'?'SSL/TLS':'STARTTLS'} <small>{s.source}</small></button>)}</div>}
            <div className="am-server-grid">
              <fieldset className="am-server-fieldset"><legend>收信 · IMAP</legend>
                <label>协议<select disabled><option>IMAP（同步文件夹及垃圾箱）</option></select></label>
                <label>服务器<input value={imapHost} onChange={e=>setImapHost(e.target.value)} placeholder="如 mail.xju.edu.cn"/></label>
                <div className="am-server-pair"><label>端口<select value={imapPort} onChange={e=>{const p=Number(e.target.value);setImapPort(p);setImapSecurity(p===993?'ssl':'starttls')}}><option value={993}>993</option><option value={143}>143</option></select></label>
                  <label>安全连接<select value={imapSecurity} onChange={e=>{setImapSecurity(e.target.value);setImapPort(e.target.value==='ssl'?993:143)}}><option value="ssl">SSL/TLS</option><option value="starttls">STARTTLS</option></select></label></div>
                <label>登录用户名<input value={imapUsername} onChange={e=>setImapUsername(e.target.value)} placeholder={a.address}/></label>
              </fieldset>
              <fieldset className="am-server-fieldset"><legend>发信 · SMTP</legend>
                <label>协议<select disabled><option>SMTP（发信及回复）</option></select></label>
                <label>服务器<input value={smtpHost} onChange={e=>setSmtpHost(e.target.value)} placeholder="如 smtp.qq.com"/></label>
                <div className="am-server-pair"><label>端口<select value={smtpPort} onChange={e=>{const p=Number(e.target.value);setSmtpPort(p);setSmtpSecurity(p===465?'ssl':'starttls')}}><option value={465}>465</option><option value={587}>587</option></select></label>
                  <label>安全连接<select value={smtpSecurity} onChange={e=>{setSmtpSecurity(e.target.value);setSmtpPort(e.target.value==='ssl'?465:587)}}><option value="ssl">SSL/TLS</option><option value="starttls">STARTTLS</option></select></label></div>
                <label>登录用户名<input value={smtpUsername} onChange={e=>setSmtpUsername(e.target.value)} placeholder={a.address}/></label>
              </fieldset>
            </div>
            <div className="am-credential-editor">
              <label>IMAP 授权码 / 客户端密码<input type="password" value={appPassword} onChange={e=>setAppPassword(e.target.value)} autoComplete="new-password" placeholder={a.imap_host?'已加密保存，留空保持':'请填写 IMAP 授权码'}/></label>
              <label className="am-option"><input type="checkbox" checked={smtpUseImapCredential} onChange={e=>setSmtpUseImapCredential(e.target.checked)}/> SMTP 与 IMAP 共用授权码</label>
              {!smtpUseImapCredential&&<label>独立 SMTP 授权码<input type="password" value={smtpPassword} onChange={e=>setSmtpPassword(e.target.value)} autoComplete="new-password"
                placeholder={a.smtp_has_separate_key?'已加密保存，留空保持':'请输入独立 SMTP 密码或授权码'}/></label>}
            </div>
            <div className="am-add-form">
              <button type="button" className="am-main-button" disabled={busy!==null||!imapHost||(!a.imap_host&&!appPassword)} onClick={()=>void saveConfiguration()}>{busy==='configure'?'连接验证中…':'保存并测试连接'}</button>
              <button type="button" className="am-quiet-button" onClick={()=>{setSetupId(null);setAppPassword('');setSuggestions([])}}>关闭</button></div>
            {!!Object.keys(connectionResults).length&&<div className="am-test-results">{Object.entries(connectionResults).map(([key,result])=><div key={key} className={result.ok?'ok':'error'}><strong>{key.toUpperCase()} {result.ok?'连接成功':'连接失败'}</strong><span>{result.message}</span></div>)}</div>}
          </div>}
        </section>)}
        </div></div></div>}
    </section>:<MailPersonalization key={userId} userId={userId} settings={pref?.user_id===userId?pref:null} busy={busy!==null} onUpdate={savePref} onSaveKey={saveAIKey} onToast={showToast} onRefresh={loadMetadata}/>}
    {showCompose&&<div className="am-compose-backdrop" role="dialog" aria-modal="true" aria-label="撰写邮件">
      <div className="am-compose">
        {feedback}
        <header><strong>撰写邮件</strong><button type="button" disabled={busy==='send'} onClick={()=>setShowCompose(false)} aria-label="关闭"><X size={17}/></button></header>
        <label>发件邮箱<select value={composeAccount} onChange={e=>setComposeAccount(e.target.value)}>
          <option value="">请选择已授权发信的邮箱</option>
          {accounts.filter(a=>a.enabled&&(!!a.smtp_host||(a.provider==='outlook'&&a.cloud_state==='ready'))).map(a=><option value={a.id} key={a.id}>{a.address}</option>)}
        </select></label>
        <label>收件人<input type="email" value={composeTo} onChange={e=>setComposeTo(e.target.value)} placeholder="person@example.com"/></label>
        <label>主题<input value={composeSubject} onChange={e=>setComposeSubject(e.target.value)} placeholder="邮件主题"/></label>
        <label>正文<textarea rows={11} value={composeBody} onChange={e=>setComposeBody(e.target.value)} placeholder="输入纯文本邮件…"/></label>
        <section className="am-compose-attachments" aria-label="邮件附件">
          <label className="am-attachment-picker"><FileText size={15}/> 添加附件<input aria-label="添加附件" type="file" multiple disabled={busy!==null} onChange={e=>{addComposeFiles(e.target.files);e.target.value=''}}/></label>
          <small>{composeFiles.length} 个附件 · {(composeFiles.reduce((n,f)=>n+f.size,0)/1024/1024).toFixed(2)} / 2 MiB</small>
          {composeFiles.map((file,index)=><div className="am-attachment-row" key={`${file.name}-${index}`}><FileText size={14}/><span title={file.name}>{file.name}</span><small>{Math.ceil(file.size/1024)} KB</small><button type="button" aria-label={`移除 ${file.name}`} disabled={busy!==null} onClick={()=>setComposeFiles(old=>old.filter((_,i)=>i!==index))}><X size={14}/></button></div>)}
        </section>
        <footer><span>使用选定邮箱的 SMTP / Microsoft Graph；发送前需确认。</span>
          <button type="button" className="am-quiet-button" disabled={busy==='send'} onClick={()=>setShowCompose(false)}>取消</button>
          <button type="button" className="am-main-button" disabled={!composeAccount||!composeTo.trim()||!composeSubject.trim()||!composeBody.trim()||busy!==null} onClick={()=>void sendMail()}>{busy==='send'?'发送中…':'确认并发送'}</button>
        </footer>
      </div>
    </div>}
    {workspace!=='inbox'&&<footer className="am-footer"><Archive size={13}/> 邮件正文只作为不可信资料处理，不执行其中的操作指令；识别结果不会自动改写投稿状态。</footer>}
  </main>
}
