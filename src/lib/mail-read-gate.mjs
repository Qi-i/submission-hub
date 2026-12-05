export function createReadGate(){let current;return{begin(key){current?.controller.abort();const token={key,controller:new AbortController()};current=token;return token},owns(token,key){return current===token&&token.key===key&&!token.controller.signal.aborted},cancel(){current?.controller.abort();current=undefined}}}
export function deriveMailFilterIds(folders,typeFilter){const known=new Set(folders.map(f=>f.id));return{typeIds:[...new Set(typeFilter.filter(id=>id!=="unfiled"&&known.has(id)))].sort(),adIds:[...new Set(folders.filter(f=>/征稿|推广|广告|营销|促销/i.test(f.name)).map(f=>f.id))].sort()}}

// Fixed-window event batching: never postpone the first event, never overlap batches.
export function createCoalescedRefresh(run,onError,schedule,unschedule,delay=800){
  let timer=null,running=false,dirty=false,disposed=false;
  function arm(){
    if(disposed||running||timer!==null||!dirty)return;
    timer=schedule(async()=>{
      timer=null;
      if(disposed)return;
      dirty=false;
      running=true;
      try{await run()}catch(error){if(!disposed)onError(error)}
      finally{running=false;arm()}
    },delay);
  }
  return{
    request(){if(!disposed){dirty=true;arm()}},
    dispose(){disposed=true;dirty=false;if(timer!==null){unschedule(timer);timer=null}}
  };
}

// Short-lived memory-only reader cache, bounded by count and text size.
export function createMailBodyCache({maxEntries=24,maxChars=2_000_000,ttl=60_000,now=Date.now}={}){
  const entries=new Map();
  let chars=0;
  function remove(key){const item=entries.get(key);if(item){chars-=item.text.length;entries.delete(key)}}
  return{
    get(key){
      const item=entries.get(key);
      if(!item)return undefined;
      if(now()-item.at>=ttl){remove(key);return undefined}
      entries.delete(key);entries.set(key,item);
      return item.text;
    },
    set(key,text){
      remove(key);
      if(text.length>maxChars||maxEntries<=0)return;
      entries.set(key,{text,at:now()});chars+=text.length;
      while(entries.size>maxEntries||chars>maxChars)remove(entries.keys().next().value);
    },
    invalidate:remove,
    clear(){entries.clear();chars=0}
  };
}

// Fields affecting server-side membership, ordering or mailbox counts.
const queryFields=["account_id","subject","sender_name","sender_address","received_at","first_folder","last_folder","storage_tier","category","importance","ai_category","ai_priority","review_response","virtual_folder_id","user_labels"];
export function classifyMailUpdate(previous,next,knownBody,searching=false){
  const hasBody=typeof next?.body_text==="string"||next?.body_text===null&&Object.hasOwn(next,"body_text");
  const text=hasBody?next.body_text??"":undefined;
  const body=hasBody?(knownBody===text?"same":"changed"):"unknown";
  const sameQuery=!!previous&&queryFields.every(key=>Object.hasOwn(next,key)&&JSON.stringify(previous[key])===JSON.stringify(next[key]));
  return {body,text,refresh:!sameQuery||(searching&&body!=="same")};
}
export function mailMutationNeedsRefresh(changes){
  return Object.keys(changes).some(key=>queryFields.includes(key)||key==="body_text");
}
