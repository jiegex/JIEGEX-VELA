import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";
import { LIVE_PLAYLIST_BASELINE } from "../worker/live-playlist-baseline.js";

test("cold edge serves the pinned embedded playlist and exposes sanitized mirror diagnostics", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (input) => {
    assert.ok(input instanceof Request);
    assert.equal(input.headers.has("user-agent"), false);
    assert.ok(input.signal instanceof AbortSignal);
    const value = input.url;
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
