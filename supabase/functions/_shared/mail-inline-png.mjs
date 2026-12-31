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
export function createInlinePngResolver(attachments) {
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
    if (!item || item.mimeType?.toLowerCase() !== 'image/png' ||
        (item.disposition && item.disposition.toLowerCase() !== 'inline')) return null;
    const raw = item.content;
    const bytes = raw instanceof Uint8Array ? raw : raw instanceof ArrayBuffer ? new Uint8Array(raw) : null;
    if (!bytes || images.length >= MAX_COUNT || bytesUsed + bytes.length > MAX_TOTAL) return null;
    const dimensions = header(bytes);
    if (!dimensions || pixelsUsed + dimensions.width*dimensions.height > MAX_TOTAL_PIXELS) return null;
    const key = 'img' + images.length;
    images.push({key, mimeType:'image/png', ...dimensions, bytes:new Uint8Array(bytes)});
    bytesUsed += bytes.length; pixelsUsed += dimensions.width*dimensions.height;
    chosen.set(id,key); return key;
  }
  return {resolve, assets:()=>images.slice()};
}
