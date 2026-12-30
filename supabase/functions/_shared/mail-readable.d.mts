export const BODY_FORMAT:string
export function makeMailReader(parse:(source:string)=>any): {read:(input?:unknown,format?:'plain'|'stored'|'html')=>string,mime:(message:{text?:string|null,html?:string|null})=>string}
export function sensitiveMail(subject:unknown,body?:unknown):boolean
