export type AcademicDeltaRow={id:string;user_id:string}
export type AcademicSnapshot=Map<string,{digest:string;row:AcademicDeltaRow}>
export type AcademicDeltaTicket={owner:string;entity:string;epoch:number;sequence:number;base:AcademicSnapshot}
export function knownAcademicRecords(snapshot:AcademicSnapshot):Record<string,string>
export function applyAcademicDelta(base:AcademicSnapshot,response:unknown,owner:string,entity:string):AcademicSnapshot
export function createAcademicDeltaCache():{
  activate(owner:string|null):void
  begin(owner:string,entity:string):AcademicDeltaTicket|null
  owns(ticket:AcademicDeltaTicket):boolean
  publish(ticket:AcademicDeltaTicket,next:AcademicSnapshot):boolean
}
