import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
import { LIVE_PLAYLIST_BASELINE } from "../worker/live-playlist-baseline.js";
import { SPORTS_PLAYLIST_BASELINE } from "../worker/sports-playlist-baseline.js";
import { sha256Hex } from "../worker/source-http.js";

test("cold edge serves the pinned embedded playlist and exposes sanitized mirror diagnostics", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (input, init) => {
    assert.equal(typeof input, "string");
    assert.equal(new Headers(init.headers).has("user-agent"), false);
    assert.equal(init.method, "GET");
    assert.equal(init.redirect, "follow");
    const value = input;
    requested.push(value);
    if (value.includes("raw.githubusercontent.com")) return new Response("forbidden", { status: 403 });
    if (value.includes("cdn.jsdelivr.net")) return new Response("rate limited", { status: 429 });
    throw new Error("unexpected upstream");
  };
  try {
    const response = await worker.fetch(
      new Request("https://vela.jiegex.workers.dev/live.m3u"),
      { CF_VERSION_METADATA: { id: "test-version" }, VELA_DISTRIBUTION_REVISION: "test" },
    );
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /audio\/x-mpegurl/);
    assert.equal(response.headers.get("x-vela-source"), "embedded-baseline");
    assert.equal(response.headers.get("x-vela-upstream-revision"), "351a8a169970daf4072ac2adf699737a01d49669");
    assert.equal(response.headers.get("x-upstream-raw-status"), "403");
    assert.equal(response.headers.get("x-upstream-raw-error"), "http-status");
    assert.equal(response.headers.get("x-upstream-jsdelivr-status"), "429");
    assert.equal(response.headers.get("x-upstream-jsdelivr-error"), "http-status");
    assert.ok(Number(response.headers.get("x-upstream-raw-ms")) >= 0);
    assert.ok(Number(response.headers.get("x-upstream-jsdelivr-ms")) >= 0);
    const body = await response.text();
    assert.equal(body, LIVE_PLAYLIST_BASELINE);
    assert.ok(body.startsWith("#EXTM3U"));
    assert.equal(requested.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("warm edge serves stale cached playlist after both pinned mirrors fail", async () => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const cachedBody = "#EXTM3U\\n#EXTINF:-1,Cached\\nhttps://stream.example/cached.m3u8\\n";
  globalThis.fetch = async () => { throw new TypeError("upstream network failure"); };
  globalThis.caches = {
    default: {
      match: async () => new Response(cachedBody, {
        status: 200,
        headers: {
          "Content-Type": "audio/x-mpegurl; charset=utf-8",
          "X-VELA-Source": "github-raw",
          "X-VELA-Upstream-Revision": "351a8a169970daf4072ac2adf699737a01d49669",
        },
      }),
      put: async () => {},
    },
  };
  try {
    const response = await worker.fetch(
      new Request("https://velatv.jiegex.workers.dev/live.m3u"),
      { CF_VERSION_METADATA: { id: "stale-test-version" }, VELA_DISTRIBUTION_REVISION: "p2-test" },
    );
    assert.equal(response.status, 200);
    assert.equal(await response.text(), cachedBody);
    assert.equal(response.headers.get("x-vela-source"), "edge-stale-fallback");
    assert.equal(response.headers.get("x-vela-stale"), "1");
    assert.equal(response.headers.get("x-vela-worker-version"), "stale-test-version");
    assert.equal(response.headers.get("x-vela-distribution-revision"), "p2-test");
    assert.equal(response.headers.get("x-upstream-raw-error"), "TypeError");
    assert.equal(response.headers.get("x-upstream-jsdelivr-error"), "TypeError");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});


test("cold sports aliases use the independently pinned sports baseline, never the live baseline", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  if (originalCaches !== undefined) delete globalThis.caches;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  });

  const expectedHash = "e622efd21bd53982d203c0013d8b9d23dbfb5a2e32018e25cdc227aa2182b916";
  assert.equal(await sha256Hex(SPORTS_PLAYLIST_BASELINE), expectedHash);
  assert.notEqual(await sha256Hex(SPORTS_PLAYLIST_BASELINE), await sha256Hex(LIVE_PLAYLIST_BASELINE));

  for (const path of ["/sports.m3u", "/VELA-SPORTS.m3u"]) {
    const response = await worker.fetch(
      new Request("https://velatv.jiegex.workers.dev" + path),
      { CF_VERSION_METADATA: { id: "sports-fallback-test" }, VELA_DISTRIBUTION_REVISION: "p3-test" },
    );
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get("x-vela-source"), "embedded-baseline", path);
    assert.equal(response.headers.get("x-vela-stale"), "1", path);
    assert.equal(response.headers.get("x-vela-content-sha256"), expectedHash, path);
    const body = await response.text();
    assert.equal(body, SPORTS_PLAYLIST_BASELINE, path);
    assert.notEqual(body, LIVE_PLAYLIST_BASELINE, path);
  }
});


test("sports route rejects a legacy live-playlist cache entry and serves the sports baseline", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  let replacementWritten = false;
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  globalThis.caches = {
    default: {
      match: async () => new Response(LIVE_PLAYLIST_BASELINE, {
        status: 200,
        headers: { "Content-Type": "audio/x-mpegurl; charset=utf-8", "X-VELA-Source": "legacy-cache" },
      }),
      put: async (_request, response) => {
        replacementWritten = (await response.clone().text()) === SPORTS_PLAYLIST_BASELINE;
      },
    },
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  });

  const response = await worker.fetch(
    new Request("https://velatv.jiegex.workers.dev/sports.m3u"),
    { CF_VERSION_METADATA: { id: "sports-cache-repair-test" }, VELA_DISTRIBUTION_REVISION: "p3-test" },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-vela-source"), "embedded-baseline");
  assert.equal(response.headers.get("x-vela-content-sha256"), "e622efd21bd53982d203c0013d8b9d23dbfb5a2e32018e25cdc227aa2182b916");
  assert.equal(await response.text(), SPORTS_PLAYLIST_BASELINE);
  assert.equal(replacementWritten, true, "Bad live cache entry should be replaced with the sports baseline");
});
