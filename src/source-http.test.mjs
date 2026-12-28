import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PLAYLIST_REVISION,
  SourceHttp,
  playlistCandidates,
  sha256Hex,
} from "../worker/source-http.js";

const revision = "351a8a169970daf4072ac2adf699737a01d49669";
const rawMain = "https://raw.githubusercontent.com/jiegex/jieiptv/351a8a169970daf4072ac2adf699737a01d49669/JIEGEX-IPTV.m3u";
const validPlaylist = "#EXTM3U\n#EXTINF:-1,Channel\nhttps://stream.example/live.m3u8\n";

test("Raw and jsDelivr candidates are pinned to the exact same immutable commit", () => {
  assert.equal(DEFAULT_PLAYLIST_REVISION, revision);
  const candidates = playlistCandidates(rawMain, revision);
  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].url, `https://raw.githubusercontent.com/jiegex/jieiptv/${revision}/JIEGEX-IPTV.m3u`);
  assert.equal(candidates[1].url, `https://cdn.jsdelivr.net/gh/jiegex/jieiptv@${revision}/JIEGEX-IPTV.m3u`);
  assert.deepEqual(candidates.map(item => item.source), ["github-raw", "jsdelivr"]);
  assert.throws(() => playlistCandidates("https://evil.example/playlist.m3u", revision), /outside the audited/);
});

test("SourceHttp falls from GitHub Raw to jsDelivr without changing the pinned revision", async () => {
  const requested = [];
  const client = new SourceHttp({
    cache: null,
    fetchImpl: async (input, init) => {
      assert.equal(typeof input, "string");
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "follow");
      assert.equal(new Headers(init.headers).has("user-agent"), false);
      requested.push(input);
      if (input.includes("raw.githubusercontent.com")) return new Response("upstream unavailable", { status: 503 });
      if (input.includes("cdn.jsdelivr.net")) return new Response(validPlaylist, { status: 200 });
      throw new Error("unexpected request");
    },
  });
  const result = await client.fetchPlaylist(rawMain);
  assert.equal(result.body, validPlaylist);
  assert.equal(result.source, "jsdelivr");
  assert.equal(result.revision, revision);
  assert.equal(requested.length, 2);
  assert.ok(requested[0].includes("/" + revision + "/"));
  assert.ok(requested[1].includes("@" + revision + "/"));
});

test("SourceHttp always uses the approved immutable revision without a mutable branch lookup", async () => {
  const requested = [];
  const client = new SourceHttp({ cache: null, fetchImpl: async (input, init) => { assert.equal(typeof input, "string");
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "follow"); assert.equal(new Headers(init.headers).has("user-agent"), false); requested.push(input); return new Response(validPlaylist, { status: 200 }); } });
  const result = await client.fetchPlaylist(rawMain);
  assert.equal(result.revision, revision);
  assert.equal(requested.length, 1);
  assert.ok(requested[0].includes("/" + revision + "/"));
});
test("SourceHttp rejects invalid playlist bodies and never returns an error page", async () => {
  const client = new SourceHttp({
    cache: null,
    fetchImpl: async (input, init) => {
      assert.equal(typeof input, "string");
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "follow");
      assert.equal(new Headers(init.headers).has("user-agent"), false);
      return new Response("<html>stale mirror</html>", { status: 200 });
    },
  });
  await assert.rejects(client.fetchPlaylist(rawMain), /mirrors unavailable/);
});

test("playlist content fingerprint is deterministic", async () => {
  assert.equal(
    await sha256Hex("vela"),
    "49b8ebd7fa9eb7eca44fcc7301b34c4ced40d2fe6647f273f2bb0e1fb4ad23c3",
  );
});


test("SourceHttp preserves globalThis as the receiver when invoking the Worker fetch function", async () => {
  let receivedThis;
  const client = new SourceHttp({
    cache: null,
    fetchImpl: function (input, init) {
      receivedThis = this;
      assert.equal(typeof input, "string");
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "follow");
      return new Response(validPlaylist, { status: 200 });
    },
  });
  await client.fetchPlaylist(rawMain);
  assert.equal(receivedThis, globalThis);
});
