export function normalize(value:unknown):string;
export type JournalIndexRow<T>={journal:T;text:string;issns:string[]};
export function buildJournalIndex<T extends {id:string;name:string}>(journals:readonly T[]):JournalIndexRow<T>[];
export function selectJournalIndex<T>(index:readonly JournalIndexRow<T>[],query:string,favoritesOnly?:boolean):T[];
export function readAllById<T extends {id:string}>(readPage:(cursor:string|null,size:number)=>Promise<T[]>,pageSize?:number):Promise<T[]>;

export function catalogPage<T>(rows:readonly T[],requested:number,size?:number):{page:number;pages:number;start:number;end:number;total:number;items:T[]};
