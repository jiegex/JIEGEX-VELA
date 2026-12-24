import test from 'node:test'
import assert from 'node:assert/strict'
import { createRouteFailureGuard } from './route-failover.js'

test('one playback session advances only once after repeated media errors',()=>{
  const guard=createRouteFailureGuard()
  assert.equal(guard.claim(1),true)
  assert.equal(guard.claim(1),false)
  assert.equal(guard.claim(1),false)
})

test('a new playback session can claim failover after reset',()=>{
  const guard=createRouteFailureGuard()
  assert.equal(guard.claim(1),true)
  guard.reset()
  assert.equal(guard.claim(2),true)
})

test('invalid session tokens cannot claim failover',()=>{
  const guard=createRouteFailureGuard()
  assert.equal(guard.claim(null),false)
  assert.equal(guard.claim(0),false)
  assert.equal(guard.claim('1'),false)
})
