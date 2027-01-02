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
  assert.match(web, /return buildLiveSourceUrls\(\{liveOverride:overrides\.live,sportsOverride:overrides\.sports,customSources:custom\}\)/);
  assert.match(android, /loadedLiveChannels\.filter \{ it\.channel\.group == groups\.getOrNull\(position\) \}/);
  assert.match(web, /\['国际频道','国际频道'\]/);
  assert.match(web, /return '国际频道'/);
  assert.match(web, /originalGroup/);
  assert.match(web, /normalizeGroup\(originalGroup,rawName\)/);
  assert.match(web, /const name=category==='international'\?normalizeChannelName\(rawName\):rawName/);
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
  assert.ok(cinemaStyle.includes('height:480px!important;') && cinemaStyle.includes('min-height:480px!important;') && cinemaStyle.includes('max-height:480px!important;'), 'The V2 live card must keep its fixed 480px desktop height');
  assert.match(style, /html\.live-page\.live-playback #app > #live-playback-dock/);
  assert.match(web, /let chromeIdleTimer=null/);
  assert.match(web, /live-dock-hidden/);
  assert.match(web, /closeLiveGuide\(\);return/);
  assert.match(android, /handler\.postDelayed\(task, 3_500L\)/);
  assert.match(android, /if \(liveDrawerDialog\?\.isShowing == true\) \{\s*liveDrawerDialog\?\.dismiss\(\)/);
});

