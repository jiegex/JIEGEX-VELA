import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const web = await readFile(new URL("./main.js", import.meta.url), "utf8");
const vod = await readFile(new URL("./vod-catalog.js", import.meta.url), "utf8");
const android = await readFile(new URL("../android/app/src/main/java/com/jiegex/vela/tv/MainActivity.kt", import.meta.url), "utf8");

const groups = ["央视频道", "卫视频道", "港澳频道", "体育频道", "赛事直播"];

test("live guide preserves all five production channel groups on web and Android TV", () => {
  for (const group of groups) {
    assert.ok(web.includes(group), `web live guide lost production group: ${group}`);
    assert.ok(android.includes(group), `Android TV live guide lost production group: ${group}`);
  }
  assert.match(web, /channels\.filter\(c=>\(selectedGroup==='全部体育'\|\|c\.group===selectedGroup\)/);
  assert.match(android, /loadedLiveChannels\.filter \{ it\.channel\.group == groups\.getOrNull\(position\) \}/);
});

test("live guide remains a presentation overlay with the agreed hide and Back behavior", () => {
  assert.match(web, /setTimeout\(closeLiveGuide,3500\)/);
  assert.match(web, /closeLiveGuide\(\);return/);
  assert.match(android, /handler\.postDelayed\(task, 3_500L\)/);
  assert.match(android, /if \(liveDrawerDialog\?\.isShowing == true\) \{\s*liveDrawerDialog\?\.dismiss\(\)/);
});

test("the approved JIE night logo is retained while live playback stays watermark-free", () => {
  assert.match(web, /src="(?:\.\/|\/)brand\/JGX-night\.png"/);
  assert.doesNotMatch(web, /class="live-watermark"/);
  assert.doesNotMatch(web, /DAILY DISCOVERY/);
  assert.doesNotMatch(vod, /DAILY DISCOVERY/);
  assert.doesNotMatch(web, /THE WORLD OF ENTERTAINMENT|JIE ENTERTAINMENT/);
  assert.doesNotMatch(android, /jiegex-watermark|R\.drawable\.jiegex_watermark/);
  assert.match(android, /R\.drawable\.jiegex_logo/);
  assert.doesNotMatch(web, /<span class="brand-mark">V<\/span>/);
});
