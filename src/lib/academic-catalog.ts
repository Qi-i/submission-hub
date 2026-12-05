import { supabase } from './supabase'
import type { JournalProfile } from './preparation'
import type { Paper } from './types'
import { deriveAutomaticJournalProfiles, normalizeJournalIdentity } from './journal-auto-catalog'
import { reconcilePendingCatalog, definitiveLegacySchemaError, automaticJournalId, automaticJournalIntentStore } from './journal-query.mjs'

export function normalizeAcademicJournal(journal:JournalProfile):JournalProfile{
  return {...journal,third_party_links:Array.isArray(journal.third_party_links)?journal.third_party_links:[],
    subject_tags:Array.isArray(journal.subject_tags)?journal.subject_tags:[],
    selection_tags:Array.isArray(journal.selection_tags)?journal.selection_tags:[],
    indexing:Array.isArray(journal.indexing)?journal.indexing:[]}
}
export function catalogIntents(owner:string){
  let storage:Storage|undefined
  try{storage=globalThis.localStorage}catch{/* Block automatic writes when intent persistence is unavailable. */}
  return automaticJournalIntentStore(owner,storage)
}
function legacyPayload(journal:JournalProfile){
  const {name_zh,official_abbreviation,scope_zh,selection_tags,selection_notes,...legacy}=journal
  return {...legacy,notes:journal.notes||'系统根据投稿历史自动建立的简易期刊档案。'}
}
export async function reconcileAcademicCatalog(owner:string,journalRows:JournalProfile[],paperRows:Paper[],previous:Map<string,JournalProfile>,isCurrent:()=>boolean,remember:(pending:Map<string,JournalProfile>)=>void,allowAutomatic:boolean){
  const check=()=>{if(!isCurrent())throw Error('Academic catalog read superseded')}
  check()
  const intents=catalogIntents(owner)
  let current=journalRows.map(normalizeAcademicJournal)
  const pending=new Map(reconcilePendingCatalog(current,[...previous.values()],normalizeJournalIdentity).map(row=>[row.id,row] as const))
  const confirmedIds=new Set(current.map(row=>row.id))
  for(const id of confirmedIds)if(intents.has(id))intents.clear(id)
  for(const id of previous.keys())if(!pending.has(id))intents.clear(id)
  const automatic:JournalProfile[]=[]
  if(allowAutomatic){
    for(const row of deriveAutomaticJournalProfiles(paperRows,[...current,...pending.values()],owner)){
      const id=await automaticJournalId(owner,normalizeJournalIdentity(row.name))
      check()
      if(confirmedIds.has(id)){intents.clear(id);continue}
      const candidate={...row,id}
      pending.set(id,candidate)
      if(!intents.has(id)&&intents.mark(id))automatic.push(candidate)
    }
    // Keep uncertain writes as pending across refreshes. Only a confirmed
    // schema error permits the compatibility retry, never a network failure.
    remember(pending)
    if(automatic.length){
      let result=await (supabase.from('journal_profiles') as any).insert(automatic).select('*')
      check()
      if(definitiveLegacySchemaError(result.error)){
        result=await (supabase.from('journal_profiles') as any).insert(automatic.map(legacyPayload)).select('*')
        check()
      }
      if(!result.error){
        const allowed=new Set(automatic.map(row=>row.id))
        const confirmed=((result.data||[]) as JournalProfile[]).filter(row=>row.user_id===owner&&allowed.has(row.id)).map(normalizeAcademicJournal)
        for(const row of confirmed){pending.delete(row.id);intents.clear(row.id)}
        current=[...confirmed,...current]
      }
    }
  }
  check()
  remember(pending)
  return {rows:[...pending.values(),...current],pending}
}
