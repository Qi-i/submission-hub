import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const ui=read('src/components/AcademicMailCenter.tsx')
const sourceLinks=read('src/lib/mail-source-link.ts')
const settings=read('src/components/MailPersonalization.tsx')
const translator=read('supabase/functions/mail-translate/index.ts')
const atxPolicy=read('supabase/functions/_shared/mail-auto-policy.mjs')
const atxSql=read('supabase/candidates/20261231_mail_translate_owner_budget.sql')
const pinnedTransport=read('supabase/functions/mail-auto-translate/pinned-https.mjs')
const chunkSchema=read('supabase/042_mail_resumable_translation.sql')
const cfg=read('supabase/functions/mail-config/index.ts')
const oauth=read('supabase/functions/mail-outlook-oauth/index.ts')
const collector=read('supabase/functions/mail-cloud-collector/index.ts')
const cron=read('supabase/038_mail_due_only_cron.sql')
const noRetry=read('supabase/039_mail_manual_error_recovery.sql')
const uiStyles=read('src/components/AcademicMailCenter.css')
const sql=read('supabase/036_mail_gpt_on_demand.sql')
const realtime=read('supabase/037_mail_realtime_inserts.sql')
const providerProbe=read('supabase/functions/mail-model-probe/index.ts')
const tests=[
 ['MagicZotero tests require secret cron token and an existing free account',
  providerProbe.includes("mail_check_cron_token")&&providerProbe.includes(".eq('declared_free',true)")&&
  providerProbe.includes(".eq('allow_paid',false)")&&providerProbe.includes("mail_read_endpoint_key")],
 ['MagicZotero diagnostics do not expose the API key or email contents',
  !providerProbe.includes('json?.choices?.[0]?.message?.content}')&&
  providerProbe.includes('synthetic=medium')&&providerProbe.includes("network_error:true")],
 ['Transient or ambiguous model errors never retry silently; verified unsent chunks retry explicitly',
  translator.includes("rpc('mail_atx_begin_dispatch'")&&translator.includes("payload.action==='retry_plain'")&&translator.includes("return unavailable('needs_review')")&&translator.includes('providerFailure(error)')&&!translator.includes('fetchWithConnectionRetry')],
 ['Outlook manual connector imports are distinguished from Graph OAuth',
  ui.includes('ChatGPT 手动归档')&&ui.includes('网站自动同步尚未授权')],

 ['Explicit comparison opens and starts the manual Translate route once; automatic requests use an isolated feature-gated endpoint',ui.includes('onClick={toggleComparison}')&&ui.includes('if(!translationError)void runTranslation()')&&ui.includes('translationInFlight.current===key||translationResult.current===key')&&ui.includes('capabilities.translate_only!==true')&&ui.includes("callFunction('mail-auto-translate',{action:'auto_important'")&&ui.includes('capabilities.auto_important!==true')&&!ui.includes('if(translationVisible&&active)void runTranslation()')],
 ['Translation uses versioned server-side SHA-validated source',translator.includes('cached.data?.source_hash===sourceHash')&&translator.includes("hash(JSON.stringify(['translate-only-plain-v2',BODY_FORMAT,TRANSLATION_FORMAT,ctx.snapshot,ctx.ep,ctx.rev,ctx.url_digest,uid,id,lang,source]")&&!ui.includes("supabase.from('mail_translations')")],
 ['Concurrent mailbox refreshes discard stale results',
   ui.includes('const metadataSequence = useRef(0)')&&
   ui.includes('const sequence = ++metadataSequence.current')&&
   ui.includes('if (sequence !== metadataSequence.current || activeOwner.current!==userId) {if(strict)throw')],
 ['Switching translation language cancels old result',ui.includes('stopTranslation();setTranslationLang(target);void runTranslation(target)')&&ui.includes('return ()=>{translationJob.current++}')],
 ['MagicZotero preset uses stated model and endpoint only',settings.includes('https://gpt.magiczotero.top/v1/chat/completions')&&settings.includes('magic-translate-gpt')&&settings.includes('setEndpointKey(\'\')')],
 ['Custom shared route requires explicit selection after successful test',settings.includes("e.declared_free&&e.key_ready&&e.last_test_status==='ok'")&&settings.includes("'设为公共默认'")&&!settings.includes('测试通过，已设为默认翻译模型')],

 ['Mail translation uses configured global limit and preserves full source',
  atxSql.includes('least(coalesce(ai_daily_limit,0),50)')&&atxSql.includes('mail_claim_ai_slot(p_owner,lim)')&&translator.includes('p_manual:true,p_retry:retry')&&!translator.includes('source.slice(0,8500)')],
 ['Full mail translation is chunked and resumable',
  translator.includes('chunksOf(source)')&&translator.includes('chunkIndex')&&
  translator.includes('mail_translation_chunks')&&ui.includes('已完成 ')&&ui.includes('chunk_index:index')],
 ['Long translations have dynamic output budget and no 25k result truncation',
  translator.includes('maxTokens:translationTokenBudget([{text:excerpt}],lang,false)')&&atxPolicy.includes('return Math.min(6500,Math.max(1800,')&&chunkSchema.includes('drop constraint if exists mail_translations_translated_text_check')],
 ['Provider 429, credit and local budget restrictions have distinct safe error codes and no replay',
  pinnedTransport.includes("status===429?'provider_rate_limit'")&&pinnedTransport.includes("status===402?'provider_credit_limit'")&&translator.includes("failure_source:'local',failure_code:'local_gate'")&&translator.includes("unavailable('needs_review',providerFailure(error))")],

 ['Background collection excludes failed accounts',collector.includes("query=query.eq('cloud_state','ready')")&&noRetry.includes("cloud_state = 'ready'")],
 ['Failure stops retries and retains last successful timestamp',collector.includes("next_attempt_at:null,last_processed:0")&&!collector.includes("retryAfter")&&noRetry.includes("set next_attempt_at=null")],
 ['Failed mailboxes may be checked manually without renewed password',collector.includes("query=query.eq('user_id',userId).eq('id',preferred).in('cloud_state',['ready','error'])")],
 ['UI distinguishes last success from newly imported count',ui.includes('最近检查 / 本次新增')&&ui.includes('上次新增 ')&&ui.includes('成功同步 ')&&ui.includes('最近采集中断')],
 ['Per-account dialog does not inherit two-column grid',uiStyles.includes('.am-account-dialog .am-account-list')&&uiStyles.includes('grid-template-columns:minmax(0,1fr)')],
 ['Mail progress shows archive totals, last additions and historical backfill',ui.includes("mail_account_progress")&&ui.includes("archived_count")&&ui.includes("last_added_at")&&ui.includes("history_complete")],
 ['No remote image previews or untrusted markup; explicit safe links only',!ui.includes('src={account.logo_url}')&&ui.includes('readableMailView(activeBody')&&ui.includes('rel="noopener noreferrer nofollow"')&&!ui.includes('dangerouslySetInnerHTML')],
 ['Source mailbox opens trusted webmail and only labels stored message-shaped Graph links as original',ui.includes('webmailHome')&&ui.includes('selectedSource.href')&&ui.includes('selectedSource.label')&&sourceLinks.includes('https://mail.google.com/mail/')&&sourceLinks.includes('https://outlook.live.com/mail/')&&sourceLinks.includes('https://mail.qq.com/')&&sourceLinks.includes('graph_message_id')&&sourceLinks.includes("label: '查看原邮件'")&&sourceLinks.includes("label: '打开原邮箱'")],
 ['Storage policy archives only academic priority and minimizes bulk mail',collector.includes('mailStoragePolicy')&&collector.includes('BODY.PEEK[HEADER]')&&collector.includes('storage_tier:mode')&&read('supabase/functions/mail-cloud-collector/storage-policy.ts').includes("tier:'index'")],
 ['Outlook Graph classifies before full MIME download',read('supabase/functions/mail-cloud-collector/outlook.ts').includes("mailStoragePolicy('outlook'")],
 ['NetEase 126 IMAP declares client identity before mailbox access',collector.includes("imap.cmd('ID (\"name\" \"Submission Hub\"")&&cfg.includes('A003 ID (')&&cfg.includes('A004 EXAMINE "INBOX"')],
 ['Mailbox settings open in a secondary dialog',ui.includes('detailAccountId')&&ui.includes('am-account-overview')&&ui.includes('am-account-dialog')&&ui.includes('am-account-summary')],
 ['Mail archive reports missing folders instead of false successful sync',collector.includes('openedFolders===0')&&collector.includes('unindexedEmptySearch>0')&&collector.includes('if(folderOpenErrors>0)')],
 ['Idle QQ mailbox with a saved cursor is a valid zero-new-mail scan',
  collector.includes('if(folderMessages>0&&(!stored||(savedRecent===0&&savedBefore===0))')&&
  !collector.includes('advertisedMessages>0&&foundUids===0')],
 ['IMAP EXAMINE transport timeouts are not swallowed as folder errors',
  collector.includes("if(!String(error instanceof Error?error.message:error).startsWith('IMAP command failed: EXAMINE'))throw error")],
 ['IMAP connection, greeting and commands have bounded stages',
  collector.includes('dialImap(host,port')&&collector.includes('withDeadline(imap.line()')&&
  collector.includes('fetch?45000:30000')&&collector.includes("const stage=security==='ssl'?'TLS connection':'TCP connection'")],
 ['Every successful scan records zero rather than stale last-added count',
  collector.includes('last_added_count:result.processed')],
 ['Mail archive strips null bytes before PostgreSQL index insert',collector.includes('replaceAll(String.fromCharCode(0)')&&collector.includes('Mail index save failed (DB ')],
 ['No repeated focus/60-second polling', !ui.includes('window.setInterval(')&&!ui.includes("addEventListener('focus',onReturn)")&&!ui.includes("addEventListener('visibilitychange',onReturn)")],
 ['New mail triggers one debounced UI refresh',ui.includes("event:'INSERT'")&&ui.includes('postgres_changes')&&realtime.includes('alter publication supabase_realtime add table public.mail_messages')],
 ['Personal Gmail IMAP setup accepts app-password configuration and official endpoints',
  cfg.includes("['coremail','qq','126','gmail','other'].includes(a.provider)")&&
  cfg.includes("gmail:['imap.gmail.com','smtp.gmail.com',465,'ssl']")],
 ['CUGB official student mailbox can be selected',ui.includes('imap.email.cugb.edu.cn')&&ui.includes('smtp.email.cugb.edu.cn')&&cfg.includes("domain==='email.cugb.edu.cn'")],
 ['CUGB connection error distinguishes DNS/TLS/auth failures',cfg.includes('域名解析失败')&&cfg.includes('TLS 握手')&&cfg.includes('服务器拒绝账号认证')],
 ['Microsoft login no longer foregrounds Azure developer portal',ui.includes('<details className="am-oauth-help">')&&oauth.includes('MAIL_MICROSOFT_CLIENT_ID')],
 ['No misleading automatic model enablement',settings.includes('ai_enabled:false')&&!settings.includes('onUpdate({ai_enabled:e.target.checked')],
 ['IMAP UID queries are serialized on a single connection',!collector.includes('Promise.all([\n      searchIds')&&collector.includes("searches.push(await searchIds('UID '+(savedRecent+1)+':*'))")],
 ['Historical cursor uses only successfully archived UIDs',collector.includes('const processedOld:number[]=[]')&&collector.includes('const processedNew:number[]=[]')&&collector.includes('Math.min(...processedOld)')&&collector.includes('Math.max(recent,...processedNew,0)')],
 ['Interrupted batches persist progress without skipping pending mail',collector.includes("if(!completed)break")&&collector.indexOf('if(!completed)break')>collector.indexOf("if(save.error)throw new Error('Scan cursor update failed')")],
 ['Empty historical UID ranges are marked complete',collector.includes("p_folder_key:key,p_recent:savedRecent,p_before:0")],
 ['IMAP incremental check avoids repeated SEARCH ALL',collector.includes("searches.push(await searchIds('UID '+(savedRecent+1)+':*'))")&&collector.includes('if(savedBefore>1)searches.push(await searchIds')&&collector.includes("else searches.push(await searchIds('ALL'))")],
 ['Scheduled collector skips mailboxes in backoff',cron.includes('next_attempt_at <= now()')],
 ['Shared Microsoft application takes precedence',oauth.includes('managedId||body.client_id||account.oauth_client_id')],
 ['AI worker cron is removed without affecting collection cron',sql.includes("cron.unschedule('submission_hub_mail_free_ai_10min')")&&!sql.includes("cron.unschedule('submission_hub_cloud_mail_10min')")]
]
for(const [name,passed] of tests)assert.ok(passed,'Mail on-demand regression: '+name)
console.log('Mail on-demand/CUGB contracts: '+tests.length+' passed')
