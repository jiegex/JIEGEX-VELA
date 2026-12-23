import test from 'node:test';
import assert from 'node:assert/strict';
import { attachActivityListeners } from './input-events.js';

test('activity listeners work when touch APIs are absent', () => {
  const registered = [];
  const target = {
    addEventListener(type, handler, options) { registered.push({ type, handler, options }); }
  };
  const onActivity = () => {};

  assert.equal('ontouchstart' in target, false);
  assert.doesNotThrow(() => attachActivityListeners(target, onActivity));
  assert.deepEqual(registered.map(item => item.type), ['pointermove', 'pointerdown', 'keydown', 'focusin']);
  assert.ok(registered.every(item => item.handler === onActivity));
});

test('invalid activity target errors are not swallowed', () => {
  assert.throws(() => attachActivityListeners(undefined, () => {}), /must support addEventListener/);
});
