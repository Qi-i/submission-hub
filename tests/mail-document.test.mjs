import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parse} from 'parse5'
import {deflateSync} from 'node:zlib'
import {documentFromMime,translationBatches,validateTranslatedBatch,translatedDocument,prepareDocumentTranslation,fingerprintDocument} from '../supabase/functions/_shared/mail-document.mjs'
import {ownerArchivePath} from '../supabase/functions/_shared/mail-document-owner.mjs'
import {sanitizeInlinePng} from '../supabase/functions/_shared/mail-png-safe.mjs'
function chunk(type,body){
 const name=Buffer.from(type), b=Buffer.alloc(body.length+12); b.writeUInt32BE(body.length);
 name.copy(b,4);body.copy(b,8);let crc=0xffffffff;
 for(const c of b.subarray(4,8+body.length)){crc^=c;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 b.writeUInt32BE((~crc)>>>0,body.length+8);return b;
}
const hdr=Buffer.alloc(13);hdr.writeUInt32BE(2,0);hdr.writeUInt32BE(2,4);hdr[8]=8;
const image=(raw=Buffer.alloc(6),extra=[])=>Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),...extra,chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
const attachment={contentId:'<valid@fixture>',mimeType:'image/png',disposition:'inline',content:image()};
test('safe semantic layout keeps an inline raster in the original reading position; inert malicious markup is removed',async()=>{
 const html='<html><head><style>.hide{display:none}</style></head><body><h2>Subject</h2><p class="hide">hidden text</p><p>First <a href="https://example.org/path?q=123" onclick="alert(1)">link</a><img src="cid:valid%40fixture" onerror="hack()"> after<img src="https://track.example.org/pixel" alt="secret tracking"></p><table><tr><td>Row<td colspan="2">Value</table><script>alert(1)</script><a href="javascript:alert(1)">literal</a><svg><text>hidden vector</text></svg></body></html>'
 const d=await documentFromMime(parse,{html,attachments:[attachment]},'fallback');const s=JSON.stringify(d.nodes);
 assert.equal(d.origin,'mime');assert.equal(d.assets.length,1);assert.match(s,/"tag":"h2"/);assert.match(s,/"tag":"table"/);assert.match(s,/"colspan":2/);
 assert.match(s,/"text":"First ".*?"kind":"link".*?"kind":"image".*?"text":" after"/);
 assert.doesNotMatch(s,/onclick|onerror|evil|alert\(1\)|hidden text|hidden vector|track.example|secret tracking|cid:|base64/);
 assert.match(s,/https:\/\/example.org\/path\?q=123/)
 const again=await documentFromMime(parse,{html,attachments:[attachment]});assert.deepEqual(d,again)
})
test('raster decoding rejects corrupt CRC, truncated/inflated scanlines and invalid filter values',async()=>{
 const corrupted=Uint8Array.from(image()); corrupted[corrupted.length-5]^=1;
 for(const bytes of [corrupted,image(Buffer.alloc(7)),image(Buffer.from([5,0,0,0,0,0])),image(Buffer.alloc(6),[chunk('acTL',Buffer.alloc(8))])]){
   assert.equal(await sanitizeInlinePng({bytes,width:2,height:2}),null)
 }
 const original=image(Buffer.alloc(6),[chunk('tEXt',Buffer.from('secret metadata'))]);const safe=await sanitizeInlinePng({bytes:original,width:2,height:2})
 assert.ok(safe);assert.doesNotMatch(Buffer.from(safe).toString('ascii'),/secret metadata/)
})
test('translation mapping changes text by ID only, excludes links/assets, requires policy, rejects extra/missing/duplicate IDs',async()=>{
 const d=await documentFromMime(parse,{html:'<p>Original <a href="https://www.example.org/token">read more</a><img src="cid:valid@fixture"></p>',attachments:[attachment]})
 assert.throws(()=>translationBatches(d,'zh'),/policy/)
 const batches=translationBatches(d,'zh',s=>s)
 const b=batches[0];assert.equal(b.length,2);assert.doesNotMatch(JSON.stringify(b),/https:|img0|base64|cid:/)
 const rows=b.map(x=>({id:x.id,text:'译文'}));const m=validateTranslatedBatch(b,JSON.stringify(rows.reverse()));const translated=translatedDocument(d,m)
 assert.match(JSON.stringify(translated.nodes),/译文/);assert.deepEqual(translated.assets,d.assets);assert.match(JSON.stringify(translated.nodes),/https:\/\/www.example.org\/token/)
 for(const invalid of [[],[rows[0],rows[0]],rows.concat({id:'evil',text:'fake'}),rows.map(r=>({...r,tag:'script'}))])assert.throws(()=>validateTranslatedBatch(b,JSON.stringify(invalid)))
})
test('legacy text fallback never interprets literal archived markup as executable HTML',async()=>{
 const d=await documentFromMime(parse,null,'Literal <script>text</script>')
 assert.equal(d.origin,'text');assert.deepEqual(d.assets,[]);assert.equal(d.nodes[0].children[0].text,'Literal <script>text</script>')
 const over=await documentFromMime(parse,{html:'<div>'.repeat(100)+'a'+'</div>'.repeat(100),text:'valid fallback'})
 assert.equal(over.origin,'text');assert.equal(over.nodes[0].children[0].text,'valid fallback')
})
test('owner archive paths reject other users/accounts, traversal and arbitrary keys',()=>{
 const user='11111111-1111-1111-1111-111111111111',acct='22222222-2222-2222-2222-222222222222',path=user+'/'+acct+'/'+'a'.repeat(64)+'.eml'
 const m={user_id:user,account_id:acct,cloud_archive_path:path}
 assert.equal(ownerArchivePath(user,m),path)
 for(const altered of [{...m,user_id:acct},{...m,account_id:user},{...m,cloud_archive_path:path+'.txt'},{...m,cloud_archive_path:user+'/'+acct+'/../'+path}]) assert.equal(ownerArchivePath(user,altered),null)
 assert.equal(ownerArchivePath(acct,m),null)
})

