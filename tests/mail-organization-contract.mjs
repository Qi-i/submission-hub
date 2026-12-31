import assert from 'node:assert/strict'
import fs from 'node:fs'
const read=(p)=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8')
const ui=read('src/components/AcademicMailCenter.tsx')
const css=read('src/components/AcademicMailCenter.css')
const migration=read('supabase/034_mail_personal_organization.sql')
const cleanup=read('supabase/035_mail_label_removal.sql')
const translate=read('supabase/functions/mail-translate/index.ts')
const atxPolicy=read('supabase/functions/_shared/mail-auto-policy.mjs')
const atxSql=read('supabase/candidates/20261231_mail_translate_owner_budget.sql')
const ingest=read('supabase/functions/mail-ingest/index.ts')
const checks=[
 ['notes are owner scoped and preserved',migration.includes('user_note text not null')&&ui.includes('user_note:noteDraft')],
 ['a zero-row or RLS-blocked mail update cannot pretend annotations were saved',
  ui.includes(".update(changes).eq('id',id).eq('user_id',userId).select('id')")&&
  ui.includes("saved.length!==1||saved[0]?.id!==id")],
 ['labels have owner RLS',migration.includes('mail_labels_owner')&&migration.includes('auth.uid())=user_id')],
 ['cross-account folders have owner foreign key',migration.includes('foreign key (user_id,virtual_folder_id)')&&migration.includes('mail_folders(user_id,id)')],
 ['virtual folders do not alter provider folders',ui.includes('virtual_folder_id:e.target.value||null')&&ui.includes('first_folder')],
 ['cross-account folder filter uses DB query',ui.includes("q=q.eq('virtual_folder_id',folderFilter)")],
 ['custom tag arrays filter server side',ui.includes("q=q.contains('user_labels',[labelFilter])")],
 ['tag deletion clears all user messages',cleanup.includes('array_remove(user_labels,l_name)')&&cleanup.includes('(select auth.uid())')],
 ['source account badges display on every list message',ui.includes('am-from-group')&&ui.includes('am-source-badge')],
 ['desktop single-message reader can expand without refetching or duplicating the mail',
  ui.includes("readerFocus?' am-reader-focus':'")&&
  ui.includes("setReaderFocus(value=>!value)")&&
  ui.includes("if (!active && !loading && readerFocus) setReaderFocus(false)")&&
  ui.includes("if(event.key!=='Escape')return")&&
  css.includes(".am-workspace.am-reader-focus")&&
  css.includes(".am-reader-focus-toggle")],
 ['account logo editable while preserving actual email',ui.includes('am-inline-brand-editor')&&ui.includes('const short_label=brandShort.trim()')&&ui.includes('.eq(\'user_id\',owner).eq(\'id\',account.id).select(\'id,short_label,logo_symbol,logo_url\')')],
 ['translations are user-only via RLS and stored separately',migration.includes('mail_translations_owner')&&migration.includes('source_hash')],
 ['translation requires authenticated user and owned mail',translate.includes('db.auth.getUser(token)')&&translate.includes(".eq('user_id',uid).eq('id',id)")],
 ['translation only selects the owner-approved tested free Translate route',translate.includes('!ep||!dedicatedRoute(uid,pref,ep)')&&atxPolicy.includes("MODEL='magic-translate-gpt'")&&atxPolicy.includes('row.user_id===owner')&&atxPolicy.includes('row.declared_free===true')&&atxPolicy.includes('row.allow_paid===false')&&atxPolicy.includes("row.last_test_status==='ok'")],
 ['on-demand translation reserves configured global quota and shares durable chunk deduplication',translate.includes("rpc('mail_atx_claim',{...args,p_manual:true,p_retry:retry})")&&translate.includes('mail_translation_chunks')&&atxSql.includes('least(coalesce(ai_daily_limit,0),50)')&&atxSql.includes('mail_claim_ai_slot(p_owner,lim)')],
 ['translation caches translated text',translate.includes("from('mail_translations').upsert")&&translate.includes('sourceHash')],
 ['original is preserved in translation columns',ui.includes('am-parallel-text')&&ui.includes('am-original-col')],
 ['manual translation remains explicitly initiated and automatic important mail stays server-gated',ui.includes('onClick={toggleComparison}')&&ui.includes('if(!translationError)void runTranslation()')&&ui.includes('capabilities.translate_only!==true')&&ui.includes("callFunction('mail-auto-translate',{action:'auto_important'")&&ui.includes('cached.eligible!==true')],
 ['note, folder, labels visually distinct',css.includes('.am-annotation-panel')&&css.includes('.am-user-tag')&&css.includes('.am-folder-chip')],
 ['mobile remains usable',css.includes('@media(max-width:700px)')&&css.includes('.am-brand-editor{grid-template-columns:1fr}')],
 ['collector resync never overwrites manual organization',!ingest.includes(".upsert(entries")&&ingest.includes('Only update remote folder/last-seen provenance')&&ingest.includes('last_seen_at:m.last_seen_at')],
]
for(const [name,valid] of checks)assert.ok(valid,'Mail organization contract: '+name)
console.log('Mail annotations, folders, tags, translation: '+checks.length+' checks passed')
