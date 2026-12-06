import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const dashboard = read('src/components/Dashboard.tsx')
const offlineDashboard = read('src/components/OfflineDashboard.tsx')
const statusBar = read('src/components/LuminousXStatusBar.tsx')
const navigationMemory = read('src/components/NavigationMemory.tsx')
const foundation = read('src/styles/qidesign-v2.web.css')
const workbench = read('src/styles/submission-workbench.css')
const paperForm = read('src/components/PaperFormArchive.tsx')
const journalForm = read('src/components/JournalFormEnhanced.tsx')
const styles = read('src/app-styles.ts')
const tokens = JSON.parse(read('docs/design-system/qidesign-v2.tokens.json'))

for (const [key, label] of [
  ['dashboard', '投稿管线'],
  ['preparation', '文稿准备室'],
  ['journals', '期刊库与指标'],
]) {
  assert.ok(dashboard.includes(`data-main-nav-key="${key}"`) && dashboard.includes(label), `missing primary workbench route: ${label}`)
  assert.ok(offlineDashboard.includes(`data-main-nav-key="${key}"`) && offlineDashboard.includes(label), `offline workbench is missing primary route: ${label}`)
}
assert.ok(dashboard.includes('workspace-utility-menu') && dashboard.includes("changeTab('mail')"), 'secondary workspaces must retain the mail destination')
assert.ok(offlineDashboard.includes('workspace-utility-menu') && offlineDashboard.includes('个人统计'), 'offline statistics must remain available outside the three primary routes')
assert.ok(statusBar.includes("key: 'table', label: '表格视图'") && dashboard.includes('lx-submission-table'), 'submission pipeline must offer a dense table layout')
assert.ok(dashboard.includes('daysUntilDate(paper.deadline)') && dashboard.includes('journal?.impact_factor') && dashboard.includes('journal?.apc_amount'), 'table must expose deadline urgency, IF, and APC data')
assert.ok(navigationMemory.includes("'table'") && navigationMemory.includes("'邮件聚合'"), 'navigation memory must restore the table and secondary destinations')
assert.equal(tokens.color.domains.submission.accent, '#4F46E5')
assert.equal(tokens.color.domains.submission.accentDark, '#818CF8')
assert.ok(foundation.includes('--qd-accent: #4f46e5') && foundation.includes('--qd-accent: #818cf8'), 'QiDesign CSS must match the canonical light/dark accents')
assert.ok(foundation.includes('prefers-reduced-transparency: reduce') && foundation.includes('prefers-reduced-motion: reduce'), 'foundation must provide reduced transparency and motion fallbacks')
assert.ok(foundation.includes('--app-small-radius: var(--qd-radius-xs)'), 'legacy controls must map to the canonical QiDesign radius')
assert.ok(foundation.includes('tabular-nums') && workbench.includes('.lx-submission-table'), 'numeric values and the dense list must use the QiDesign workbench layer')
assert.ok(paperForm.includes('modal-overlay-drawer') && journalForm.includes('modal-overlay-drawer') && workbench.includes('qd-drawer-enter'), 'paper and journal editors must use the L3 slide-over surface')
assert.ok(styles.indexOf("import './styles/qidesign-v2.web.css'") < styles.indexOf("import './styles/submission-workbench.css'"), 'QiDesign foundation must load before semantic workbench styles')
assert.ok(workbench.includes('@media (max-width: 680px)') && workbench.includes('grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)'), 'dense list must reflow without viewport overflow on narrow screens')

console.log('QiDesign v2 academic workbench contract passed.')
