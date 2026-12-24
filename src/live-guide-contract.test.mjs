import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const web = await readFile(new URL("./main.js", import.meta.url), "utf8");
const vod = await readFile(new URL("./vod-catalog.js", import.meta.url), "utf8");
const style = await readFile(new URL("./style.css", import.meta.url), "utf8");
const android = await readFile(new URL("../android/app/src/main/java/com/jiegex/vela/tv/MainActivity.kt", import.meta.url), "utf8");
const velaBrand = await readFile(new URL("../public/brand/vela-app-icon.svg", import.meta.url), "utf8");
const velaWordmark = await readFile(new URL("../public/brand/vela-wordmark.svg", import.meta.url), "utf8");

const groups = ["央视频道", "卫视频道", "国际频道", "体育频道", "赛事"];

test("live guide preserves all five production channel groups on web and Android TV", () => {
  for (const group of groups) {
    assert.ok(web.includes(group), `web live guide lost production group: ${group}`);
  }
  for (const group of ["央视频道", "卫视频道", "国际频道", "体育频道", "赛事直播"]) {
    assert.ok(android.includes(group), `Android TV live guide lost approved production group: ${group}`);
  }
  assert.ok(!android.includes("港澳频道"), "Android TV live guide must use the approved 国际频道 label");
  assert.match(web, /channels\.filter\(c=>c\.group===selectedGroup/);
  assert.match(android, /loadedLiveChannels\.filter \{ it\.channel\.group == groups\.getOrNull\(position\) \}/);
  assert.match(web, /\['国际频道','国际频道'\]/);
  assert.match(web, /return '国际频道'/);
  assert.match(web, /originalGroup/);
  assert.match(web, /normalizeGroup\(originalGroup,name\)/);
});

test("live guide remains a presentation overlay with the agreed hide and Back behavior", () => {
  assert.doesNotMatch(web, /setTimeout\(closeLiveGuide,3500\)/);
  assert.match(web, /#choose-other-channel.*openLiveGuide/);
  assert.match(web, /closeLiveGuide\(\);play\(routes\[0\]/);
  assert.match(web, /requestVideoFrameCallback/);
  assert.match(web, /first-frame-pending/);
  assert.equal((web.match(/id="fit-mode-[^"]+"/g)||[]).length, 2);
  assert.match(web, /setTimeout\(hideLiveDock,2500\)/);
  assert.match(web, /let chromeIdleTimer=null/);
  assert.match(web, /live-dock-hidden/);
  assert.match(web, /closeLiveGuide\(\);return/);
  assert.match(android, /handler\.postDelayed\(task, 3_500L\)/);
  assert.match(android, /if \(liveDrawerDialog\?\.isShowing == true\) \{\s*liveDrawerDialog\?\.dismiss\(\)/);
});

test("the approved VELA sail brand is retained while live playback stays watermark-free", () => {
  assert.doesNotMatch(web, /JGX-night\.png/);
  assert.match(web, /src="\.\/brand\/vela-wordmark\.svg"/);
  assert.match(web, /alt="VELA"/);
  assert.match(style, /#live-view \.channel-grid\{[^}]*grid-template-columns:minmax\(0,1fr\)!important/);
  assert.match(style, /#live-view \.channel-play b\{[^}]*white-space:nowrap/);
  assert.match(style, /object-fit:contain/);
  assert.match(velaWordmark, /<svg[^>]*viewBox="0 0 460 112"/);
  assert.match(velaWordmark, /<title[^>]*>VELA<\/title>/);
  assert.match(velaWordmark, /fill="url\(#gold\)"/);
  assert.match(velaBrand, /<svg[^>]*viewBox="0 0 1000 1000"/);
  assert.match(velaBrand, /#0B192C/);
  assert.doesNotMatch(web, /class="live-watermark"/);
  assert.doesNotMatch(web, /DAILY DISCOVERY/);
  assert.doesNotMatch(vod, /DAILY DISCOVERY/);
  assert.doesNotMatch(web, /THE WORLD OF ENTERTAINMENT|JIE ENTERTAINMENT/);
  assert.doesNotMatch(android, /jiegex-watermark|R\.drawable\.jiegex_watermark/);
  assert.match(android, /R\.drawable\.jiegex_logo/);
  assert.doesNotMatch(web, /<span class="brand-mark">V<\/span>/);
});

test("four primary destinations and the Family Cloud Harbor label stay consistent", () => {
  assert.match(web, /const pages = \\[\\['电视直播','◫'\\],\\['体育赛事','◎'\\],\\['影视点播','▱'\\],\\['家庭云港','▣'\\]\\]/);
  assert.ok(web.includes('data-home-page="家庭云港"><span>▥</span><b>家庭云港</b>'));
  assert.match(web, /data-extension-page="YouTube"/);
  assert.match(web, /data-extension-page="KTV"/);
  assert.match(web, /data-catalog-subcategory="短剧"/);
  assert.match(web, /data-catalog-subcategory="戏曲"/);
});

test("live entry resumes the last local channel and falls back to CCTV-1", () => {
  assert.match(web, /liveAutoStartPending=true;loadLive\\(false,false\\);openLiveGuide\\(\\)/);
  assert.match(web, /const lastLive=history\\.find\\(row=>row\\.kind==='live'&&row\\.title\\)/);
  assert.match(web, /const remembered=lastLive\\?channels\\.find\\(channel=>channel\\.name===lastLive\\.title\\):null/);
  assert.match(web, /const cctvOne=channels\\.find\\(channel=>\\/\\^CCTV-1\\$\\/i\\.test\\(channel\\.name\\)\\)/);
  assert.match(web, /maybeStartDefaultLive\\(\\);return/);
});

test("live guide compact rows and refresh affordance remain crisp on the sea-mist surface", () => {
  assert.match(style, /#live-view \\.channel-card\\{[^}]*width:max-content!important/);
  assert.match(style, /#live-view #refresh-live\\{[^}]*color:#285d6d!important/);
  assert.match(style, /#live-view \\.live-guide\\{\\s*top:70px!important/);
  assert.match(style, /#live-view \\.live-guide-edge \\.sail-edge\\{[^}]*stroke-width:1px!important/);
});

test("VOD catalogue disables JAR-backed guards and rechecks legacy source candidates", async () => {
  const builder = await readFile(new URL("../scripts/build_vod_sources.py", import.meta.url), "utf8");
  const manifest = JSON.parse(await readFile(new URL("../sources/vod.json", import.meta.url), "utf8"));
  assert.match(builder, /requires_spider_jar/);
  assert.match(builder, /disabled_by_default/);
  assert.doesNotMatch(builder, /OFFLINE_PROVIDERS/);
  assert.ok(builder.includes("for name, url in PROVIDERS:"));
  assert.ok(builder.includes("status, content_type, payload, elapsed = fetch(url)"));
  assert.match(builder, /collect_excluded_sources/);
  assert.doesNotMatch(JSON.stringify(manifest), /parses|key=/i);
  for (const provider of manifest.providers.filter(p => ["饭太硬", "饭太硬备用", "肥猫", "摸鱼儿", "王二小"].includes(p.name))) {
    assert.equal(provider.status, "offline");
    assert.equal(provider.disabled_by_default, true);
    assert.deepEqual(provider.sites, []);
  }
  const guarded = manifest.providers.find(p => p.name === "王二小新接口");
  assert.equal(guarded.requires_spider_jar, true);
  assert.equal(guarded.disabled_by_default, true);
  assert.equal(guarded.excludedPluginOrCookieSources, 98);
});
