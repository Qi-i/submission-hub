import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {transformSync} from 'esbuild';
const source=readFileSync(new URL('../src/lib/mail-account-shortcuts.ts',import.meta.url),'utf8');
const {mailAccountShortcuts}=await import('data:text/javascript;base64,'+Buffer.from(transformSync(source,{loader:'ts',format:'esm'}).code).toString('base64'));
const make=(id,provider,extra={})=>({id,provider,address:id+'@example.invalid',...extra});
test('mailbox shortcut labels respect user symbol, staff XZU, provider fallback and distinct account IDs',()=>{
 const rows=[make('staff','coremail',{short_label:'新大教工',logo_symbol:'XJ'}),make('qq','qq'),make('gmail','gmail'),make('outlook','outlook'),make('custom','other',{logo_symbol:'LAB'}),make('book','gmail',{short_label:'短标签'})];
 const a=mailAccountShortcuts(rows);assert.deepEqual(a.map(x=>x.label),['XZU','QQ','G','Outlook','LAB','短标签']);assert.deepEqual(a.map(x=>x.id),rows.map(x=>x.id));assert.ok(a.every((x,i)=>x.title.includes(rows[i].address)&&!x.label.includes(rows[i].address)));
 const b=mailAccountShortcuts([make('first','qq'),make('second','qq'),make('explicit','other',{logo_symbol:'QQ·1'})]);assert.deepEqual(b.map(x=>x.label),['QQ·2','QQ·3','QQ·1']);assert.equal(new Set(b.map(x=>x.label)).size,3);assert.deepEqual(mailAccountShortcuts([]),[]);
});
test('shortcut action keeps original owner-filtered query, reset and manual collect contract',()=>{
 const ui=readFileSync(new URL('../src/components/AcademicMailCenter.tsx',import.meta.url),'utf8');assert.match(ui,/accountSnapshot.owner===userId\?accountSnapshot.rows:\[\]/);assert.match(ui,/activeOwner.current!==userId/);assert.match(ui,/role="group" aria-label="按邮箱筛选"/);assert.match(ui,/aria-pressed=\{accountFilter===a.id\}/);assert.match(ui,/onClick=\{\(\)=>setAccountFilter\(a.id\)\}/);assert.match(ui,/q=q.eq\('account_id',accountFilter\)/);assert.match(ui,/manualSync\('all'\)/);assert.match(ui,/manualSync\(accountFilter\)/);assert.doesNotMatch(ui,/<select aria-label="选择邮箱"/);
});
