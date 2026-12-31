// Execute with: deno test tests/mail-document-runtime.test.ts
import {buildMailDocument} from '../supabase/functions/_shared/mail-document-runtime.ts'
import {fingerprintDocument} from '../supabase/functions/_shared/mail-document.mjs'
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
