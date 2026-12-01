export type ReadToken={key:string;controller:AbortController};
export function createReadGate():{begin(key:string):ReadToken;owns(token:ReadToken,key:string):boolean;cancel():void};
export function deriveMailFilterIds(folders:readonly {id:string;name:string}[],typeFilter:readonly string[]):{typeIds:string[];adIds:string[]};
