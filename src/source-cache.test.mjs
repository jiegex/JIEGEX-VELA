import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSourceCache, fetchTextCached } from './source-cache.js';

test('source fetch stores successful responses and falls back to the last cache offline', async () => {
  const url = 'https://example.invalid/live.m3u';
  await clearSourceCache(url);
  const fresh = await fetchTextCached(url, {
    fetchImpl: async () => new Response('#EXTM3U\n#EXTINF:-1,Test\nhttps://stream.invalid/live.m3u8', { status: 200 })
  });
  assert.equal(fresh.fromCache, false);
  assert.match(fresh.text, /^#EXTM3U/);

  const offline = await fetchTextCached(url, {
    fetchImpl: async () => { throw new Error('offline'); }
  });
  assert.equal(offline.fromCache, true);
  assert.equal(offline.text, fresh.text);
  await clearSourceCache(url);
});

test('source fetch does not fabricate data when network and cache are both unavailable', async () => {
  const url = 'https://example.invalid/no-cache.json';
  await clearSourceCache(url);
  await assert.rejects(
    fetchTextCached(url, { fetchImpl: async () => { throw new Error('offline'); } }),
    /offline/
  );
});
