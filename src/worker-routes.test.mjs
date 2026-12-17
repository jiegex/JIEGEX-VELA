import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const liveUrl = "https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u";
const sportsUrl = "https://raw.githubusercontent.com/jiegex/jieiptv/main/VELA-SPORTS.m3u";

test("velatv aliases proxy the matching public M3U with CORS", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });

  for (const [path, expectedUrl] of [
    ["/live.m3u", liveUrl],
    ["/JIEGEX-IPTV.m3u", liveUrl],
    ["/sports.m3u", sportsUrl],
    ["/VELA-SPORTS.m3u", sportsUrl],
  ]) {
    globalThis.fetch = async (url) => {
      assert.equal(url, expectedUrl);
      return new Response("#EXTM3U\n", { status: 200 });
    };
    const response = await worker.fetch(
      new Request("https://velatv.jiegex.workers.dev" + path),
      { ASSETS: { fetch: async () => new Response("asset") } },
    );
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /audio\/x-mpegurl/i);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.match(await response.text(), /^#EXTM3U/);
  }
});

test("vela VOD aliases serve the built static asset with JSON and CORS", async () => {
  const assets = {
    fetch: async (request) => {
      assert.equal(new URL(request.url).pathname, "/sources/vod.json");
      return new Response('{"schemaVersion":1}', { status: 200 });
    },
  };
  for (const path of ["/vod.json", "/sources/vod.json"]) {
    const response = await worker.fetch(
      new Request("https://vela.jiegex.workers.dev" + path),
      { ASSETS: assets },
    );
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type"), /application\/json/i);
    assert.equal(response.headers.get("access-control-allow-origin"), "*");
    assert.deepEqual(await response.json(), { schemaVersion: 1 });
  }
});

test("preflight requests receive permissive CORS headers", async () => {
  const response = await worker.fetch(
    new Request("https://velatv.jiegex.workers.dev/live.m3u", { method: "OPTIONS" }),
    { ASSETS: { fetch: async () => new Response() } },
  );
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
});

test("routes remain scoped to their configured workers.dev hostnames", async () => {
  let proxied = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { proxied = true; return new Response("#EXTM3U"); };
  try {
    const response = await worker.fetch(
      new Request("https://vela.jiegex.workers.dev/live.m3u"),
      { ASSETS: { fetch: async () => new Response("fallback", { status: 200 }) } },
    );
    assert.equal(response.status, 200);
    assert.equal(proxied, false);
    assert.equal(await response.text(), "fallback");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
