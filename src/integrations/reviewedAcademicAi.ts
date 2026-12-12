import {supabase} from '../lib/supabase'
import {createDefaultChecklist} from '../lib/preparation'
import {validateQiHubPaperFields} from './qihubPaperTimelineCrud'
import {validateQiHubResearchTopic} from './qihubResearchTopicCrud'
import {validateQiHubManuscriptDraft} from './qihubManuscriptDraftCrud'
import {validateQiHubJournalProfile} from './qihubJournalProfileCrud'
import {intakeSchema} from '../../supabase/functions/_shared/ai-business-intake.mjs'

export type AcademicIntakeKind='paper'|'manuscript'|'topic'|'journal'
export const academicIntakeTables={paper:'papers',manuscript:'manuscript_drafts',topic:'research_topics',journal:'journal_profiles'} as const
const listFields=new Set(['authors','quartile_zh','keywords','methods','data_sources','subject_tags','selection_tags','indexing'])
const linkFields=new Set(['links','external_links','third_party_links'])
const numberFields=new Set(['apc_amount','revision_round','target_word_count','current_word_count','figure_count','table_count','reference_count','impact_factor','acceptance_rate','first_decision_days','total_review_days'])
const integerFields=new Set(['revision_round','target_word_count','current_word_count','figure_count','table_count','reference_count','first_decision_days','total_review_days'])
const lines=(v:string)=>v.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
export function reviewedAcademicFields(kind:AcademicIntakeKind,raw:Record<string,string|null>){
 const schema=intakeSchema(kind)
 if(!schema||!Object.hasOwn(academicIntakeTables,kind))throw Error('不支持的学术录入类型')
 const payload:Record<string,unknown>={}
 for(const [key,label] of Object.entries(schema.fields)){
  const v=(raw[key]??'').trim()
  if(listFields.has(key)){payload[key]=lines(v);continue}
  if(linkFields.has(key)){
   payload[key]=lines(v).map(s=>{const i=s.indexOf('|');if(i<=0)throw Error(label+'：每行必须为「名称 | URL」');return {label:s.slice(0,i).trim(),url:s.slice(i+1).trim()}})
   continue
  }
  if(numberFields.has(key)){
   if(!v){payload[key]=null;continue}
   if(!/^\d+(?:\.\d+)?$/.test(v))throw Error(label+'必须为非负数字')
   const n=Number(v)
   if(!Number.isFinite(n)||(integerFields.has(key)&&!Number.isSafeInteger(n)))throw Error(label+'数字无效')
   payload[key]=n;continue
  }
  if(key==='deadline'||key.endsWith('_date')){
   if(v&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))throw Error(label+'日期无效')
  }
  payload[key]=v||null
 }
 for(const [key,choices] of Object.entries(schema.enums)){
  const v=raw[key]
  if(typeof v!=='string'||!Object.hasOwn(choices,v))throw Error('请核对并选择 '+key)
  payload[key]=v
 }
 if(kind==='paper')return {...validateQiHubPaperFields({...payload,prev_id:null}),files:[]}
 if(kind==='manuscript')return validateQiHubManuscriptDraft({...payload,topic_id:null,primary_journal_id:null,submitted_paper_id:null,target_journal_ids:[],checklist:createDefaultChecklist()})
 if(kind==='topic')return validateQiHubResearchTopic(payload)
 return validateQiHubJournalProfile({...payload,is_favorite:false})
}

export type ReviewedRow={id:string;values:Record<string,string|null>}
async function verifyOwner(owner:string){
 const {data,error}=await supabase.auth.getUser()
 if(error||data.user?.id!==owner)throw Error('账号已切换，请重新识别')
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** One atomic batch, stable client-generated IDs, explicit owner, no upsert.
 * Network failure is an unconfirmed outcome; reconcile using the same IDs.
 * No automatic retries or overwrite of existing rows. */
export async function commitReviewedAcademic(kind:AcademicIntakeKind,owner:string,rows:ReviewedRow[]){
 if(!rows.length||rows.length>20||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!uuid.test(r.id)))throw Error('草稿批次无效')
 const payload=rows.map(r=>({...reviewedAcademicFields(kind,r.values),id:r.id,user_id:owner}))
 await verifyOwner(owner)
 const table=academicIntakeTables[kind]
 const select='*'
 const canonical=(value:unknown):string=>{
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
  if(value&&typeof value==='object')return '{'+Object.entries(value as Record<string,unknown>).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}'
  return JSON.stringify(value)??'undefined'
 }
 const ids=rows.map(r=>r.id)
 const matches=(data:unknown)=>{
  if(!Array.isArray(data)||data.length!==payload.length)return false
  return payload.every(p=>data.some(r=>r&&r.id===p.id&&r.user_id===owner&&Object.entries(p).every(([key,value])=>canonical(r[key])===canonical(value))))
 }
 const before=await (supabase.from(table) as any).select(select).eq('user_id',owner).in('id',ids)
 if(before.error)throw Error('无法核对已有写入；未发起新增')
 if(matches(before.data)){await verifyOwner(owner);return ids}
 if(before.data?.length)throw Error('草稿批次已有不完整或不匹配记录；停止写入')
 await verifyOwner(owner)
 let confirmed=false
 try{
  const result=await (supabase.from(table) as any).insert(payload).select(select)
  confirmed=!result.error&&matches(result.data)
 }catch{/* reconcile; never blindly retry */}
 if(!confirmed){
  await verifyOwner(owner)
  const after=await (supabase.from(table) as any).select(select).eq('user_id',owner).in('id',ids)
  if(after.error||!matches(after.data))throw Error('新增未取得完整回执；保留原草稿标识，重试前自动核对，不会重复新增')
 }
 await verifyOwner(owner)
 return ids
}
