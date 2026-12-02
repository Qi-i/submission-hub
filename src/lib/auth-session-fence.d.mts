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
