import { supabase } from './supabase'
import { readAllById } from './journal-query.mjs'

type AcademicTable='papers'|'journal_profiles'|'research_topics'|'manuscript_drafts'
// RLS is authoritative; an explicit owner filter and returned owner check
// also prevent an obsolete session from publishing another account's rows.
// A short page is not proof of completion: PostgREST may enforce a lower cap.
export async function readAcademicRows<T extends {id:string}>(table:AcademicTable,owner:string,columns='*',isCurrent:()=>boolean=()=>true):Promise<T[]>{
  if(!owner)throw Error('Missing academic account')
  return readAllById<T>(async(cursor,size)=>{
    if(!isCurrent())throw Error('Academic read superseded')
    let query=(supabase.from(table) as any).select(columns).eq('user_id',owner).order('id',{ascending:true}).limit(size)
    if(cursor!==null)query=query.gt('id',cursor)
    const result=await query
    if(!isCurrent())throw Error('Academic read superseded')
    if(result.error)throw result.error
    if(!Array.isArray(result.data))throw Error('Missing academic page')
    for(const row of result.data)if(row.user_id!==owner)throw Error('Academic page owner mismatch')
    return result.data as T[]
  })
}
