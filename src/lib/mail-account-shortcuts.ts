// Presentation only: use the authenticated account snapshot supplied by the caller.
// Never derive labels from the address or group different account IDs together.
type AccountLabel={id:string;address:string;provider:string;display_name?:string;short_label?:string;logo_symbol?:string;logo_url?:string|null}
const providerLabels:Record<string,string>={coremail:'C',qq:'QQ','126':'126',gmail:'G',outlook:'Outlook',other:'@'}
const staffNames=new Set(['新大教工','新大教工邮箱','新疆大学教工','新疆大学教工邮箱'])
const compact=(s:unknown)=>typeof s==='string'?s.trim():''
export function accountBrandSymbol(a:AccountLabel){
 const label=compact(a.short_label),name=compact(a.display_name),symbol=compact(a.logo_symbol),fallback=providerLabels[a.provider]||'@'
 const isCompact=(s:string,max=8)=>!!s&&Array.from(s).length<=max&&!s.includes('@')
 if(isCompact(symbol))return symbol
 if(staffNames.has(label)||staffNames.has(name)||a.address.toLowerCase().endsWith('@xju.edu.cn'))return 'XJU'
 const common=label.toLowerCase().replace(/\s+/g,'').replace(/邮箱$/,'')
 if(['qq','gmail','outlook','126','coremail'].includes(common))return fallback
 if(isCompact(label,5)&&label!==a.address&&(!label.includes('邮箱')||label!==name))return label
 return fallback
}
export function mailAccountShortcuts(accounts:readonly AccountLabel[]){
 const rows=accounts.map(a=>({a,base:accountBrandSymbol(a)})),counts=new Map<string,number>(),used=new Set<string>(),next=new Map<string,number>()
 for(const {base} of rows){const key=base.toLowerCase();counts.set(key,(counts.get(key)||0)+1)}
 return rows.map(({a,base})=>{const key=base.toLowerCase();let label=base
  if((counts.get(key)||0)>1){
   let n=(next.get(key)||0)+1
   while(counts.has((base+'·'+n).toLowerCase())||used.has((base+'·'+n).toLowerCase()))n++
   label=base+'·'+n;next.set(key,n)
  }
  used.add(label.toLowerCase())
  return {id:a.id,label,title:label+'：'+a.address}
 })
}

export function accountBrandImage(value:unknown):string|null {
 if(typeof value!=='string'||value.length>600)return null
 try{const url=new URL(value.trim());return url.protocol==='https:'&&!url.username&&!url.password&&url.hostname.includes('.')?url.href:null}catch{return null}
}
