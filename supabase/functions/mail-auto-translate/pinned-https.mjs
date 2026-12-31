// Narrow HTTPS transport for approved bounded translation requests only.
// Connect to a validated numeric IPv4 (no second DNS), verify TLS against
// original hostname, no redirects, no HTTP proxy, no unsafe fetch fallback.
const enc=new TextEncoder(), dec=new TextDecoder();
const MAX_BODY=32768,MAX_HEAD=8192,MAX_WIRE=65536;
export function publicIPv4(s){
 if(typeof s!=='string'||!/^\d{1,3}(\.\d{1,3}){3}$/.test(s))return false;
 const p=s.split('.').map(Number);
 if(p.some(n=>!Number.isInteger(n)||n<0||n>255)||p.join('.')!==s)return false;
 const [a,b,c]=p;
 return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||
 a===192&&(b===168||b===0&&[0,2].includes(c)||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
const cat=(a,b)=>{const x=new Uint8Array(a.length+b.length);x.set(a);x.set(b,a.length);return x;};
const lineEnd=(b,start=0)=>{for(let i=start;i+1<b.length;i++)if(b[i]===13&&b[i+1]===10)return i;return -1};
const headerEnd=b=>{for(let i=0;i+3<b.length;i++)if(b[i]===13&&b[i+1]===10&&b[i+2]===13&&b[i+3]===10)return i;return -1};
function decodeChunks(b){
 let pos=0,out=new Uint8Array();
 while(true){
  const end=lineEnd(b,pos);if(end<0)return null;
  const line=dec.decode(b.subarray(pos,end));
  if(!/^[0-9a-fA-F]{1,8}$/.test(line))throw Error('invalid response framing');
  const n=parseInt(line,16);pos=end+2;
  if(n===0){if(b.length<pos+2)return null;if(b[pos]!==13||b[pos+1]!==10||b.length!==pos+2)throw Error('unsupported response trailer');return out}
  if(n+out.length>MAX_BODY)throw Error('response too large');
  if(b.length<pos+n+2)return null;
  if(b[pos+n]!==13||b[pos+n+1]!==10)throw Error('invalid response framing');
  out=cat(out,b.subarray(pos,pos+n));pos+=n+2;
 }
}
// Preserve only a fixed transport code. Never read, store or expose error bodies/headers.
export class ProviderHttpError extends Error {
 constructor(status){super('Provider HTTP response rejected');this.name='ProviderHttpError';this.providerStatus=status;}
}
export function providerFailure(value){
 if(!(value instanceof ProviderHttpError))return {};
 const status=value.providerStatus;
 const failure_code=status===429?'provider_rate_limit':status===402?'provider_credit_limit':status===401||status===403?'provider_auth_failed':'provider_http_error';
 return {failure_source:'provider',failure_code,provider_http_status:status};
}
export function isCompleteChatOutput(data){
 const reason=data?.choices?.[0]?.finish_reason;
 // Some compatible endpoints omit finish_reason; validated non-empty text still required.
 return reason==null||reason==='stop';
}
export function parseResponse(wire,eof=false){
 const end=headerEnd(wire);
 if(end<0){if(wire.length>MAX_HEAD||eof)throw Error('response header incomplete');return null;}
 if(end>MAX_HEAD)throw Error('response header too large');
 const lines=dec.decode(wire.subarray(0,end)).split('\r\n'),status=/^HTTP\/1\.[01] (\d{3})(?: |$)/.exec(lines.shift()||'');
 if(!status)throw Error('HTTP status rejected');
 const httpStatus=Number(status[1]);
 if(httpStatus<200||httpStatus>=300)throw new ProviderHttpError(httpStatus);
 const fields=new Map();
 for(const line of lines){const i=line.indexOf(':');const k=line.slice(0,i).toLowerCase(),v=line.slice(i+1).trim();
  if(i<=0||!(/^[a-z0-9-]+$/.test(k))||/[\r\n\0]/.test(v))throw Error('invalid response header');
  if(fields.has(k)&&['content-length','transfer-encoding','content-encoding'].includes(k))throw Error('ambiguous framing');
  fields.set(k,v);
 }
 if(fields.has('content-encoding')&&fields.get('content-encoding').toLowerCase()!=='identity')throw Error('unsupported response encoding');
 const b=wire.subarray(end+4),te=fields.get('transfer-encoding'),cl=fields.get('content-length');
 if(te){if(cl||te.toLowerCase()!=='chunked')throw Error('unsupported transfer encoding');const decoded=decodeChunks(b);if(decoded===null){if(eof)throw Error('incomplete chunks');return null}return JSON.parse(dec.decode(decoded));}
 if(cl!==undefined){if(!/^\d{1,8}$/.test(cl)||Number(cl)>MAX_BODY)throw Error('invalid content length');const n=Number(cl);if(b.length<n){if(eof)throw Error('incomplete response');return null}if(b.length!==n)throw Error('unexpected response bytes');return JSON.parse(dec.decode(b))}
 if(b.length>MAX_BODY)throw Error('response body too large');
 return eof?JSON.parse(dec.decode(b)):null;
}
export async function pinnedChatPost(url,ops,prepare,timeoutMs=10000,onWrite=()=>{}){
 const u=new URL(url);
 if(u.protocol!=='https:'||u.port||u.username||u.password||u.search||u.hash||!/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]{1,62}$/i.test(u.hostname)||!/^[A-Za-z0-9._/-]+$/.test(u.pathname)||u.pathname.includes('//'))throw Error('unsafe approved URL');
 if(!ops?.resolve||!ops?.connect||!ops?.startTls)throw Error('pinned TLS unavailable');
 let raw=null,tls=null,timedOut=false,timer;
 const close=x=>{try{x?.close()}catch{}};
 const live=()=>{if(timedOut)throw Error('pinned TLS timeout')};
 const task=async()=>{
  const addresses=await ops.resolve(u.hostname,'A');live();
  if(!Array.isArray(addresses)||!addresses.length||addresses.length>16||!addresses.every(publicIPv4))throw Error('DNS address rejected');
  const ip=addresses[0];raw=await ops.connect({hostname:ip,port:443,transport:'tcp'});
  if(timedOut){close(raw);live();}
  if(raw.remoteAddr?.hostname!==ip||raw.remoteAddr?.port!==443)throw Error('numeric peer mismatch');
  // Numeric connect is the sole network destination. No second lookup is used.
  tls=await ops.startTls(raw,{hostname:u.hostname,alpnProtocols:['http/1.1']});
  if(timedOut){close(tls);live();}
  if(tls.remoteAddr?.hostname!==ip||tls.remoteAddr?.port!==443)throw Error('TLS peer mismatch');
  if(typeof tls.handshake!=='function')throw Error('explicit certificate handshake unavailable');
  const verified=await tls.handshake();live();
  if(verified?.alpnProtocol&&verified.alpnProtocol!=='http/1.1')throw Error('unsupported TLS protocol');
  // Only after successful hostname certificate verification. prepare reads
  // credential, builds bounded request and rechecks dispatch authorization.
  const request=await prepare();live();if(!request)return null;
  const body=enc.encode(JSON.stringify(request.body));
  if(body.length>32768)throw Error('request too large');
  const headers=['POST '+u.pathname+' HTTP/1.1','Host: '+u.hostname,'Connection: close','Accept: application/json','Accept-Encoding: identity','Content-Length: '+body.length];
  for(const [k,v] of Object.entries(request.headers)){
   if(!['authorization','x-api-key','content-type'].includes(k.toLowerCase())||typeof v!=='string'||v.length>8192||/[\r\n\0]/.test(v))throw Error('unsafe request header');
   headers.push(k+': '+v)
  }
  const req=cat(enc.encode(headers.join('\r\n')+'\r\n\r\n'),body);
  for(let n=0;n<req.length;){live();if(n===0)onWrite();const k=await tls.write(req.subarray(n));if(!Number.isInteger(k)||k<1||k>req.length-n)throw Error('socket write incomplete');n+=k;}
  let wire=new Uint8Array();const buf=new Uint8Array(4096);
  for(;;){live();const n=await tls.read(buf);live();if(n===null)return parseResponse(wire,true);if(!Number.isInteger(n)||n<1||n>buf.length)throw Error('socket read incomplete');wire=cat(wire,buf.subarray(0,n));if(wire.length>MAX_WIRE)throw Error('response too large');const parsed=parseResponse(wire);if(parsed!==null)return parsed;}
 };
 try{return await Promise.race([task(),new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;close(tls||raw);reject(Error('pinned TLS timeout'))},timeoutMs)})]);}
 finally{clearTimeout(timer);close(tls||raw);}
}
