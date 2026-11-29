export const ledgerOrigin='https://qiledger.pages.dev'
export function readLedgerDraftRequest(search:string){
 const q=new URLSearchParams(search)
 const request=q.get('request')||''
 return q.get('ledger_bridge')==='1'&&q.get('origin')===ledgerOrigin&&/^[A-Za-z0-9_-]{32}$/.test(request)?{request,origin:ledgerOrigin}:null
}
export function ledgerDraftMessage(request:string,batch:unknown){
 const value=JSON.stringify({type:'submission-hub:ledger-draft:v1',request,committed:false,batch})
 if(new TextEncoder().encode(value).length>160000)throw Error('草稿过大，请分批识别')
 return value
}
export function isLedgerDraftReceipt(data:unknown,request:string){
 if(typeof data!=='string'||data.length>512)return false
 try{const v=JSON.parse(data);return v?.type==='qi-ledger:draft-received:v1'&&v.request===request}catch{return false}
}
