import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PLAYLIST_REVISION,
  SourceHttp,
  playlistCandidates,
  sha256Hex,
} from "../worker/source-http.js";

const revision = "0123456789abcdef0123456789abcdef01234567";
const rawMain = "https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u";
const validPlaylist = "#EXTM3U\n#EXTINF:-1,Channel\nhttps://stream.example/live.m3u8\n";

test("Raw and jsDelivr candidates are pinned to the exact same immutable commit", () => {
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
    fetchImpl: async (url) => {
      requested.push(String(url));
      if (String(url).includes("/commits/main")) return Response.json({ sha: revision });
      if (String(url).includes("raw.githubusercontent.com")) return new Response("upstream unavailable", { status: 503 });
      if (String(url).includes("cdn.jsdelivr.net")) return new Response(validPlaylist, { status: 200 });
      throw new Error("unexpected request");
    },
  });
  const result = await client.fetchPlaylist(rawMain);
  assert.equal(result.body, validPlaylist);
  assert.equal(result.source, "jsdelivr");
  assert.equal(result.revision, revision);
  assert.ok(requested[1].includes(`/${revision}/`));
  assert.ok(requested[2].includes(`@${revision}/`));
});

test("SourceHttp uses the last verified immutable revision when GitHub revision lookup is unavailable", async () => {
  const requested = [];
  const client = new SourceHttp({
    cache: null,
    fallbackRevision: DEFAULT_PLAYLIST_REVISION,
    fetchImpl: async (url) => {
      requested.push(String(url));
      if (String(url).includes("/commits/main")) throw new Error("GitHub API unavailable");
      return new Response(validPlaylist, { status: 200 });
    },
  });
  const result = await client.fetchPlaylist(rawMain);
  assert.equal(result.revision, DEFAULT_PLAYLIST_REVISION);
  assert.ok(requested[1].includes(`/${DEFAULT_PLAYLIST_REVISION}/`));
});

test("SourceHttp rejects invalid playlist bodies and never returns an error page", async () => {
  const client = new SourceHttp({
    cache: null,
    fetchImpl: async (url) => {
      if (String(url).includes("/commits/main")) return Response.json({ sha: revision });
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
