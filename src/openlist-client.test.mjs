import test from "node:test";
import assert from "node:assert/strict";
import { cacheRootForMount, detectCloudProvider, isInsideCache, OpenListClient } from "./openlist-client.js";

test("recognizes five supported cloud providers", () => {
  assert.equal(detectCloudProvider("https://pan.baidu.com/s/abc"), "baidu");
  assert.equal(detectCloudProvider("https://pan.quark.cn/s/abc"), "quark");
  assert.equal(detectCloudProvider("https://115.com/s/abc"), "115");
  assert.equal(detectCloudProvider("https://www.alipan.com/s/abc"), "aliyun");
  assert.equal(detectCloudProvider("https://caiyun.139.com/m/i?x=1"), "mobile");
});
test("cache roots require a specific mount and cannot target root", () => {
  assert.equal(cacheRootForMount("/Quark"), "/Quark/VELA_Cache");
  assert.throws(() => cacheRootForMount("/"), /root-wide/);
  assert.throws(() => cacheRootForMount("/Quark/../Private"), /normalized/);
});
test("deletion whitelist excludes traversal and sibling private folders", () => {
  const root = "/Quark/VELA_Cache";
  assert.equal(isInsideCache(root, "/Quark/VELA_Cache/movie.mkv"), true);
  assert.equal(isInsideCache(root, "/Quark/Private/movie.mkv"), false);
  assert.equal(isInsideCache(root, "/Quark/VELA_Cache/../Private/a.mkv"), false);
  assert.equal(isInsideCache(root, "/Quark/VELA_Cache/%2e%2e/Private/a.mkv"), false);
  assert.equal(isInsideCache(root, "/Quark/VELA_Cache\\\\Private\\\\a.mkv"), false);
  assert.equal(isInsideCache(root, "/Quark/VELA_Cache"), false);
});
test("OpenList credentials are restricted to customer LAN endpoints", () => {
  assert.throws(() => new OpenListClient({ baseUrl: "https://openlist.example", token: "token" }), /局域网地址/);
  assert.throws(() => new OpenListClient({ baseUrl: "https://8.8.8.8", token: "token" }), /局域网地址/);
  assert.throws(() => new OpenListClient({ baseUrl: "https://fc-example.com", token: "token" }), /局域网地址/);
  assert.doesNotThrow(() => new OpenListClient({ baseUrl: "https://192.168.50.220:5244", token: "token" }));
  assert.doesNotThrow(() => new OpenListClient({ baseUrl: "http://nas.local:5244", token: "token" }));
});
test("share links require provider authorization, never fake SimpleHttp success", async () => {
  const client = new OpenListClient({ baseUrl: "https://192.168.50.220:5244", token: "token", fetchImpl: async () => { throw new Error("unexpected API call"); } });
  const result = await client.enqueueDirectTransfer("/Quark", "https://pan.quark.cn/s/abc");
  assert.equal(result.status, "manual-required");
  assert.equal(result.provider, "quark");
});
test("cleanup refuses to run without verified quota metrics", async () => {
  const client = new OpenListClient({ baseUrl: "https://192.168.50.220:5244", token: "token" });
  assert.equal((await client.cleanupCache("/Quark", null)).status, "cleanup-blocked");
  await assert.rejects(client.removeCacheFile("/Quark", "/Quark/VELA_Cache/user-file.mkv"), /Direct cache deletion is disabled/);
});

test("recognizes Google Drive and OneDrive share links as provider-authenticated links", () => {
  assert.equal(detectCloudProvider("https://drive.google.com/file/d/abc/view"), "google-drive");
  assert.equal(detectCloudProvider("https://1drv.ms/v/s!abc"), "onedrive");
  assert.equal(detectCloudProvider("https://example.com/video.mp4"), null);
});
