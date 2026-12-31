import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {createInlinePngResolver} from '../supabase/functions/_shared/mail-inline-png.mjs';
// Generate a valid 2x2, 8-bit grayscale static PNG using no private or remote fixtures.
function chunk(type,body){
 const name=Buffer.from(type), b=Buffer.alloc(body.length+12); b.writeUInt32BE(body.length);
 name.copy(b,4);body.copy(b,8);let crc=0xffffffff;
 for(const c of b.subarray(4,8+body.length)){crc^=c;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
 b.writeUInt32BE((~crc)>>>0,body.length+8);return b;
}
const hdr=Buffer.alloc(13);hdr.writeUInt32BE(2,0);hdr.writeUInt32BE(2,4);hdr[8]=8;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',deflateSync(Buffer.alloc(6))),chunk('IEND',Buffer.alloc(0))]);
const item=(id='logo@example.org',extra={})=>({contentId:'<'+id+'>',content:new Uint8Array(png),mimeType:'image/png',disposition:'inline', ...extra});
test('resolves an explicitly referenced same-message CID once, does not expose unused image or filename',()=>{
 const a=item(),r=createInlinePngResolver([a,item('unused')]);assert.deepEqual(r.assets(),[]);
 assert.equal(r.resolve('cid:logo%40example.org'),'img0');assert.equal(r.resolve('CID:logo@example.org'),'img0');
 a.content.fill(0);assert.equal(r.assets()[0].bytes[0],137);assert.equal(r.assets().length,1);
 assert.deepEqual(Object.keys(r.assets()[0]).sort(),['bytes','height','key','mimeType','width'].sort());
});
test('ignores external URLs, invalid refs, duplicate IDs and a CID from a different message',()=>{
 const r=createInlinePngResolver([item(),item()]),other=createInlinePngResolver([]);
 for(const src of ['https://track.example/a','//track.example','data:image/png;base64,xyz','cid:%zz','cid:logo@example.org']){
   assert.equal(r.resolve(src),null);assert.equal(other.resolve(src),null);
 }
});
test('excludes attached files, unsupported types, invalid signature or unreasonable dimensions',()=>{
 const large=new Uint8Array(png);new DataView(large.buffer).setUint32(16,0x7fffffff);
 for(const extra of [{disposition:'attachment'},{mimeType:'image/svg+xml'},{content:new Uint8Array(48)},{content:large},{content:new Uint8Array(1024*1024+1)}]){
  assert.equal(createInlinePngResolver([item('x',extra)]).resolve('cid:x'),null);
 }
});
test('caps image count and aggregate bytes and skips unreasonably large attachment sets',()=>{
 let r=createInlinePngResolver(Array.from({length:12},(_,i)=>item('i'+i)));
 for(let i=0;i<12;i++)assert.equal(r.resolve('cid:i'+i),i<8?'img'+i:null);
 const data=new Uint8Array(1024*1024);data.set(png);
 r=createInlinePngResolver([item('x',{content:data}),item('y',{content:data}),item('z')]);
 assert.equal(r.resolve('cid:x'),'img0');assert.equal(r.resolve('cid:y'),'img1');assert.equal(r.resolve('cid:z'),null);
 r=createInlinePngResolver(Array.from({length:257},(_,i)=>item(String(i))));assert.equal(r.resolve('cid:0'),null);
});
