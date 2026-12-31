import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parse} from 'parse5'
import {makeMailReader,sensitiveMail,modelMailText,isChineseMail,mailLinkParts} from '../supabase/functions/_shared/mail-readable.mjs'
const {read,mime}=makeMailReader(parse)
test('parts, headings, cells, inert HTML, hidden preheader and no external resources',()=>{
 const html='<html><head><style>.quiet{display:none!important}</style><title>not body</title></head><body><div class="quiet">tracking</div><div aria-hidden="true">hidden</div><p>Editorial &amp; notes</p><style>p{font:serif}</style><script>ignore()</script><noscript>invisible</noscript><template>omit</template><table><tr><td>Site A</td><td>12 mm</td></tr></table><img src="https://invalid.example/pixel" width="1" alt="beacon"><p>Updated &lt; 6.5</p></body></html>'
 const result=read(html);assert.match(result,/Editorial & notes/);assert.match(result,/Site A\t12 mm/);assert.match(result,/Updated < 6.5/)
 assert.doesNotMatch(result,/tracking|hidden|not body|font:|ignore|beacon|invisible|omit|invalid\.example/)
 assert.equal(mime({text:'wrong automatic alternative',html}),result)
})
test('scientific notation, entities and genuine code in MIME plaintext preserved',()=>{
 assert.equal(mime({text:'Section <b> &amp; units: a < b and c > d\n@media screen { p { color:red } }'}),'Section <b> & units: a < b and c > d\n@media screen { p { color:red } }')
 assert.equal(read('  资料&nbsp;A\r\n\n\n\n结果 '),'资料 A\n\n结果')
 assert.equal(read('Model {x: 1}, a < b > c'),'Model {x: 1}, a < b > c')
})
test('legacy MIME markup-stripped styles are stripped only as a confirmed leading preamble',()=>{
 const css='@media only screen and (max-width: 480px) { table { width:100%; } .quiet { display:none } }'
 assert.equal(read(css+' Deadline: Friday'),'Deadline: Friday')
 assert.equal(read(css),'');assert.equal(read('Notes about the CSS example:\n'+css),'Notes about the CSS example:\n'+css)
 assert.equal(read('body { font-family:serif } Please review'),'body { font-family:serif } Please review')
 assert.equal(read('通知预览 @media all and (max-width:480px) { .mb_ { display:none } .d_mb {width:100%} } 请查阅正文'),'通知预览\n\n请查阅正文')
})
test('deep trees, conditional responsive visibility and broken markup',()=>{
 assert.match(read('<div>'.repeat(5000)+'Visible'+'</div>'.repeat(5000)),/Visible/)
 assert.match(read('<style>@media screen {.mobile{display:none}}</style><div class="mobile">Visible</div>'),/Visible/)
 assert.doesNotMatch(read('<p>Keep<style>body{mso-line-height-rule:exactly}'),/mso-/)
})
test('security topics are excluded from translation; an explicit click and protected body format are required',()=>{
 assert.ok(sensitiveMail('One-time passcode',''));assert.ok(sensitiveMail('通知','请使用动态口令'));assert.ok(sensitiveMail('ログイン用の確認コード','Fixture'));assert.ok(!sensitiveMail('审稿邀请','请核对累计雨量。'))
 const f=x=>readFileSync(new URL('../'+x,import.meta.url),'utf8')
 const ui=f('src/components/AcademicMailCenter.tsx'),edge=f('supabase/functions/mail-translate/index.ts')
 assert.doesNotMatch(ui,/if\s*\(translationVisible&&active\)void runTranslation/);assert.doesNotMatch(edge,/update\(\{body_text:/)
 assert.ok(edge.includes("hash(JSON.stringify(['translate-only-plain-v2',BODY_FORMAT,TRANSLATION_FORMAT,ctx.snapshot,ctx.ep,ctx.rev,ctx.url_digest,uid,id,lang,source]"));assert.match(ui,/onClick=\{toggleComparison\}/);assert.match(ui,/if\(!translationError\)void runTranslation\(\)/);assert.match(ui,/capabilities\.translate_only!==true/);assert.match(ui,/\|\|isSecurityMail\|\|translationLang!=='zh'/)
 assert.match(edge,/redactTranslationMail\(mail.data.subject,source\)/);assert.ok(edge.includes('source=safe.text')&&edge.includes('sensitive_content_only')&&edge.includes('sensitive_mail_redaction:true'))
 assert.match(ui,/isSecurityMail&&capabilities\.sensitive_mail_redaction!==true/);assert.ok(ui.indexOf('capabilities.sensitive_mail_redaction')<ui.indexOf('message_id:id,target_language:lang,chunk_index:index'))
 assert.match(edge,/sensitive_mail_gate:true/)
 assert.match(ui,/服务端正文保护尚未生效，这封邮件未提交翻译/)
})

test('URLs and images are never translation input; explicit safe links and language checks',()=>{
 const text=read('<html><body><p>Revision <a href="https://example.org/path?tracker=abc">download</a></p><img src="https://pixel.example.org/a" alt="secret fingerprint"><p>https://long.example.org/path?token=fixture</p></body></html>')
 assert.doesNotMatch(modelMailText(text),/https|tracker|fixture|fingerprint/)
 const view=makeMailReader(parse).view('<p>Download <a href="https://example.org/path?tracker=abc">article</a><a href="javascript:alert(1)">unsafe</a><img alt="ALTTEXT" src="https://pixel.example.org"></p>')
 assert.equal(view.links.length,1);assert.equal(view.links[0].label,'example.org');assert.doesNotMatch(view.text,/ALTTEXT|javascript|pixel/)
 const parts=mailLinkParts('See https://long.example.org/x?token=fixture now');assert.equal(parts[1].text,'long.example.org');assert.match(parts[1].href,/token=fixture/)
 assert.ok(isChineseMail('本邮件原文为中文内容，请审查本研究稿件并反馈。'))
 assert.ok(!isChineseMail('この論文を確認してください。漢字だけとは異なる内容です。'))
 assert.ok(!isChineseMail('Please review the attached geological report.'))
 assert.ok(!isChineseMail('稿件 A'))
})

test('real HTML heading, paragraph and list blocks are not flattened',()=>{const b=makeMailReader(parse).view('<h2>Editor decision</h2><p>Please review.</p><ul><li>First issue</li><li>Second issue</li></ul>').blocks;assert.deepEqual(b.map(x=>x.kind),['heading','paragraph','list','list']);assert.match(b[0].text,/Editor decision/);assert.match(b[3].text,/Second issue/)})
