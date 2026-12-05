export const ledgerOrigin='https://qiledger.pages.dev'
export function readLedgerDraftRequest(search:string){
 const q=new URLSearchParams(search)
 const request=q.get('request')||''
 return q.get('ledger_bridge')==='1'&&q.get('origin')===ledgerOrigin&&/^[A-Za-z0-9_-]{32}$/.test(request)?{request,origin:ledgerOrigin,verifiedReceipt:q.get('receipt')==='sha256'}:null
}
export function ledgerDraftMessage(request:string,batch:unknown,deliveryId:string=crypto.randomUUID()){
 if(!/^[A-Za-z0-9_-]{32}$/.test(request)||!/^[a-f0-9-]{36}$/i.test(deliveryId))throw Error('草稿回传标识无效')
 const value=JSON.stringify({type:'submission-hub:ledger-draft:v1',request,deliveryId,committed:false,batch})
 if(new TextEncoder().encode(value).length>160000)throw Error('草稿过大，请分批识别')
 return value
}
export async function ledgerDraftDigest(message:string){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(message))
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}
export function isLedgerDraftReceipt(data:unknown,request:string,digest:string){
 if(typeof data!=='string'||data.length>512)return false
 try{const v=JSON.parse(data);return /^[a-f0-9]{64}$/.test(digest)&&v?.type==='qi-ledger:draft-received:v1'&&v.request===request&&v.digest===digest}catch{return false}
}
