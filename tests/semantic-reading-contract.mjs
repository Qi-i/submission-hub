import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8')
const css = read('src/styles/semantic-reading.css')
const tones = ['source','accent','important','warning','danger','success']
const rgb = x => x.match(/../g).map(p => parseInt(p,16)/255).map(n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4)
const lum = x => rgb(x).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0)
const ratio = (one,two) => (Math.max(lum(one),lum(two))+.05)/(Math.min(lum(one),lum(two))+.05)
for(const t of tones){
  const colors = [...css.matchAll(new RegExp('--sh-'+t+'-(ink|bg): #([0-9a-f]{6});','g'))].map(x=>x[2])
  assert.equal(colors.length,4,t)
  for(const i of [0,2])assert.ok(ratio(colors[i],colors[i+1])>=4.5,t+' text contrast')
}
assert.match(read('src/app-styles.ts'),/import '.\/styles\/semantic-reading\.css'/)
const mail = read('src/components/AcademicMailCenter.tsx')
assert.doesNotMatch(mail,/am-source-render-note|已提取可读正文/)
assert.match(mail,/messageSourceUrl\(selectedAccount,active\)/)
assert.match(mail,/active\.cloud_archive_path&&<button[^\n]+downloadOriginal\(\)/)
assert.match(mail,/data-sh-tone="important">重要/)
assert.match(mail,/data-sh-tone=\{categoryTones\[m.category\]\}/)
assert.match(mail,/data-sh-tone="warning"><Clock3/)
const journal=read('src/components/JournalCatalogCard.tsx')
assert.equal([...journal.matchAll(/risk !== '正常' && <span/g)].length,2)
const prep=read('src/components/PreparationWorkspace.tsx')
for(const state of ['blocked','dueSoon','overdue'])assert.match(prep,new RegExp('data-sh-tone=\\{'+state+'Drafts \\?'))
const routes=read('src/components/MailAiRoutingWorkspace.tsx')
assert.match(routes,/data-sh-tone=\{r.free \? undefined : 'warning'\}/)
assert.match(routes,/价格未配置，执行时仍需本人确认；后台不开启/)
const ledger=read('src/components/LedgerAiWorkspace.tsx')
assert.match(ledger,/识别将发送所选内容，不自动入账/)
assert.match(ledger,/只回传草稿，请核对记账窗口账号/)
console.log('Semantic reading: light/dark contrast, contextual copy and existing safety actions pass.')
