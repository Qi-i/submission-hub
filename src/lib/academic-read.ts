import { supabase } from './supabase'
import { readAllById } from './journal-query.mjs'
import { applyAcademicDelta, createAcademicDeltaCache, knownAcademicRecords } from './academic-delta.mjs'

const academicDeltaCache=createAcademicDeltaCache()
export function activateAcademicReadOwner(owner:string|null){academicDeltaCache.activate(owner)}

type AcademicTable='papers'|'journal_profiles'|'research_topics'|'manuscript_drafts'
// RLS is authoritative; an explicit owner filter and returned owner check
// also prevent an obsolete session from publishing another account's rows.
// A short page is not proof of completion: PostgREST may enforce a lower cap.
export async function readAcademicRows<T extends {id:string}>(table:AcademicTable,owner:string,columns='*',isCurrent:()=>boolean=()=>true):Promise<T[]>{
  if(!owner)throw Error('Missing academic account')
  if(!isCurrent())throw Error('Academic read superseded')
  const ticket=columns==='*'?academicDeltaCache.begin(owner,table):null
  if(ticket){
    const result=await (supabase as any).rpc('academic_record_delta',{p_owner:owner,p_entity:table,p_known:knownAcademicRecords(ticket.base)})
    if(!isCurrent()||!academicDeltaCache.owns(ticket))throw Error('Academic read superseded')
    if(!result.error){
      const next=applyAcademicDelta(ticket.base,result.data,owner,table)
      if(!academicDeltaCache.publish(ticket,next))throw Error('Academic read superseded by a newer snapshot')
      // Components cannot mutate the authoritative cached row objects.
      return structuredClone([...next.values()].map(entry=>entry.row)) as unknown as T[]
    }
    // Only a missing RPC permits legacy fallback. A failed or invalid delta
    // cannot be mistaken for an empty inventory or confirmed deletion.
    if(result.error.code!=='PGRST202')throw result.error
  }
  return readAllById<T>(async(cursor,size)=>{
    if(!isCurrent()||(ticket&&!academicDeltaCache.owns(ticket)))throw Error('Academic read superseded')
    let query=(supabase.from(table) as any).select(columns).eq('user_id',owner).order('id',{ascending:true}).limit(size)
    if(cursor!==null)query=query.gt('id',cursor)
    const result=await query
    if(!isCurrent()||(ticket&&!academicDeltaCache.owns(ticket)))throw Error('Academic read superseded')
    if(result.error)throw result.error
    if(!Array.isArray(result.data))throw Error('Missing academic page')
    for(const row of result.data)if(row.user_id!==owner)throw Error('Academic page owner mismatch')
    return result.data as T[]
  })
}
