import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL(path, import.meta.url), "utf8");
test("opera and K-song cloud entry points carry source return context and restore after playback", async () => {
  const main = await read("./main.js");
  assert.match(main, /function openOperaCloudFromSettings\(\)/);
  assert.match(main, /openOperaCloudFromSettings\)/);
  assert.match(main, /void page\('设置'\)\.then/);
  assert.ok(main.includes('#settings-my-resources + .extension-grid [data-home-page="云盘"]'));
  assert.match(main, /vela:ktv-open-cloud/);
  assert.match(main, /returnTo:cloudReturnTo/);
  assert.match(main, /cloudReturnTo==='ktv'\?'KTV':'戏曲'/);
});
test("cloud resource access is user initiated and does not expose private NAS endpoints", async () => {
  const [main, html] = await Promise.all([read("./main.js"), read("../index.html")]);
  assert.match(main, /连接与浏览均由用户主动操作/);
  assert.match(main, /cloud-api-connect.*addEventListener\('click'/);
  assert.match(main, /cloud-connect-button.*addEventListener\('click'/);
  assert.doesNotMatch(html, /192\.168\.50\.220|hub\.jiege\.net|dav\.jiege\.net|opx\.jiege\.net/);
});
test("cloud playback never embeds OpenList token or WebDAV password in a playback URL", async () => {
  const [client, main] = await Promise.all([read("./openlist-client.js"), read("./main.js")]);
  assert.match(client, /Authorization: this\.token/);
  assert.doesNotMatch(client, /[?&](token|password|authorization)=/i);
  assert.match(main, /webDavConnect\(\{url,username:user,password\}\)/);
  assert.match(main, /detail:\{url,title:detail\.name\|\|path,mode:'vod',returnTo:cloudReturnTo\}/);
});
