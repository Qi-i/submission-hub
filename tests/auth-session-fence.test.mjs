import test from 'node:test'
import assert from 'node:assert/strict'
import {createAuthSessionFence} from '../src/lib/auth-session-fence.mjs'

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
