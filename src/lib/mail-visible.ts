import {parse} from 'parse5'
import {makeMailReader} from '../../supabase/functions/_shared/mail-readable.mjs'
const reader=makeMailReader(parse)
// Only remove legacy provider-generated bracketed image placeholders. Do not invent
// logos or suppress ordinary prose that happens to mention a brand.
export const stripMailDisplayArtifacts=(value:string)=>value.replace(/\[(?:image|img|logo|图片|图像)\s*:\s*[^\]\r\n]{0,160}\]/giu,'').replace(/^[ \t]+$/gm,'')
export const readableMailText=(input?:unknown)=>stripMailDisplayArtifacts(reader.read(input)).trim()
export const readableMailView=(input?:unknown)=>{
 const source=reader.view(input)
 return {...source,text:stripMailDisplayArtifacts(source.text).trim(),parts:source.parts.map(p=>({...p,text:stripMailDisplayArtifacts(p.text)})).filter(p=>p.text),blocks:source.blocks.map(b=>({...b,text:stripMailDisplayArtifacts(b.text).trim()})).filter(b=>b.text)}
}