// Decode and rewrite bounded static PNGs. No SVG, metadata, APNG, external URLs.
// Strict subset: 8-bit grayscale/RGB/RGBA, no interlacing. Unsupported files are
// omitted, not served as unchecked bytes. Caller supplies already scoped bytes.
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let j=0;j<8;j++) c=(c>>>1)^((c&1)?0xedb88320:0)}return (~c)>>>0}
function chunk(name,data){const out=new Uint8Array(data.length+12),v=new DataView(out.buffer);v.setUint32(0,data.length);out.set(new TextEncoder().encode(name),4);out.set(data,8);v.setUint32(out.length-4,crc32(out.subarray(4,-4)));return out}
function join(parts){let off=0;const out=new Uint8Array(parts.reduce((n,x)=>n+x.length,0));for(const p of parts){out.set(p,off);off+=p.length}return out}
export async function sanitizeInlinePng(asset){
 const bytes=asset?.bytes;
 if(!(bytes instanceof Uint8Array)||bytes.length<45||bytes.length>1048576)return null;
 if([137,80,78,71,13,10,26,10].some((x,i)=>x!==bytes[i]))return null;
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const payloads=[];let ihdr=null,end=false,state=0,count=0,offset=8;
 try{
 while(offset+12<=bytes.length&&++count<=256){
   const size=v.getUint32(offset);if(size>bytes.length-offset-12)return null;
   const type=String.fromCharCode(...bytes.subarray(offset+4,offset+8));
   const data=bytes.subarray(offset+8,offset+8+size);
   if(crc32(bytes.subarray(offset+4,offset+8+size))!==v.getUint32(offset+8+size))return null;
   offset+=size+12;
   if(type==='IHDR'&&count===1&&size===13)ihdr=data;
   else if(type==='IDAT'&&ihdr&&state<=1){state=1;payloads.push(data)}
   else if(type==='IEND'&&state>=1&&size===0){end=true;break}
   else if(['acTL','fcTL','fdAT','tRNS'].includes(type)||/^[A-Z]/.test(type))return null;
   else if(state===1)state=2;
 }
 if(!ihdr||!end||offset!==bytes.length||!payloads.length)return null;
 const h=new DataView(ihdr.buffer,ihdr.byteOffset,13),w=h.getUint32(0),height=h.getUint32(4);
 const bpp={0:1,2:3,4:2,6:4}[ihdr[9]];
 if(!bpp||ihdr[8]!==8||ihdr[10]||ihdr[11]||ihdr[12]||w!==asset.width||height!==asset.height||w<2||height<2||w*height>4000000||Math.max(w,height)>4096)return null;
 const row=w*bpp+1,expected=row*height;
 const reader=new Blob([join(payloads)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
 const raw=new Uint8Array(expected);let copied=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;if(copied+value.length>expected){await reader.cancel();return null}raw.set(value,copied);copied+=value.length}}finally{reader.releaseLock()}
 if(copied!==expected)return null;
 for(let i=0;i<height;i++)if(raw[i*row]>4)return null;
 // Keep validated filtered scanlines; remove all ancillary chunks and rewrite IDAT.
 const zipped=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 if(zipped.length>1048576)return null;
 return join([bytes.subarray(0,8),chunk('IHDR',ihdr),chunk('IDAT',zipped),chunk('IEND',new Uint8Array(0))]);
 }catch{return null}
}

// JPEG decode is supplied by a pinned server-only decoder. Output is a
// freshly generated PNG, never original metadata/EXIF/comment segments.
export async function transcodeInlineJpeg(asset,decode){
 if(typeof decode!=='function'||asset.mimeType!=='image/jpeg'||!(asset.bytes instanceof Uint8Array)||asset.bytes.length>1048576)return null
 const {width,height}=asset
 if(width<2||height<2||Math.max(width,height)>4096||width*height>4000000)return null
 try{
 const pixels=decode(asset.bytes,{useTArray:true,formatAsRGBA:true,tolerantDecoding:false,maxResolutionInMP:4,maxMemoryUsageInMB:48})
 if(!pixels||pixels.width!==width||pixels.height!==height||!(pixels.data instanceof Uint8Array)||pixels.data.length!==width*height*4)return null
 const row=width*3+1,raw=new Uint8Array(row*height);let pos=0
 for(let y=0;y<height;y++){const offset=y*row;for(let x=0;x<width;x++){const i=offset+1+x*3;raw[i]=pixels.data[pos];raw[i+1]=pixels.data[pos+1];raw[i+2]=pixels.data[pos+2];pos+=4}}
 const data=new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
 if(data.length>1048500)return null
 const ihdr=new Uint8Array(13),h=new DataView(ihdr.buffer);h.setUint32(0,width);h.setUint32(4,height);ihdr[8]=8;ihdr[9]=2
 return join([new Uint8Array([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',data),chunk('IEND',new Uint8Array(0))])
 }catch{return null}
}