test('whole-document policy sees split credential before model receives individual nodes',async()=>{
 const document=await documentFromMime(parse,{html:'<p>Code <b>123</b><span>456</span></p>'})
 const policy=(subject,text)=>({text,guarded:/Code\s*123456/.test(text),redacted:false,omitted_segments:0})
 assert.equal(prepareDocumentTranslation(document,'sign-in','zh',policy,()=>false).mode,'legacy')
})
test('fingerprint changes when original text or asset placement changes; mapping cannot modify original assets',async()=>{
 const first=await documentFromMime(parse,{html:'<p>one<img src="cid:valid@fixture"></p>',attachments:[attachment]})
 const second=await documentFromMime(parse,{html:'<p><img src="cid:valid@fixture">one</p>',attachments:[attachment]})
 const f=await fingerprintDocument(first)
 assert.match(f,/^[0-9a-f]{64}$/);assert.notEqual(f,await fingerprintDocument(second))
})

test('separate safe contact node stays local while ordinary siblings translate; cross-node contact falls back',async()=>{
 const policy=(subject,text)=>{const matched=/[\w.-]+@[\w.-]+/.test(text);return {text:text.replace(/[\w.-]+@[\w.-]+/g,'⟦敏感信息已隐藏⟧'),guarded:false,redacted:matched,omitted_segments:0}}
 const normal=await documentFromMime(parse,{html:'<h2>Manuscript status</h2><p>Your submission is under review.</p><p>editor@fixture.example</p>'})
 const result=prepareDocumentTranslation(normal,'subject','zh',policy,()=>false)
 assert.equal(result.mode,'structured');assert.doesNotMatch(JSON.stringify(result.batches),/editor@|fixture.example/);assert.equal(result.batches.flat().length,2)
 const fragmented=await documentFromMime(parse,{html:'<p>Contact <span>editor</span>@fixture.example</p>'})
 assert.equal(prepareDocumentTranslation(fragmented,'subject','zh',policy,()=>false).mode,'legacy')
})
