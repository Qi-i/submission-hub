// Node built-in contracts: no network, no paid CI services needed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const file=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8')
const ui=file('src/components/AcademicMailCenter.tsx')
const css=file('src/components/AcademicMailCenter.css')
const scanner=file('supabase/functions/mail-cloud-collector/index.ts')
const settings=file('supabase/functions/mail-config/index.ts')
const dashboard=file('src/components/Dashboard.tsx')

for(const required of [
  "'inbox' | 'accounts'", "PAGE_SIZE = 40", "loadMetadata", "loadMessages",
  "debouncedSearch", "activeBody", "select('body_text')", "pending",
  "review_response", "cloud_archive_path", "action:'read_body'", "openFullOriginal", "suggestedPaper",
  "mail-config", "mail-cloud-collector",
])assert.ok(ui.includes(required),'missing mail UI contract: '+required)
assert.ok(!ui.includes('downloadOriginal')&&!ui.includes('createSignedUrl(active.cloud_archive_path)'),'reader must use the in-app archive reader, not export raw EML')
assert.ok(ui.includes('const [active, setActive] = useState<Message | null>(null)'),'reader state must own its current message snapshot')
assert.ok(ui.includes('const matching=current&&items.find(m=>m.id===current.id)')&&ui.includes('return matching||(background&&current?current:items[0]||null)'),'background page displacement preserves the selected reader; explicit refresh may reselect')
assert.ok(ui.includes('loadMessages(false,true)'),'realtime inserts must request background refresh mode')
const readerRegression=file('tests/mail-background-reader.synthetic.mjs')
for(const required of ["list=[incoming,first]","assert.equal(heading(),'Last mail on page')","assert.equal(bodyReads.length,before)","assert.equal(translationCalls.length,1)","/original selection translated/","button('下一页').click()","assert.equal(heading(),'New incoming mail')"])assert.ok(readerRegression.includes(required),'missing executable reader regression scenario: '+required)
assert.ok(ui.includes("setBodyLoading(true)"),'body should be loaded on demand')
assert.ok(ui.includes("page*PAGE_SIZE"),'mail list should support server-side pagination')
assert.ok(ui.includes("and(or("),'combined spam/full text filter must preserve both conditions')
for(const required of ['.am-workspace','.am-reader','.am-account-card','@media(max-width:700px)'])
  assert.ok(css.includes(required),'missing responsive UI element: '+required)
assert.ok(dashboard.includes("tab === 'mail' && user"),'first-class mail route missing')
assert.ok(dashboard.includes('data-main-nav-key="mail"'),'mail must be in top-level menu')
assert.ok(!dashboard.includes('mail-subnav'),'legacy tiny subnav must be removed')
assert.ok(!dashboard.includes('dashboardPanel'),'mail must not be nested within Dashboard')
assert.ok(dashboard.includes('header-account-dropdown'),'settings/feedback must be inside avatar dropdown')
const cardCss=file('src/mail-navigation-card-layout.css')
const appStyles=file('src/app-styles.ts')
const main=file('src/main.tsx')
const paperCard=file('src/components/PaperCardEnhanced.tsx')
assert.ok(cardCss.includes('.journal-pill-text') && cardCss.includes('-webkit-line-clamp: 2'), 'journal names must show up to two lines')
assert.ok(cardCss.includes('.paper-journal-slot') && cardCss.includes('width: 100% !important'), 'journal width must be unrestricted')
assert.ok(cardCss.includes('.app-layout > .academic-mail-center'), 'mail page must use the whole main width')
assert.ok(appStyles.includes("import './mail-navigation-card-layout.css'"),'mail layout override must be loaded')
assert.ok(appStyles.indexOf("import './mail-navigation-card-layout.css'") > appStyles.indexOf("import './styles/submission-family-card-coherence.css'"),'mail override must follow legacy card geometry')
assert.ok(!main.includes('<ProjectFeedback />'),'feedback must not appear in header tools')
assert.ok(paperCard.includes('${linkedPaper.journal} · 悬停预览期刊信息'),'journal title tooltip must contain full name')

for(const required of [
  "Deno.connectTls", "EXAMINE ", "BODY.PEEK[]", "UIDVALIDITY", "searchIds('ALL')",
  "mail-originals", "cloud_archive_path", "decodeModifiedUtf7", "extractDeadline",
  "mail_check_cron_token", "mail_read_cloud_secret"
])assert.ok(scanner.includes(required),'missing cloud archiver contract: '+required)
assert.ok(scanner.includes("searchIds('UID '+(savedRecent+1)+':*')"),'incremental scan should query only new UIDs')
assert.ok(!scanner.includes("imap.cmd('STORE"),'mail collector cannot mutate server mail flags')
assert.ok(!scanner.includes("imap.cmd('EXPUNGE"),'mail collector cannot purge mail')
assert.ok(settings.includes("mail_save_cloud_secret"),'credentials must go through Vault')
assert.ok(!ui.includes("mailto:password"),'client must not persist mail credentials')
console.log('Academic mail UI and collection contract checks passed.')

// Reuse the existing verify step; keep package.json unchanged to avoid automated Release.
import './mail-first-principles-contract.mjs'

import './outlook-graph-ui-contract.mjs'

import './mail-dense-layout-contract.mjs'

import './mail-viewport-design-contract.mjs'

import './mail-organization-contract.mjs'

import './mail-on-demand-contract.mjs'

import './mail-translation-runtime-contract.mjs'
