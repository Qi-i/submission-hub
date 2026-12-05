export type AuthOwnerTicket={owner:string|null;epoch:number}
export type AuthEventTicket=AuthOwnerTicket&{revision:number;changed:boolean}
export function createAuthSessionFence():{
  begin(owner:string|null):AuthEventTicket|null
  block():void
  allow():void
  capture(owner:string):AuthOwnerTicket|null
  owns(ticket:AuthOwnerTicket|null):boolean
  current(ticket:AuthEventTicket|null):boolean
}

export function updateOwnerBoundAuthUser(options:{
  owner:string
  readSession:()=>Promise<{user:{id:string};access_token:string}|null>
  owns:()=>boolean
  authUrl:string
  anonKey:string
  attributes:{data?:Record<string,string>;password?:string}
  fetcher?:typeof fetch
}):Promise<{id:string;user_metadata?:Record<string,any>}|null>

export function createAuthOwnerWriteQueue():{
  run<T>(owner:string,operation:()=>Promise<T>):Promise<T>
}
