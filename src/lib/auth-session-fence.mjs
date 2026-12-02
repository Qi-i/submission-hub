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
