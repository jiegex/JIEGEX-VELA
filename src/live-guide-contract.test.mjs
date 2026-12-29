import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const readText = async path => (await readFile(new URL(path, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
const web = await readText("./main.js");
const vod = await readText("./vod-catalog.js");
const style = await readText("./style.css");
const cinemaStyle = await readText("./styles/obsidian-cinema.css");
const android = await readText("../android/app/src/main/java/com/jiegex/vela/tv/MainActivity.kt");
const velaBrand = await readFile(new URL("../public/brand/vela-app-icon.svg", import.meta.url), "utf8");
const velaWordmark = await readFile(new URL("../public/brand/vela-wordmark.webp", import.meta.url));

const groups = ["央视频道", "卫视频道", "国际频道", "体育频道", "赛事"];

test("live guide preserves all five production channel groups on web and Android TV", () => {
  for (const group of groups) {
    assert.ok(web.includes(group), `web live guide lost production group: ${group}`);
  }
  for (const group of ["央视频道", "卫视频道", "国际频道", "体育频道", "赛事直播"]) {
    assert.ok(android.includes(group), `Android TV live guide lost approved production group: ${group}`);
  }
  assert.ok(!android.includes("港澳频道"), "Android TV live guide must use the approved 国际频道 label");
  assert.doesNotMatch(web, /sports-view|sportsPage|sportsOnly|isSportsChannel|sportsCategory|sportsGroups/);
  assert.match(web, /const all=groups/);
  assert.match(web, /channels\.filter\(c=>c\.group===selectedGroup/);
  assert.match(web, /return \[\.\.\.new Set\(\[live,sports,\.\.\.custom\.map\(x=>x\.url\)\]\)\]/);
  assert.match(android, /loadedLiveChannels\.filter \{ it\.channel\.group == groups\.getOrNull\(position\) \}/);
  assert.match(web, /\['国际频道','国际频道'\]/);
  assert.match(web, /return '国际频道'/);
  assert.match(web, /originalGroup/);
  assert.match(web, /normalizeGroup\(originalGroup,name\)/);
});

test("live guide remains a presentation overlay with the agreed hide and Back behavior", () => {
  assert.doesNotMatch(web, /setTimeout\(closeLiveGuide,3500\)/);
  assert.match(web, /#choose-other-channel.*openLiveGuide/);
  assert.ok(web.includes('⌂ 回主页'));
  assert.ok(web.includes('收起选台'));
  assert.match(web, /closeLiveGuide\(\);play\(routes\[0\]/);
  assert.match(web, /requestVideoFrameCallback/);
  assert.match(web, /first-frame-pending/);
  assert.equal((web.match(/id="fit-mode-[^"]+"/g)||[]).length, 2);
  assert.match(web, /function armLiveDockTimer\(\)\{clearTimeout\(chromeIdleTimer\)\}/);
  assert.match(web, /if\(currentPage==='电视直播'\)document\.documentElement\.classList\.add\('live-dock-hidden'\)/, 'The primary Dock must hide immediately during full-screen live playback');
  assert.doesNotMatch(web, /player-main-dock-visible/, 'Back must never reveal the primary Dock over full-screen playback');
  assert.ok(style.includes('html.playback-active #app > .floating-dock{display:none!important'), 'The primary Dock must remain fully hidden for the whole playback session');
  assert.match(web, /play\(target\.routes\[0\],target\.name,target\.routes,'live',\{silentZap:true\}\)/, 'Blind channel zapping must not summon playback chrome');
  assert.match(web, /if\(meta\.silentZap===true\)\{document\.documentElement\.classList\.add\('player-chrome-hidden','live-playback-dock-hidden'\)/);
  assert.match(web, /if\(manualRouteSelectionPending\|\|manualRouteSelectionFailed\)/, 'Manual TV route changes must keep the route menu open until success or failure');
  assert.match(web, /manualRouteSelectionPending=mode==='live'&&currentPage==='电视直播'&&meta\.manualRouteSelection===true/);
  assert.match(web, /manualRouteSelection:meta\.manualRouteSelection===true/);
  assert.match(style, /route-selection-error \.live-status/);
  assert.doesNotMatch(web, /currentPage==='体育赛事'|sportsPage|sportsOnly|sportsGroups/);
  assert.match(web, /if\(p==='体育赛事'\)p='电视直播'/, 'Legacy sports deep-links must redirect into TV live');
  assert.ok(style.includes('height:auto!important;min-height:0!important;max-height:calc(100vh - 12px)!important;'), 'The TV guide must size to its content rather than a half-screen height');
  assert.match(style, /html\.live-page\.live-playback #app > #live-playback-dock/);
  assert.match(web, /let chromeIdleTimer=null/);
  assert.match(web, /live-dock-hidden/);
  assert.match(web, /closeLiveGuide\(\);return/);
  assert.match(android, /handler\.postDelayed\(task, 3_500L\)/);
  assert.match(android, /if \(liveDrawerDialog\?\.isShowing == true\) \{\s*liveDrawerDialog\?\.dismiss\(\)/);
});

test("the approved VELA sail brand is retained while live playback stays watermark-free", () => {
  assert.doesNotMatch(web, /JGX-night\.png/);
  assert.match(web, /src="\.\/brand\/vela-wordmark\.webp"/);
  assert.match(web, /alt="VELA"/);
  assert.doesNotMatch(web, /live-guide-edge/);
  assert.match(style, /object-fit:contain/);
  assert.equal(velaWordmark.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(velaWordmark.subarray(8, 12).toString("ascii"), "WEBP");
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

test("five primary Dock destinations and nested cloud/VOD navigation stay consistent", () => {
  const dockStart = web.indexOf('<nav class="floating-dock"');
  const dockEnd = web.indexOf('</nav>', dockStart);
  const primaryDock = dockStart >= 0 && dockEnd > dockStart ? web.slice(dockStart, dockEnd) : '';
  assert.ok(primaryDock, 'The primary Dock must exist as a dedicated navigation element');
  assert.deepEqual([...primaryDock.matchAll(/<button data-home-page="([^"]+)"/g)].map(match => match[1]), ['电视直播','影视点播','戏曲','YouTube','KTV']);
  assert.ok(web.includes('data-home-page="戏曲"'));
  assert.ok(web.includes('data-home-page="YouTube"><svg'));
  assert.ok(web.includes('data-home-page="KTV"><svg'));
  assert.doesNotMatch(primaryDock,/data-home-page="云盘"|data-home-page="短剧"/);
  assert.ok(web.includes('我的资源'));
  assert.ok(web.includes('data-home-page="云盘"'));
  assert.match(android,/dockItem\("戏曲"\)/);
  assert.match(android,/dockItem\("YouTube"\)/);
  assert.match(android,/dockItem\("KTV"\)/);
  assert.match(android,/我的资源 → 云盘/);
  assert.doesNotMatch(android,/dockItem\("家庭云港"\)|dockItem\("短剧"\)/);
  for (const category of ['精选','电影','电视剧','综艺','动漫','短剧','电影解说']) assert.ok(web.includes('data-catalog-subcategory="'+category+'"'));
  assert.doesNotMatch(web,/data-catalog-subcategory="戏曲"/);
});

test("live entry resumes the last local channel and falls back to CCTV-1", () => {
  assert.ok(web.includes("liveAutoStartPending=true;loadLive(false);openLiveGuide()"));
  assert.ok(web.includes("const lastLive=history.find(row=>row.kind==='live'&&row.title)"));
  assert.ok(web.includes("const remembered=lastLive?channels.find(channel=>channel.name===lastLive.title):null"));
  assert.ok(web.includes("const cctvOne=channels.find(channel=>/^CCTV-1$/i.test(channel.name))"));
  assert.ok(web.includes("maybeStartDefaultLive();return"));
});

test("live guide uses a rectangular single-column sea-mist surface", async () => {
  assert.ok(style.includes("width:max-content!important;"));
  assert.ok(style.includes("min-width:0!important;"));
  assert.ok(style.includes("#live-view #refresh-live{"));
  assert.ok(style.includes("color:#285d6d!important;"));
  assert.ok(style.includes("top:70px!important;"));
  assert.ok(style.includes("stroke-width:1px!important;"));
  const design=await readText('./styles/design-system.css');
  assert.ok(design.includes('border-radius:24px!important'));
  assert.ok(design.includes('grid-template-columns:minmax(0,1fr)!important'));
  assert.ok(design.includes('grid-template-columns:minmax(0,1fr)!important'));
  assert.ok(!web.includes('live-guide-edge'));

  assert.ok(style.includes('font-family:"Inter","Noto Sans SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif!important'));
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
    assert.equal(provider.status, "unavailable");
    assert.equal(provider.disabled_by_default, true);
    assert.deepEqual(provider.sites, []);
  }
  const guarded = manifest.providers.find(p => p.name === "王二小新接口");
  assert.equal(guarded.requires_spider_jar, true);
  assert.equal(guarded.disabled_by_default, true);
  assert.ok(guarded.excludedPluginOrCookieSources > 0);
});


test("TV live keeps full category names and single-column channel rows", async () => {
  assert.match(web, /\['体育频道','体育频道'\],\['赛事','赛事直播'\]/);
  assert.ok(!web.includes("groupShortLabels[g[0]]"));
  assert.doesNotMatch(web, /sportsPage|sportsGroups|sportsCategory|isSportsChannel/);
  assert.ok(web.includes('class="vela-live-card-header"'));
  assert.ok(style.includes("#live-view #live-updated")||web.includes("id=\"live-updated\""));
  assert.match(style, /\.group-button\.selected::after/);
  assert.match(style, /\.group-button:focus-visible/);
  const design=await readText('./styles/design-system.css');
  assert.ok(design.includes('grid-template-columns:minmax(0,1fr)!important'));
  assert.ok(design.includes('white-space:normal!important'));
  assert.match(style, /vector-effect:non-scaling-stroke/);
  assert.match(web, /list\.scrollTo\(\{top:Math\.max\(0,list\.scrollTop\+rowRect\.top/);
});


test("TV channel focus stays in the unified live guide without a decorative sail edge", () => {
  assert.ok(web.includes("if(currentPage!=='电视直播')return"));
  assert.doesNotMatch(web, /live-guide-edge|data-home-page="体育赛事"/);
});


test("TV route picker renders only one compact selectable item per available route", () => {
  const routeRenderer = web.slice(web.indexOf("function renderRouteBar(){"), web.indexOf("async function probeRoute("));
  assert.match(routeRenderer, /currentRoutes\.map\(\(route,i\)=>/);
  assert.match(routeRenderer, /data-route="'\+i\+'">线路 '\+\(i\+1\)/);
  assert.doesNotMatch(routeRenderer, /正在使用|可切换线路|反馈问题|暂不使用/);
  assert.doesNotMatch(routeRenderer, /data-route-feedback-toggle|data-block-route|data-restore-route/);
});

test("VOD playback automatically advances to the next route even when live mode is manual", () => {
  assert.match(web, /const playbackAutoFailover=mode==='vod'\?\(meta\.manualRouteSelection!==true&&!manuallyPinned\):\(autoRoute&&!manuallyPinned\)/);
  assert.match(web, /routeRecovery\.activate\(url\);if\(!playbackAutoFailover\)routeRecovery\.selectManually\(url\)/);
  assert.match(web, /const modeControl=activePlaybackMode==='live'\?/);
});

test("manual VOD line changes preserve the selected episode and playback position", () => {
  assert.ok(web.includes("routeMeta={...(currentPlaybackMeta||{}),manualRouteSelection:true,resumePosition:activePlaybackMode==='vod'?"));
  assert.ok(web.includes("play(route,channel,currentRoutes,activePlaybackMode,routeMeta)"));
});

test("TV channel cards wrap readable names inside the responsive grid", async () => {
  const design=await readText('./styles/design-system.css');
  assert.ok(design.includes('grid-template-columns:minmax(0,1fr)!important'));
  assert.ok(design.includes('overflow-wrap:anywhere!important'));
  assert.ok(design.includes('white-space:normal!important'));
  assert.doesNotMatch(web, /live-guide-edge/);
});


test("web live card uses the approved 396x460 natural crescent silhouette without a rectangular shell",()=>{
  assert.ok(web.includes('<aside class="vela-live-card live-guide" id="live-guide" aria-label="电视直播频道列表" hidden>'));
  assert.ok(web.includes('viewBox="0 0 396 460" width="396" height="460"'));
  assert.ok(web.includes('M16 0 H370 C385 0 395 10 392 25 C379 144 358 304 334 444 C331 455 323 460 312 460'));
  assert.ok(web.includes('id="velaCrescentClip"'));
  assert.ok(web.includes('id="velaCrescentGold"'));
  assert.ok(web.includes('id="velaCrescentBloom"'));
  assert.ok(web.includes('class="vela-live-card-edge-glow"'));
  assert.ok(web.includes('class="vela-live-card-glow-fill"'));
  assert.ok(web.includes('stroke-width="2" vector-effect="non-scaling-stroke"'));
  assert.ok(web.includes('<div class="vela-live-card-body">'));
  assert.ok(web.includes('<header class="vela-live-card-header">'));
  assert.ok(web.includes('<div class="vela-live-card-cols">'));
  assert.ok(web.includes('class="vela-live-cat-col"'));
  assert.ok(web.includes('class="vela-live-channel-list"'));
  assert.ok(cinemaStyle.includes('left:40px!important;top:320px!important'));
  assert.ok(cinemaStyle.includes('width:396px!important;min-width:396px!important;max-width:396px!important'));
  assert.ok(cinemaStyle.includes('height:460px!important;min-height:460px!important;max-height:460px!important'));
  assert.ok(cinemaStyle.includes('grid-template-columns:148px 248px!important'));
  assert.ok(cinemaStyle.includes('background:transparent!important;border:0!important;border-radius:0!important;box-shadow:none!important'));
  assert.ok(cinemaStyle.includes('clip-path:url(#velaCrescentClip)!important'));
});
test("web live channel list stays frameless and retains the single title separator",()=>{
  assert.ok(cinemaStyle.includes('mask-image:linear-gradient(to bottom,#000 84%,transparent 100%)'));
  assert.ok(web.includes('<header class="vela-live-card-header"><span>VELA | 电视直播</span>'));
  assert.ok(web.includes('按返回键隐藏 · 3.5s 自动收起'));
  assert.ok(web.includes('class="channel-card vela-live-channel-row'));
  assert.ok(cinemaStyle.includes('.vela-live-channel-row{'));
  assert.ok(cinemaStyle.includes('background:transparent!important;box-shadow:none!important;overflow:hidden!important'));
  assert.ok(cinemaStyle.includes('.channel-card.is-playing::after'));
  assert.ok(cinemaStyle.includes('right:18px!important'));
  assert.ok(cinemaStyle.includes('.channel-card.is-playing-playing::after'));
});
