// Execute with: deno test tests/mail-document-runtime.test.ts
import {buildMailDocument} from '../supabase/functions/_shared/mail-document-runtime.ts'
import {fingerprintDocument} from '../supabase/functions/_shared/mail-document.mjs'
import {ownerArchivePath,matchesArchiveBytes} from '../supabase/functions/_shared/mail-document-owner.mjs'
const fixture='/9j/4AAQSkZJRgABAQAAAQABAAD/2wCEAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSgBBwcHCggKEwoKEygaFhooKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKP/AABEIAAIAAgMBEQACEQEDEQH/xAGiAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgsQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+gEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoLEQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/APdfhvo+mT/DvwtNPp1nJLJpVq7u8ClmYwqSSSOSa1zfLMHDH14xoxSU5fZX8z8jhlgMLiG61alGUpattJtt6tttXbb1bZ//2Q=='
Deno.test('owner-scoped baseline JPEG MIME fixture transcodes to PNG and stable document hash',async()=>{
 const original={html:'<h1>Heading</h1><p>before<img src="cid:logo@fixture">after</p>',attachments:[{
   contentId:'<logo@fixture>',mimeType:'image/jpeg',disposition:'inline',
   content:Uint8Array.from(atob(fixture),c=>c.charCodeAt(0))
 }]}
 const d=await buildMailDocument(original,'fallback')
 if(d.assets.length!==1||d.assets[0].mime_type!=='image/png'||d.assets[0].width!==2)throw Error('Expected real JPEG transcode')
 if(!/^iVBORw0KGgo/.test(d.assets[0].base64)||!JSON.stringify(d.nodes).includes('"asset_id":"img0"'))throw Error('Asset mismatch')
 const again=await buildMailDocument(original,'fallback')
 if(await fingerprintDocument(d)!==await fingerprintDocument(again))throw Error('Reader/translator hash mismatch')
 const malformed={...original,attachments:[{...original.attachments[0],content:new Uint8Array([255,216,255,217])}]}
 if((await buildMailDocument(malformed,'fallback')).assets.length!==0)throw Error('Malformed image exposed')
})

Deno.test('hashed owner MIME path exposes only matching immutable bytes and keeps text fallback',async()=>{
 const owner='11111111-1111-4111-8111-111111111111',account='22222222-2222-4222-8222-222222222222'
 const bytes=new TextEncoder().encode('Subject: Synthetic proof\\r\\n\\r\\nOrdinary proof body.')
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('')
 const path=owner+'/'+account+'/'+digest+'.eml'
 const verified=ownerArchivePath(owner,{user_id:owner,account_id:account,cloud_archive_path:path})
 if(verified!==path||!await matchesArchiveBytes(verified,bytes))throw Error('Valid original rejected')
 const tampered=bytes.slice();tampered[tampered.length-1]^=1
 if(await matchesArchiveBytes(verified,tampered)||await matchesArchiveBytes(verified,new Uint8Array()))throw Error('Invalid original exposed')
 if(ownerArchivePath(owner,{user_id:owner,account_id:account,cloud_archive_path:'old-unverified.eml'})!==null)throw Error('Unverified path accepted')
 const fallback=await buildMailDocument(null,'Archived plain text')
 if(fallback.origin!=='text'||!JSON.stringify(fallback.nodes).includes('Archived plain text'))throw Error('Text fallback lost')
})
