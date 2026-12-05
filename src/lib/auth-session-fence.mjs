export function createAuthSessionFence(){
  let owner=null,epoch=0,revision=0,blocked=false;
  return {
    begin(nextOwner){
      if(blocked&&nextOwner!==null)return null;
      const changed=owner!==nextOwner;
      if(changed){owner=nextOwner;epoch++}
      return {owner,epoch,revision:++revision,changed};
    },
    block(){blocked=true;owner=null;epoch++;revision++},
    allow(){blocked=false},
    capture(expectedOwner){return !blocked&&owner===expectedOwner?{owner,epoch}:null},
    owns(ticket){return !!ticket&&!blocked&&ticket.owner===owner&&ticket.epoch===epoch},
    current(ticket){return !!ticket&&ticket.owner===owner&&ticket.epoch===epoch&&ticket.revision===revision&&(!blocked||owner===null)}
  };
}

/** Send a user mutation using the captured owner's JWT, never the SDK's
 * mutable current session. A switch after dispatch cannot retarget the write. */
export async function updateOwnerBoundAuthUser({owner,readSession,owns,authUrl,anonKey,attributes,fetcher=fetch}){
  if(!owns())return null;
  const session=await readSession();
  if(!owns()||session?.user?.id!==owner||!session.access_token)return null;
  const response=await fetcher(authUrl.replace(/\/+$/,'')+'/auth/v1/user',{
    method:'PUT',
    headers:{apikey:anonKey,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
    body:JSON.stringify(attributes),
  });
  if(!response.ok)throw Error('Account update failed ('+response.status+')');
  const updated=await response.json();
  return owns()&&updated?.id===owner?updated:null;
}

/** Preserve mutation order per owner without blocking another account. */
export function createAuthOwnerWriteQueue(){
  const tails=new Map();
  return {
    run(owner,operation){
      const task=(tails.get(owner)??Promise.resolve()).then(operation);
      const tail=task.then(()=>{},()=>{});
      tails.set(owner,tail);
      tail.then(()=>{if(tails.get(owner)===tail)tails.delete(owner)});
      return task;
    }
  };
}
