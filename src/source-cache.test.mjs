import test from 'node:test';
import assert from 'node:assert/strict';
import { clearSourceCache, fetchTextCached, writeSourceCache } from './source-cache.js';

const validM3u = text => text.trimStart().startsWith('#EXTM3U')
  && /^#EXTINF:/m.test(text)
  && /(?:https?|rtmp|rtsp|udp):\/\//i.test(text);

test('valid source is cached and reused after a network failure', async () => {
  const url = 'https://cache.test/valid.m3u';
  await clearSourceCache(url);
  const original = '#EXTM3U\n#EXTINF:-1,Channel\nhttps://stream.test/live.m3u8\n';
  const fresh = await fetchTextCached(url, {
    fetchImpl: async () => new Response(original, { status: 200 }),
    validate: validM3u,
  });
  assert.equal(fresh.text, original);
  assert.equal(fresh.fromCache, false);

  const fallback = await fetchTextCached(url, {
    fetchImpl: async () => { throw new Error('network down'); },
    validate: validM3u,
  });
  assert.equal(fallback.text, original);
  assert.equal(fallback.fromCache, true);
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
