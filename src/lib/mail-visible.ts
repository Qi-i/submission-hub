import {parse} from 'parse5'
import {makeMailReader} from '../../supabase/functions/_shared/mail-readable.mjs'
const reader=makeMailReader(parse)
// Only remove legacy provider-generated bracketed image placeholders. Do not invent
// logos or suppress ordinary prose that happens to mention a brand.
export const stripMailDisplayArtifacts=(value:string)=>value.replace(/\[(?:image|img|logo|图片|图像)\s*:\s*[^\]\r\n]{0,160}\]/giu,'').replace(/^[ \t]+$/gm,'')
export const readableMailText=(input?:unknown)=>stripMailDisplayArtifacts(reader.read(input)).trim()

// Some historical plain-text archives contain the same leading image-alt and
// URL twice (HTML-to-text lost the image). Collapse only that exact repeated
// pair; retain its URL, never guess a missing image or modify stored text.
export const collapseRepeatedLegacyLogoHeader=(value:string)=>value.replace(
 /^\s*Logo:\s*([^\r\n()]{1,70}?)\s*\(\s*(https?:\/\/[^\s()]+)\s*\)\s*Logo:\s*\1\s*\(\s*\2\s*\)\s*/iu,
 '$1 ($2)\n\n')

export const readableMailView=(input?:unknown)=>{
 const original=reader.view(input)
 const collapsed=original.links.length===0?collapseRepeatedLegacyLogoHeader(original.text):original.text
 const source=collapsed===original.text?original:reader.view(collapsed)
 return {...original,text:stripMailDisplayArtifacts(original.text).trim(),parts:original.parts.map(p=>({...p,text:stripMailDisplayArtifacts(p.text)})).filter(p=>p.text),blocks:source.blocks.map(b=>({...b,text:stripMailDisplayArtifacts(b.text).trim()})).filter(b=>b.text)}
}