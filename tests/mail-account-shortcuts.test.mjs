import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {transformSync} from 'esbuild';
const source=readFileSync(new URL('../src/lib/mail-account-shortcuts.ts',import.meta.url),'utf8');
const {mailAccountShortcuts,accountBrandSymbol,accountBrandImage}=await import('data:text/javascript;base64,'+Buffer.from(transformSync(source,{loader:'ts',format:'esm'}).code).toString('base64'));
const make=(id,provider,extra={})=>({id,provider,address:id+'@example.invalid',...extra});
test('mailbox shortcut labels respect user symbol, staff XJU default, provider fallback and distinct account IDs',()=>{
 const rows=[make('staff','coremail',{short_label:'新大教工',logo_symbol:'XJ'}),make('qq','qq'),make('gmail','gmail'),make('outlook','outlook'),make('custom','other',{logo_symbol:'LAB'}),make('book','gmail',{short_label:'短标签'})];
 const a=mailAccountShortcuts(rows);assert.deepEqual(a.map(x=>x.label),['XJ','QQ','G','Outlook','LAB','短标签']);assert.deepEqual(a.map(x=>x.id),rows.map(x=>x.id));assert.ok(a.every((x,i)=>x.title.includes(rows[i].address)&&!x.label.includes(rows[i].address)));
 const b=mailAccountShortcuts([make('first','qq'),make('second','qq'),make('explicit','other',{logo_symbol:'QQ·1'})]);assert.deepEqual(b.map(x=>x.label),['QQ·2','QQ·3','QQ·1']);assert.equal(new Set(b.map(x=>x.label)).size,3);assert.deepEqual(mailAccountShortcuts([]),[]);
});
test('shortcut action keeps original owner-filtered query, reset and manual collect contract',()=>{
 const ui=readFileSync(new URL('../src/components/AcademicMailCenter.tsx',import.meta.url),'utf8');assert.match(ui,/accountSnapshot.owner===userId\?accountSnapshot.rows:\[\]/);assert.match(ui,/activeOwner.current!==userId/);assert.match(ui,/role="group" aria-label="按邮箱筛选"/);assert.match(ui,/aria-pressed=\{accountFilter===a.id\}/);assert.match(ui,/onClick=\{\(\)=>setAccountFilter\(a.id\)\}/);assert.match(ui,/q=q.eq\('account_id',accountFilter\)/);assert.match(ui,/manualSync\('all'\)/);assert.match(ui,/manualSync\(accountFilter\)/);assert.doesNotMatch(ui,/<select aria-label="选择邮箱"/);
});

test('custom text and validated image never yield to XJU default',()=>{const staff=make('staff','coremail',{address:'staff@xju.edu.cn',short_label:'新大教工邮箱'});assert.equal(accountBrandSymbol(staff),'XJU');assert.equal(accountBrandSymbol({...staff,logo_symbol:'ABC'}),'ABC');assert.equal(accountBrandSymbol({...staff,logo_symbol:'XJU'}),'XJU');assert.equal(accountBrandImage('https://example.invalid/logo.png'),'https://example.invalid/logo.png');assert.equal(accountBrandImage('javascript:alert(1)'),null);assert.equal(accountBrandImage('https://a:b@example.invalid/logo.png'),null)});
