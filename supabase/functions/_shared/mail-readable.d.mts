export const BODY_FORMAT:string
export type MailLink={href:string,label:string}
export type MailBlock={kind:'paragraph'|'heading'|'list',text:string}
export type MailPart={text:string,href?:string}
export function makeMailReader(parse:(source:string)=>any): {read:(input?:unknown,format?:'plain'|'stored'|'html')=>string,mime:(message:{text?:string|null,html?:string|null})=>string,view:(input?:unknown)=>{text:string,parts:MailPart[],blocks:MailBlock[],links:MailLink[]}}
export function sensitiveMail(subject:unknown,body?:unknown):boolean
export function modelMailText(value:unknown):string
export function isChineseMail(value:unknown):boolean
export function mailLinkParts(value:unknown):MailPart[]
export function safeMailUrl(value:string):MailLink|null
