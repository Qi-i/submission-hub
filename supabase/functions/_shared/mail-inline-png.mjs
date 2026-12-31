// Candidate-only: build once for an owner's already authorized, parsed MIME message.
// Resolves referenced inline PNGs locally. No network, data: URLs, model input or writes.
// The caller must pass attachments belonging to the same message/related scope;
// ambiguous IDs are unavailable. Return bytes only to an owner-scoped raster decoder,
// not as trusted HTML. Full decoding/re-encoding is a later integration gate.
const MAX_FILE = 1024 * 1024, MAX_TOTAL = 2 * MAX_FILE, MAX_COUNT = 8;
const MAX_SIDE = 4096, MAX_PIXELS = 4000000, MAX_TOTAL_PIXELS = 8000000;
const SIG = [137,80,78,71,13,10,26,10];
function normalized(value) {
  if (typeof value !== 'string' || value.length > 256) return null;
  const id = value.trim().replace(/^<([^<>]+)>$/, '$1');
  return /^[A-Za-z0-9_.+@=-]{1,200}$/.test(id) ? id : null;
}
function reference(src) {
  if (typeof src !== 'string' || src.length > 768 || !/^cid:/i.test(src)) return null;
  try { return normalized(decodeURIComponent(src.slice(4))); } catch { return null; }
}
function header(bytes) {
  if (bytes.length < 45 || bytes.length > MAX_FILE || SIG.some((v,i)=>bytes[i] !== v)) return null;
  const b = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (b.getUint32(8) !== 13 || b.getUint32(12) !== 0x49484452) return null;
  const width = b.getUint32(16), height = b.getUint32(20);
  if (width < 2 || height < 2 || width > MAX_SIDE || height > MAX_SIDE || width*height > MAX_PIXELS) return null;
  return {width,height};
}
// Read only baseline SOF0 dimensions. Reject malformed/unsupported JPEGs
// before invoking the pinned decoder. Progressive images are omitted.
function jpegHeader(bytes){
 if(bytes.length<30||bytes.length>MAX_FILE||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)return null
 let p=2,markers=0
 while(p+4<bytes.length&&++markers<=256){
  if(bytes[p++]!==255)return null
  while(p<bytes.length&&bytes[p]===255)p++
  const type=bytes[p++]
  if(type===0xda||type===0xd9||p+2>bytes.length)return null
  const length=(bytes[p]<<8)|bytes[p+1];if(length<2||p+length>bytes.length)return null
  if(type>=0xc0&&type<=0xcf&&![0xc4,0xc8,0xcc].includes(type)){
    if(type!==0xc0||length<11||bytes[p+2]!==8)return null
    const height=(bytes[p+3]<<8)|bytes[p+4],width=(bytes[p+5]<<8)|bytes[p+6],components=bytes[p+7]
    if(![1,3].includes(components)||length!==8+3*components||width<2||height<2||width>MAX_SIDE||height>MAX_SIDE||width*height>MAX_PIXELS)return null
    return {width,height}
  }
  p+=length
 }
 return null
}
export function createInlinePngResolver(attachments,{allowJpeg=false}={}) {
  const byId = new Map(), chosen = new Map(), images = [];
  let bytesUsed = 0, pixelsUsed = 0;
  if (Array.isArray(attachments) && attachments.length <= 256) for (const item of attachments) {
    const id = normalized(item?.contentId); if (id) byId.set(id, byId.has(id) ? null : item);
  }
  function resolve(src) {
    const id = reference(src);
    if (!id) return null;
    if (chosen.has(id)) return chosen.get(id);
    const item = byId.get(id);
    const mimeType=item?.mimeType?.toLowerCase();
    if (!item || !(mimeType==='image/png'||(allowJpeg&&mimeType==='image/jpeg')) ||
        (item.disposition && item.disposition.toLowerCase() !== 'inline')) return null;
    const raw = item.content;
    const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
    if (!bytes || images.length >= MAX_COUNT || bytesUsed + bytes.length > MAX_TOTAL) return null;
    const dimensions = mimeType==="image/jpeg"?jpegHeader(bytes):header(bytes);
    if (!dimensions || pixelsUsed + dimensions.width*dimensions.height > MAX_TOTAL_PIXELS) return null;
    const key = 'img' + images.length;
    images.push({key, mimeType, ...dimensions, bytes:new Uint8Array(bytes)});
    bytesUsed += bytes.length; pixelsUsed += dimensions.width*dimensions.height;
    chosen.set(id,key); return key;
  }
  return {resolve, assets:()=>images.slice()};
}
