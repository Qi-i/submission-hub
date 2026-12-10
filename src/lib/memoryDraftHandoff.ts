export const memoryOrigin='https://qi-i.github.io'
export type MemoryDraftRequest={request:string;origin:typeof memoryOrigin}
export function readMemoryDraftRequest(search:string):MemoryDraftRequest|null{
 const q=new URLSearchParams(search),request=q.get('request')||''
 return q.get('memory_bridge')==='1'&&q.get('origin')===memoryOrigin&&/^[A-Za-z0-9_-]{32}$/.test(request)?{request,origin:memoryOrigin}:null
}
export function memoryDraftMessage(request:string,records:unknown){
 if(!/^[A-Za-z0-9_-]{32}$/.test(request)||!Array.isArray(records)||!records.length||records.length>20)throw Error('演出草稿批次无效')
 const value=JSON.stringify({type:'submission-hub:memory-draft:v1',request,committed:false,records})
 if(new TextEncoder().encode(value).length>160000)throw Error('演出草稿过大，请分批识别')
 return value
}
export function isMemoryDraftReceipt(data:unknown,request:string){
 if(typeof data!=='string'||data.length>512)return false
 try{const v=JSON.parse(data);return v?.type==='live-memory:draft-received:v1'&&v.request===request}catch{return false}
}
export async function sendMemoryDraft(handoff:MemoryDraftRequest,records:unknown){
 const target=window.opener as Window|null
 if(!target||target.closed)throw Error('原演出窗口不可用，请勿重复录入')
 const message=memoryDraftMessage(handoff.request,records)
 await new Promise<void>((resolve,reject)=>{
  let timer:number
  const clean=()=>{window.clearTimeout(timer);window.removeEventListener('message',receive)}
  const receive=(e:MessageEvent)=>{if(e.origin!==handoff.origin||e.source!==target||!isMemoryDraftReceipt(e.data,handoff.request))return;clean();resolve()}
  window.addEventListener('message',receive)
  timer=window.setTimeout(()=>{clean();reject(Error('未收到原演出窗口回执，请核对该窗口，不自动重发'))},8000)
  try{target.postMessage(message,handoff.origin)}catch(e){clean();reject(e)}
 })
}
