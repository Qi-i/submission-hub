const MAX_ROWS=50000
const DIGEST=/^[0-9a-f]{64}$/
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)

export function knownAcademicRecords(snapshot){
  return Object.fromEntries([...snapshot].map(([id,entry])=>[id,entry.digest]))
}

// Validate the entire response before replacing any cached record. A removal
// must refer to an existing record, and the final inventory count must match.
export function applyAcademicDelta(base,response,owner,entity){
  if(!record(response)||response.protocol!==1||response.complete!==true||response.owner!==owner||response.entity!==entity||!Number.isSafeInteger(response.count)||response.count<0||response.count>MAX_ROWS||!Array.isArray(response.upserts)||!Array.isArray(response.removed)||response.upserts.length>MAX_ROWS||response.removed.length>MAX_ROWS)throw Error('Invalid academic delta envelope')
  const next=new Map(base),seen=new Set()
  for(const id of response.removed){
    if(typeof id!=='string'||!ID.test(id)||seen.has(id)||!next.has(id))throw Error('Invalid academic delta removal')
    seen.add(id);next.delete(id)
  }
  for(const entry of response.upserts){
    if(!record(entry)||!record(entry.row)||typeof entry.digest!=='string'||!DIGEST.test(entry.digest))throw Error('Invalid academic delta row')
    const {id,user_id}=entry.row
    if(typeof id!=='string'||!ID.test(id)||user_id!==owner||seen.has(id))throw Error('Academic delta row identity mismatch')
    seen.add(id);next.set(id,{digest:entry.digest,row:structuredClone(entry.row)})
  }
  if(next.size!==response.count)throw Error('Incomplete academic delta')
  return next
}

// A session owns at most one snapshot per entity. Late results never publish
// into another session or replace a newer successful request.
export function createAcademicDeltaCache(){
  let owner=null,epoch=0,sequence=0
  const snapshots=new Map(),published=new Map()
  return {
    activate(nextOwner){owner=nextOwner;epoch++;snapshots.clear();published.clear()},
    begin(expectedOwner,entity){
      if(!owner||expectedOwner!==owner)return null
      return {owner,entity,epoch,sequence:++sequence,base:snapshots.get(entity)||new Map()}
    },
    owns(ticket){return !!ticket&&ticket.epoch===epoch&&ticket.owner===owner},
    publish(ticket,next){
      if(!this.owns(ticket)||ticket.sequence<(published.get(ticket.entity)||0))return false
      published.set(ticket.entity,ticket.sequence)
      // Large inventories remain usable without retaining an unbounded cache.
      const bytes=JSON.stringify([...next.values()]).length
      if(bytes<=4*1024*1024&&next.size<=MAX_ROWS)snapshots.set(ticket.entity,next)
      else snapshots.delete(ticket.entity)
      return true
    }
  }
}
