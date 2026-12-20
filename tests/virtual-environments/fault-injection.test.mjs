import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFaultServer } from './fault-server.mjs';

let fixture, base;
before(async () => { fixture = createFaultServer(); base = await fixture.listen(); });
after(async () => { await fixture.close(); });

test('HTTP 404 is surfaced as a permanent not-found response', async () => {
  const response = await fetch(base + '/status/404');
  assert.equal(response.status, 404);
  assert.equal(await response.text(), 'not found');
});

test('HTTP 504 is surfaced for retry/failover policy', async () => {
  const response = await fetch(base + '/status/504');
  assert.equal(response.status, 504);
});

test('request timeout is abortable and bounded', async () => {
  await assert.rejects(fetch(base + '/timeout', { signal: AbortSignal.timeout(100) }), { name: 'TimeoutError' });
});

test('mid-stream connection drop rejects body consumption', async () => {
  const response = await fetch(base + '/stream-drop');
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  let bytes = 0;
  await assert.rejects(async () => {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
    }
  });
  assert.ok(bytes > 0, 'fixture must deliver partial data before dropping');
});

test('slow first-frame fixture eventually responds without changing status', async () => {
  const started = performance.now();
  const response = await fetch(base + '/slow-first-frame');
  assert.equal(response.status, 200);
  assert.ok(performance.now() - started >= 200);
  assert.equal(await response.text(), 'first-frame');
});