test("the approved VELA sail brand is retained while live playback stays watermark-free", () => {
  assert.doesNotMatch(web, /JGX-night\.png/);
  assert.match(web, /src="\.\/brand\/vela-app-icon\.svg"/);
  assert.match(web, /src="\.\/brand\/vela-wordmark\.webp"/);
  assert.match(web, /alt="VELA"/);
  assert.doesNotMatch(web, /live-guide-edge/);
  assert.match(style, /object-fit:contain/);
  assert.equal(velaWordmark.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(velaWordmark.subarray(8, 12).toString("ascii"), "WEBP");
  assert.match(velaBrand, /<svg[^>]*viewBox="0 0 1000 1000"/);
  assert.match(velaBrand, /#0B0E14/);
  assert.match(velaBrand, /#EAE6DF/);
  assert.match(velaBrand, /#E89B2D/);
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

test("live guide uses the authoritative 461x480 dark-glass V2 contract", async () => {
  assert.ok(web.includes('viewBox="0 0 461 480" width="461" height="480" overflow="visible"'));
  assert.ok(web.includes('M16 0 H429 C449 0 461 12 458 32 C449 148 429 324 399 460 C395 474 386 480 373 480'));
  assert.ok(web.includes('id="velaCrescentClip"'));
  assert.ok(cinemaStyle.includes('grid-template-columns:194px 267px!important'));
  assert.ok(cinemaStyle.includes('width:28px!important;height:2px!important;'));
  assert.ok(cinemaStyle.includes('background:#D8B77A!important;'));
  assert.ok(cinemaStyle.includes('.vela-live-cat-item.vela-live-cat-active::after'));
  assert.ok(cinemaStyle.includes('height:44px!important'));
  assert.ok(cinemaStyle.includes('left:40px!important') && cinemaStyle.includes('top:320px!important'));
  assert.ok(cinemaStyle.includes('width:461px!important'));
  assert.ok(cinemaStyle.includes('height:480px!important'));
  assert.ok(cinemaStyle.includes('overflow:visible!important'));
  assert.ok(cinemaStyle.includes('clip-path:url(#velaCrescentClip)!important'));
  assert.ok(cinemaStyle.includes('text-overflow:ellipsis'));
  assert.ok(cinemaStyle.includes('vela-live-active-dot.is-playing'));
  assert.ok(cinemaStyle.includes('.vela-live-channel-row.is-focused'));
  assert.ok(cinemaStyle.includes('backdrop-filter:blur(18px)'));
  assert.ok(cinemaStyle.includes('rgba(245,241,230,.08)'));
  assert.ok(cinemaStyle.includes('backdrop-filter:blur(18px)'));
  assert.ok(web.includes('stroke="rgba(216,183,122,0.18)" stroke-width="1"'));
  assert.ok(web.includes('x1="0" y1="0" x2="0" y2="1"'));
  assert.ok(web.includes('stop-opacity="0.72"'));
  assert.ok(web.includes('class="vela-live-card-edge-shadow"'));
  assert.ok(web.includes('stroke="url(#velaCrescentGold)" stroke-width="1"'));
  assert.ok(cinemaStyle.includes('stroke:url(#velaCrescentGold)!important'));
  assert.ok(cinemaStyle.includes('right:21px!important'));
  assert.ok(cinemaStyle.includes('padding-right:20px!important'));
  assert.ok(!style.includes('.live-guide{width:22vw'));
  assert.ok(!style.includes('M16 0 H370 C385 0 395 10 392 25'));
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


test("TV live keeps all five categories and a single-column 267px channel rail", () => {
  assert.match(web, /\['体育频道','体育频道'\],\['赛事','赛事直播'\]/);
  assert.ok(!web.includes("groupShortLabels[g[0]]"));
  assert.ok(web.includes('class="vela-live-cat-col"'));
  assert.ok(web.includes('vela-live-cat-item ' ));
  assert.ok(web.includes('class="vela-live-channel-list"'));
  assert.ok(cinemaStyle.includes('grid-template-columns:194px 267px!important'));
  assert.ok(cinemaStyle.includes('display:flex!important; flex-direction:column!important'));
  assert.ok(cinemaStyle.includes('height:62px!important; min-height:62px!important'));
  assert.ok(cinemaStyle.includes('mask-image:linear-gradient(to bottom,#000 74%,transparent 94%)'));
  assert.ok(cinemaStyle.includes('overflow-y:auto!important'));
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

test("TV channel names use one-line ellipsis without duplicate focus borders", () => {
  assert.ok(cinemaStyle.includes('text-overflow:ellipsis'));
  assert.ok(cinemaStyle.includes('white-space:nowrap'));
  assert.ok(cinemaStyle.includes('.vela-live-channel-row.is-focused'));
  assert.ok(cinemaStyle.includes('.vela-live-channel-row .channel-play:focus-visible {'));
  assert.ok(!cinemaStyle.includes('outline:1px solid rgba(243,223,168,.68)'));
  assert.ok(!style.includes('.channel-card:focus-within'));
});

test("web live card uses the exact V2 CLEAN DOM and crescent geometry", () => {
  assert.ok(web.includes('<aside class="vela-live-card live-guide" id="live-guide" aria-label="电视直播频道列表" hidden>'));
  assert.ok(web.includes('viewBox="0 0 461 480" width="461" height="480" overflow="visible"'));
  assert.ok(web.includes('M16 0 H429 C449 0 461 12 458 32 C449 148 429 324 399 460 C395 474 386 480 373 480'));
  assert.ok(web.includes('id="velaCrescentClip"'));
  assert.ok(web.includes('id="velaCrescentGold"'));
  assert.ok(web.includes('id="velaCrescentBloom"'));
  assert.ok(web.includes('class="vela-live-card-edge-glow"'));
  assert.ok(web.includes('stroke="rgba(216,183,122,0.18)" stroke-width="1"'));
  assert.ok(web.includes('stroke="#070B12" stroke-width="3" stroke-opacity="0.38"'));
  assert.ok(web.includes('stroke="url(#velaCrescentGold)" stroke-width="1" stroke-linecap="round"'));
  assert.ok(web.includes('id="velaCrescentBloom" cx="88%" cy="20%" r="56%"'));
  assert.ok(web.includes('stop-opacity="0.30"'));
  assert.ok(web.includes('stop-opacity="0.11"'));
  assert.ok(web.includes('rgba(18, 16, 14, 0.42)'));
  assert.ok(web.includes('class="channel-program vela-live-channel-epg"'));
  assert.doesNotMatch(web, /live-guide-hint|收藏频道|favorite-toggle/);
  assert.ok(web.includes('class="vela-live-card-glow-fill"'));
  assert.ok(web.includes('<header class="vela-live-card-header live-guide-head">'));
  assert.ok(web.includes('<ul class="vela-live-channel-list" id="channel-grid">'));
  assert.ok(web.includes('class="vela-live-cat-col"'));
  assert.ok(web.includes('vela-live-cat-item '));
  assert.ok(cinemaStyle.includes('left:40px!important') && cinemaStyle.includes('top:320px!important'));
  assert.ok(cinemaStyle.includes('width:461px!important'));
  assert.ok(cinemaStyle.includes('height:480px!important'));
  assert.ok(cinemaStyle.includes('grid-template-columns:194px 267px!important'));
  assert.ok(cinemaStyle.includes('clip-path:url(#velaCrescentClip)!important'));
});

test("web live channel list retains P1 marker and single champagne focus ring", () => {
  assert.ok(cinemaStyle.includes('mask-image:linear-gradient(to bottom,#000 74%,transparent 94%)'));
  assert.ok(web.includes('<span class="vela-live-brand">VELA</span><span class="vela-live-sep"> | </span><span class="vela-live-title">电视直播</span>'));
  assert.ok(!web.includes('按返回键隐藏 · 3.5s 自动收起'));
  assert.ok(!web.includes('favorite-toggle'));
  assert.ok(cinemaStyle.includes('padding:4px!important'));
  assert.ok(cinemaStyle.includes('border-radius:14px!important'));
  assert.ok(cinemaStyle.includes('linear-gradient(180deg,rgba(245,224,173,.34),rgba(208,173,104,.18))'));
  assert.ok(cinemaStyle.includes('inset 0 1px 0 rgba(255,245,218,.42)'));
  assert.ok(cinemaStyle.includes('0 0 16px rgba(243,223,168,.30)'));
  assert.ok(web.includes('class="channel-card vela-live-channel-row'));
  assert.ok(web.includes('class="vela-live-active-dot'));
  assert.ok(cinemaStyle.includes('.vela-live-channel-row {'));
  assert.ok(cinemaStyle.includes('background:transparent!important; box-shadow:none!important'));
  assert.ok(cinemaStyle.includes('right:14px;'));
  assert.ok(cinemaStyle.includes('right:21px!important'));
  assert.ok(cinemaStyle.includes('.vela-live-active-dot.is-playing'));
});

