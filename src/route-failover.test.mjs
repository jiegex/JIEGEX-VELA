import test from 'node:test'
import assert from 'node:assert/strict'
import { createRouteFailureGuard, createRouteRetryPlan } from './route-failover.js'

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


test('CCTV-1 -10054 disconnect advances to the next candidate and increments retryCount once',()=>{
 const candidates=['primary-cctv1','backup-cctv1','third-cctv1']
 const plan=createRouteRetryPlan(candidates,[],candidates[0],0)
 assert.equal(plan.nextRoute,candidates[1])
 assert.deepEqual(plan.attemptedRoutes,[candidates[0]])
 assert.equal(plan.retryCount,1)
 const next=createRouteRetryPlan(candidates,plan.attemptedRoutes,plan.nextRoute,plan.retryCount)
 assert.equal(next.nextRoute,candidates[2])
 assert.equal(next.retryCount,2)
})
