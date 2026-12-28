import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSourceCache, fetchTextCached, readSourceCacheEntry, writeSourceCache } from './source-cache.js';

const validM3u = text => text.trimStart().startsWith('#EXTM3U')
  && /^#EXTINF:/m.test(text)
  && /(?:https?|rtmp|rtsp|udp):\/\//i.test(text);

test('valid source is cached and reused after a network failure', async () => {
  const url = 'https://cache.test/valid.m3u';
  await clearSourceCache(url);
  const original = '#EXTM3U\n#EXTINF:-1,Channel\nhttps://stream.test/live.m3u8\n';
  const fresh = await fetchTextCached(url, {
    fetchImpl: async () => new Response(original, { status: 200, headers: { "X-VELA-Worker-Version": "worker-v1", "X-VELA-Upstream-Revision": "abc123" } }),
    validate: validM3u,
  });
  assert.equal(fresh.text, original);
  assert.equal(fresh.fromCache, false);
  assert.equal(fresh.responseMetadata["x-vela-worker-version"], "worker-v1");

  const fallback = await fetchTextCached(url, {
    fetchImpl: async () => { throw new Error('network down'); },
    validate: validM3u,
  });
  assert.equal(fallback.text, original);
  assert.equal(fallback.fromCache, true);
  assert.equal(typeof fallback.cacheAgeMs, 'number');
  assert.equal(fallback.responseMetadata["x-vela-upstream-revision"], "abc123");
  await clearSourceCache(url);
});

test('invalid HTTP 200 response never replaces the last known-good playlist', async () => {
  const url = 'https://cache.test/guarded.m3u';
  await clearSourceCache(url);
  const original = '#EXTM3U\n#EXTINF:-1,Known Good\nhttps://stream.test/good.m3u8\n';
  await fetchTextCached(url, {
    fetchImpl: async () => new Response(original, { status: 200 }),
    validate: validM3u,
  });

  const fallback = await fetchTextCached(url, {
    fetchImpl: async () => new Response('<html>upstream error</html>', { status: 200 }),
    validate: validM3u,
    invalidMessage: 'invalid playlist',
  });
  assert.equal(fallback.text, original);
  assert.equal(fallback.fromCache, true);
  assert.match(fallback.error.message, /invalid playlist/);
  await clearSourceCache(url);
});

test('invalid response is rejected when no known-good cache exists', async () => {
  const url = 'https://cache.test/empty-cache.m3u';
  await clearSourceCache(url);
  await assert.rejects(
    fetchTextCached(url, {
      fetchImpl: async () => new Response('not a playlist', { status: 200 }),
      validate: validM3u,
    }),
    /源内容格式无效/,
  );
  await clearSourceCache(url);
});

test('invalid pre-existing cache is rejected instead of returned as stale fallback', async () => {
  const url = 'https://cache.test/corrupt-cache.m3u';
  await clearSourceCache(url);
  await writeSourceCache(url, '<html>previously cached error</html>');
  await assert.rejects(
    fetchTextCached(url, {
      fetchImpl: async () => { throw new Error('network down'); },
      validate: validM3u,
    }),
    /network down/,
  );
  await clearSourceCache(url);
});

test('cache metadata exposes its age and respects a caller freshness window', async () => {
  const url = 'https://cache.test/freshness.m3u';
  await clearSourceCache(url);
  const original = '#EXTM3U\n#EXTINF:-1,Fresh\nhttps://stream.test/fresh.m3u8\n';
  await writeSourceCache(url, original, { now: 10_000 });
  const fresh = await readSourceCacheEntry(url, { now: 13_000, maxAgeMs: 5_000 });
  assert.equal(fresh.text, original);
  assert.equal(fresh.ageMs, 3_000);
  assert.equal(fresh.stale, true);
  assert.equal(await readSourceCacheEntry(url, { now: 16_000, maxAgeMs: 5_000 }), null);
  await clearSourceCache(url);
});

test('network failure uses cache only inside the configured stale window', async () => {
  const url = 'https://cache.test/stale-window.m3u';
  await clearSourceCache(url);
  const original = '#EXTM3U\n#EXTINF:-1,Last Good\nhttps://stream.test/last-good.m3u8\n';
  await writeSourceCache(url, original, { now: 10_000 });
  const fallback = await fetchTextCached(url, {
    now: 14_000,
    maxStaleMs: 5_000,
    fetchImpl: async () => { throw new Error('network down'); },
    validate: validM3u,
  });
  assert.equal(fallback.fromCache, true);
  assert.equal(fallback.cacheAgeMs, 4_000);
  await assert.rejects(fetchTextCached(url, {
    now: 16_000,
    maxStaleMs: 5_000,
    fetchImpl: async () => { throw new Error('network down'); },
    validate: validM3u,
  }), /network down/);
  assert.equal(await readSourceCacheEntry(url), null);
  await clearSourceCache(url);
});


test('expired cache is removed after upstream failure instead of lingering for repeated fallback attempts', async () => {
  const url = 'https://cache.test/expired-cleanup.m3u';
  await clearSourceCache(url);
  const original = '#EXTM3U\\n#EXTINF:-1,Expired\\nhttps://stream.test/expired.m3u8\\n';
  await writeSourceCache(url, original, { now: 10_000 });
  await assert.rejects(fetchTextCached(url, {
    now: 20_001,
    maxStaleMs: 10_000,
    fetchImpl: async () => { throw new Error('origin unavailable'); },
    validate: validM3u,
  }), /origin unavailable/);
  assert.equal(await readSourceCacheEntry(url, { now: 20_001 }), null);
  await clearSourceCache(url);
});

test('cache freshness boundary is inclusive and future timestamps never produce negative age', async () => {
  const url = 'https://cache.test/freshness-boundary.m3u';
  await clearSourceCache(url);
  const original = '#EXTM3U\\n#EXTINF:-1,Boundary\\nhttps://stream.test/boundary.m3u8\\n';
  await writeSourceCache(url, original, { now: 20_000 });
  const boundary = await readSourceCacheEntry(url, { now: 25_000, maxAgeMs: 5_000 });
  assert.equal(boundary.ageMs, 5_000);
  assert.equal(boundary.text, original);
  const future = await readSourceCacheEntry(url, { now: 19_000 });
  assert.equal(future.ageMs, 0);
  await clearSourceCache(url);
});
