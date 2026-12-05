import type { ParsedBackupBundle } from './backup'

const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Row=Record<string,any>
const idOf=(v:unknown)=>typeof v==='string'&&v.trim()?v.trim():null
export function canonicalBackupContents(value:unknown):string {
  return JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)
    ?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item)
}
export async function backupSha256(value:string):Promise<string>{
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),
    byte=>byte.toString(16).padStart(2,'0')).join('')
}
async function legacyUuid(owner:string,kind:string,source:string){
  const hex=await backupSha256(canonicalBackupContents(['submission-hub-restore-v1',owner,kind,source]))
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-5'+hex.slice(13,16)+'-8'+hex.slice(17,20)+'-'+hex.slice(20,32)
}
async function mapRows(raw:unknown[],owner:string,kind:string,version:number){
  const ids=new Map<string,string>(),seen=new Set<string>(),rows:Row[]=[]
  for(const [index,item] of raw.entries()){
    if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('备份 '+kind+' 含无效记录，未写入数据。')
    const row=item as Row,source=idOf(row.id),sourceOwner=idOf(row.user_id)
    if(sourceOwner&&uuidPattern.test(sourceOwner)&&sourceOwner.toLowerCase()!==owner.toLowerCase()){
      throw new Error('备份包含其他账号的记录，不能作为当前账号的完整恢复文件。')
    }
    if(version>=3&&!source)throw new Error('备份 '+kind+' 缺少记录编号，已停止导入。')
    const key=source?(uuidPattern.test(source)?source.toLowerCase():source):null
    if(key&&seen.has(key))throw new Error('备份 '+kind+' 存在重复记录编号，已停止导入。')
    if(key)seen.add(key)
    // Preserve actual online IDs. Legacy non-UUID IDs map deterministically
    // to this owner; ID-less v1/v2 rows include their source position.
    const target=key&&uuidPattern.test(key)?key:
      await legacyUuid(owner,kind,key??canonicalBackupContents([index,row]))
    if(key)ids.set(key,target)
    rows.push({...row,id:target,user_id:owner})
  }
  return {rows,ids}
}
function resolveRef(raw:unknown,map:Map<string,string>){
  const id=idOf(raw)
  if(!id)return null
  const key=uuidPattern.test(id)?id.toLowerCase():id
  return map.get(key)??key
}
/** Normalize references before any existing-ID filtering. Re-exporting the
 * same records or reformatting the JSON cannot create new record identities. */
export async function prepareOnlineRestore(bundle:ParsedBackupBundle,owner:string){
  const papers=await mapRows(bundle.papers,owner,'papers',bundle.version)
  const prep=bundle.preparation
  const journals=await mapRows(prep?.journals??[],owner,'journals',bundle.version)
  const topics=await mapRows(prep?.topics??[],owner,'topics',bundle.version)
  const drafts=await mapRows(prep?.drafts??[],owner,'drafts',bundle.version)
  const normalized={
    version:bundle.version,
    papers:papers.rows.map(row=>({...row,prevId:resolveRef(row.prevId??row.prev_id,papers.ids),prev_id:resolveRef(row.prevId??row.prev_id,papers.ids)})),
    preparation:prep?{
      journals:journals.rows,topics:topics.rows,
      drafts:drafts.rows.map(row=>({...row,topic_id:resolveRef(row.topic_id,topics.ids),
        primary_journal_id:resolveRef(row.primary_journal_id,journals.ids),
        target_journal_ids:Array.isArray(row.target_journal_ids)?row.target_journal_ids.map((id:unknown)=>resolveRef(id,journals.ids)):[],
        submitted_paper_id:resolveRef(row.submitted_paper_id,papers.ids)}))
    }:null,
  }
  // Digest the parsed original contents, not whitespace or export timestamps.
  const digest=await backupSha256(canonicalBackupContents({papers:bundle.papers,preparation:bundle.preparation}))
  return {bundle:normalized as unknown as ParsedBackupBundle,digest}
}
