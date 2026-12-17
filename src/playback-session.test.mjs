import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaybackSessionGuard } from './playback-session.js';

test('new playback session invalidates asynchronous work from the prior session', () => {
  const guard = createPlaybackSessionGuard();
  const first = guard.begin();
  const second = guard.begin();
  assert.equal(guard.isCurrent(first), false);
  assert.equal(guard.isCurrent(second), true);
});

test('closing playback invalidates pending asynchronous work', () => {
  const guard = createPlaybackSessionGuard();
  const session = guard.begin();
  guard.invalidate();
  assert.equal(guard.isCurrent(session), false);
});
