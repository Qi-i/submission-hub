import test from 'node:test'
import assert from 'node:assert/strict'
import {createAuthSessionFence,createAuthOwnerWriteQueue,updateOwnerBoundAuthUser} from '../src/lib/auth-session-fence.mjs'

test('same-owner refresh invalidates old hydration without invalidating owner writes',()=>{
  const fence=createAuthSessionFence(),first=fence.begin('a'),write=fence.capture('a'),second=fence.begin('a')
  assert.equal(fence.current(first),false)
  assert.equal(fence.current(second),true)
  assert.equal(second.changed,false)
  assert.equal(fence.owns(write),true)
})
test('account switch rejects delayed profile and preference results',()=>{
  const fence=createAuthSessionFence(),first=fence.begin('a'),write=fence.capture('a'),next=fence.begin('b')
  assert.equal(fence.current(first),false)
  assert.equal(fence.owns(write),false)
  assert.equal(fence.current(next),true)
})
test('logout, demo and same-account reentry invalidate outstanding operations',()=>{
  const fence=createAuthSessionFence(),first=fence.begin('a'),write=fence.capture('a')
  fence.block()
  assert.equal(fence.begin('a'),null)
  assert.equal(fence.owns(write),false)
  assert.equal(fence.current(first),false)
  const logout=fence.begin(null)
  assert.equal(fence.current(logout),true)
  fence.allow()
  const next=fence.begin('a')
  assert.equal(fence.current(logout),false)
  assert.equal(fence.current(first),false)
  assert.equal(fence.current(next),true)
})

test('owner-bound update refuses a switched session before the HTTP mutation',async()=>{
  const fence=createAuthSessionFence()
  fence.begin('a')
  const ticket=fence.capture('a')
  let requests=0
  const result=await updateOwnerBoundAuthUser({
    owner:'a',owns:()=>fence.owns(ticket),authUrl:'https://auth.example.test',anonKey:'synthetic-key',
    attributes:{data:{mode:'dark'}},
    readSession:async()=>{fence.begin('b');return {user:{id:'b'},access_token:'synthetic-b'}},
    fetcher:async()=>{requests++;throw Error('must not send')},
  })
  assert.equal(result,null)
  assert.equal(requests,0)
})

test('owner-bound update never retargets a dispatched request after account switch',async()=>{
  const fence=createAuthSessionFence()
  fence.begin('a')
  const ticket=fence.capture('a')
  const result=await updateOwnerBoundAuthUser({
    owner:'a',owns:()=>fence.owns(ticket),authUrl:'https://auth.example.test/',anonKey:'synthetic-key',
    attributes:{data:{mode:'dark'}},
    readSession:async()=>({user:{id:'a'},access_token:'synthetic-a'}),
    fetcher:async(url,init)=>{
      assert.equal(url,'https://auth.example.test/auth/v1/user')
      assert.equal(init.method,'PUT')
      assert.equal(init.headers.Authorization,'Bearer synthetic-a')
      assert.equal(init.headers.apikey,'synthetic-key')
      assert.deepEqual(JSON.parse(init.body),{data:{mode:'dark'}})
      fence.begin('b')
      return {ok:true,json:async()=>({id:'a',user_metadata:{mode:'dark'}})}
    },
  })
  assert.equal(result,null)
})

test('owner-bound update rejects mismatched response and accepts matching user',async()=>{
  const fence=createAuthSessionFence()
  fence.begin('a')
  const ticket=fence.capture('a')
  const options={
    owner:'a',owns:()=>fence.owns(ticket),authUrl:'https://auth.example.test',anonKey:'synthetic-key',
    attributes:{data:{mode:'dark'}},
    readSession:async()=>({user:{id:'a'},access_token:'synthetic-a'}),
  }
  assert.equal(await updateOwnerBoundAuthUser({...options,fetcher:async()=>({ok:true,json:async()=>({id:'b'})})}),null)
  assert.deepEqual(await updateOwnerBoundAuthUser({...options,fetcher:async()=>({ok:true,json:async()=>({id:'a',user_metadata:{mode:'dark'}})})}),{id:'a',user_metadata:{mode:'dark'}})
  await assert.rejects(updateOwnerBoundAuthUser({...options,fetcher:async()=>({ok:false,status:401})}),/401/)
})

test('account write queue orders same-owner patches without blocking another account',async()=>{
  const queue=createAuthOwnerWriteQueue()
  let release
  const gate=new Promise(resolve=>{release=resolve})
  const events=[]
  const first=queue.run('a',async()=>{events.push('a1-start');await gate;events.push('a1-end');return 1})
  const second=queue.run('a',async()=>{events.push('a2');return 2})
  const other=queue.run('b',async()=>{events.push('b');return 3})
  assert.equal(await other,3)
  assert.deepEqual(events,['a1-start','b'])
  release()
  assert.deepEqual(await Promise.all([first,second]),[1,2])
  assert.deepEqual(events,['a1-start','b','a1-end','a2'])
  await assert.rejects(queue.run('a',async()=>{throw Error('write failed')}),/write failed/)
  assert.equal(await queue.run('a',async()=>4),4)
})
