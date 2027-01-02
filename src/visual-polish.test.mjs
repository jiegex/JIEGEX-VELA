import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createEmptyLanLiveSourceConfig, LAN_LIVE_SOURCE_CONFIG_KEY } from './lan-live-source-config.js'
import { BUILTIN_BROWSE_SOURCES, BUILTIN_DEFAULT_SOURCES, gradeVodSource } from './vod-catalog.js'
import sourceCatalog from '../sources/vod.json' with { type: 'json' }

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('live guide uses the VELA 461x480 V2 CLEAN crescent card', async () => {
 const [shell,cinema]=await Promise.all([read('./main.js'),read('./styles/obsidian-cinema.css')])
 assert.doesNotMatch(shell,/live-guide-edge/)
 assert.match(shell,/viewBox="0 0 461 480" width="461" height="480" overflow="visible"/)
 assert.match(shell,/M16 0 H364 C384 0 396 12 393 32 C384 148 364 304 334 440/)
 assert.match(shell,/<ul class="vela-live-channel-list" id="channel-grid">/)
 assert.match(cinema,/left:40px!important/)
 assert.match(cinema,/top:320px!important/)
 assert.match(cinema,/width:461px!important/)
 assert.match(cinema,/height:480px!important/)
 assert.match(cinema,/grid-template-columns:194px 267px!important/)
 assert.match(cinema,/clip-path:url\(#velaCrescentClip\)!important/)
 assert.match(cinema,/overflow:visible!important/)
 assert.match(cinema,/text-overflow:ellipsis/)
});

test('VOD browse wall enforces evidence-based grades, complete fields and safe routes',()=>{
 const catalogueRows=[
  ...(sourceCatalog.publicCmsApis||[]),
  ...(sourceCatalog.providers||[]).flatMap(provider=>provider.sites||[])
 ]
 const catalogueByApi=new Map(catalogueRows.filter(source=>source.api).map(source=>[source.api,source]))
 for(const source of catalogueRows){
  assert.ok(['A','B','C','D'].includes(source.grade),'every catalogue source must use a supported grade')
  assert.equal(gradeVodSource(source),source.grade,'catalogue grades must match the evidence-based grading rule')
  assert.equal(typeof source.cookieFree,'boolean','cookie-free eligibility must be explicit')
  for(const field of ['categoryStatus','detailStatus','playbackUrlStatus','mediaSampleStatus','firstFrameStatus','samplePlaybackStatus']){
   assert.ok(typeof source[field]==='string'&&source[field].length>0,'catalogue source must declare '+field)
  }
  const api=new URL(source.api)
  assert.ok(['http:','https:'].includes(api.protocol)&&!api.username&&!api.password,'catalogue URLs must not embed credentials')
  if(source.grade==='A'){
   assert.equal(source.firstFrameStatus,'verified')
   assert.equal(source.samplePlaybackStatus,'first-frame-verified')
   assert.equal(source.cookieFree,true)
  }
 }
 const ids=BUILTIN_BROWSE_SOURCES.map(source=>source.id)
 const routes=BUILTIN_BROWSE_SOURCES.map(source=>source.api)
 const upstreams=BUILTIN_BROWSE_SOURCES.map(source=>source.upstreamApi)
 assert.equal(new Set(ids).size,ids.length)
 assert.equal(new Set(routes).size,routes.length)
 assert.equal(new Set(upstreams).size,upstreams.length)
 for(const source of BUILTIN_BROWSE_SOURCES){
  assert.ok(source.id&&source.name&&source.type==='cms'&&source.board)
  assert.equal(source.builtin,true)
  assert.equal(source.browseOnly,true)
  assert.equal(source.grade,'B')
  assert.equal(source.firstFrameStatus,'pending-local-device')
  assert.ok(source.api.startsWith('/vod-source/')&&/^[a-z0-9-]+$/.test(source.api.slice('/vod-source/'.length)))
  const upstream=new URL(source.upstreamApi)
  assert.equal(upstream.protocol,'https:')
  assert.equal(upstream.username,'')
  assert.equal(upstream.password,'')
  const evidence=catalogueByApi.get(source.upstreamApi)
  assert.ok(evidence)
  assert.equal(evidence.cookieFree,true)
  assert.equal(evidence.categoryStatus,'readable')
  assert.equal(evidence.detailStatus,'readable')
  assert.equal(evidence.playbackUrlStatus,'present')
  assert.equal(evidence.mediaSampleStatus,'byte-range-readable')
  assert.equal(gradeVodSource(evidence),'B')
 }
 const defaultIds=BUILTIN_DEFAULT_SOURCES.map(source=>source.id)
 assert.equal(new Set(defaultIds).size,defaultIds.length)
 for(const source of BUILTIN_DEFAULT_SOURCES){
  assert.ok(source.id&&source.name&&source.board&&source.api)
  assert.equal(source.builtin,true)
  assert.equal(source.type,'cms')
  assert.equal(source.grade,'A')
  const evidence=catalogueByApi.get(source.api)
  assert.ok(evidence)
  assert.equal(evidence.cookieFree,true)
  assert.equal(gradeVodSource(evidence),'A')
 }
})
test('sports categories remain inside the TV live guide',async()=>{
 const shell=await read('./main.js')
 assert.match(shell,/\['体育频道','体育频道'\]/)
 assert.match(shell,/\['赛事','赛事直播'\]/)
 assert.doesNotMatch(shell,/data-home-page="体育赛事"/)
})
test('playback main Dock remains hidden throughout playback and posters clear the Dock', async () => {
  const [shell, styles] = await Promise.all([read('./main.js'), read('./style.css')])
  assert.doesNotMatch(shell, /player-main-dock-visible/)
  assert.match(styles, /html\.playback-active #app > \.floating-dock\{display:none!important/)
  assert.match(styles, /#catalog-view\{padding-bottom:calc\(190px/)
})

test('source import keeps one file picker and only two footer actions', async () => {
  const catalog = await read('./vod-catalog.js')
  assert.match(catalog, /data-vod-open-file aria-label/)
  assert.match(catalog, /id="vod-source-file" type="file"[^>]*hidden/)
  assert.match(catalog, /data-vod-open-qr>手机扫码传源/)
  assert.match(catalog, /data-vod-save-source>保存并读取分类/)
})

test('poster cards open the detail page before playback', async () => {
  const catalog = await read('./vod-catalog.js')
  assert.match(catalog, /if\(card\)\{const item=activeItems\[Number\(card\.dataset\.vodItem\)\];if\(item\)\{window\.velaVodDetailOriginPage=window\.velaCurrentPage\|\|'精选';window\.velaVodDetailReturnFocus=card;openEpisodePicker\(root,item\)\}/)
  assert.match(catalog, /vod-detail-description/)
  assert.match(catalog, /vod-detail-route-track/)
})

test('customer playback controls do not expose internal ad-risk vocabulary and offer retry/detail return', async () => {
  const shell = await read('./main.js')
  assert.match(shell, /retry-playback/)
  assert.match(shell, /back-to-vod-detail/)
  assert.doesNotMatch(shell, /data-risk-route/)
  assert.doesNotMatch(shell, /确认独立广告切片/)
})

test('sports and event channels are selected from the TV live category groups', async () => {
  const shell = await read('./main.js')
  assert.match(shell, /channels\.filter\(c=>c\.group===selectedGroup/)
  assert.match(shell, /\['体育频道','体育频道'\],\['赛事','赛事直播'\]/)
  assert.match(shell, /return buildLiveSourceUrls\(\{liveOverride:overrides\.live,sportsOverride:overrides\.sports,customSources:custom\}\)/)
  assert.doesNotMatch(shell, /sportsCategory|currentPage==='体育赛事'|sportsPage|sportsOnly/)
})

test('VOD source failover keeps the current position and retries equivalent episodes across sources', async () => {
  const [shell, catalog] = await Promise.all([read('./main.js'), read('./vod-catalog.js')])
  assert.match(shell, /const resumePosition=activePlaybackMode==='vod'\?/)
  assert.match(catalog, /const routes=episodes\.filter\(candidate=>String\(candidate\.name\|\|'\'\)\.split\(' · '\)\.at\(-1\)\.trim\(\)===episodeLabel\)/)
})

test('playback controls stay in their own lane while the primary Dock remains hidden', async () => {
  const styles = await read('./style.css')
  assert.match(styles, /html\.live-playback #app > #live-playback-dock\{bottom:calc\(16px/)
})

test('V2 live guide uses the VELA text wordmark without a duplicate image mark', async () => {
  const shell = await read('./main.js')
  assert.doesNotMatch(shell, /player-main-dock-visible/)
  assert.match(shell, /if\(document\.documentElement\.classList\.contains\('player-chrome-hidden'\)\)\{showPlayerChrome\(\);return\}void close\(\);return/)
  assert.match(shell, /<span class="vela-live-brand">VELA<\/span>/)
  assert.doesNotMatch(shell, /class="live-guide-brand[^"]*">\s*<img/)
});

test('shared route policy ranks dirty sources and restores a recovered primary without cluttering the route picker', async () => {
  const shell = await read('./main.js')
  const routeRenderer = shell.slice(shell.indexOf('function renderRouteBar(){'), shell.indexOf('async function probeRoute('))
  assert.match(shell, /routeSafetyPenalty\(safetyFor\(name,a\)\)/)
  assert.doesNotMatch(routeRenderer, /data-route-feedback-toggle|data-report=|反馈问题|正在使用|可切换线路|暂不使用/)
  assert.match(routeRenderer, /currentRoutes\.map\(\(route,i\)=>/)
  assert.match(shell, /routeRecovery\.canProbePrimary\(\)/)
  assert.match(shell, /forcePrimaryRoute:true/)
  assert.match(shell, /routePreferenceStore\.isManuallyPinned/)
})

test('shared route policy ranks dirty sources and restores a recovered primary without cluttering the route picker', async () => {
  const shell = await read('./main.js')
  const routeRenderer = shell.slice(shell.indexOf('function renderRouteBar(){'), shell.indexOf('async function probeRoute('))
  assert.match(shell, /routeSafetyPenalty\(safetyFor\(name,a\)\)/)
  assert.doesNotMatch(routeRenderer, /data-route-feedback-toggle|data-report=|反馈问题|正在使用|可切换线路|暂不使用/)
  assert.match(routeRenderer, /currentRoutes\.map\(\(route,i\)=>/)
  assert.match(shell, /routeRecovery\.canProbePrimary\(\)/)
  assert.match(shell, /forcePrimaryRoute:true/)
  assert.match(shell, /routePreferenceStore\.isManuallyPinned/)
})

test('each playback session binds primary recovery to that session primary route', async () => {
  const shell = await read('./main.js')
  assert.match(shell, /routeRecovery=createRouteRecovery\(\{primaryRouteId,cooldownMs:90_000\}\)/)
  assert.match(shell, /routeRecoverySessionId=routeRecovery\.begin\(primaryRouteId\)/)
})


test('LAN NAS live-source reservation stays disabled, empty and local-only', async () => {
  const [shell, styles] = await Promise.all([read('./main.js'), read('./style.css')])
  const config = createEmptyLanLiveSourceConfig()
  assert.deepEqual(config, { schemaVersion: 1, enabled: false, scope: 'local-device-only', sources: [] })
  assert.equal(LAN_LIVE_SOURCE_CONFIG_KEY, 'vela-lan-live-source-config')
  assert.match(shell, /id="lan-live-source-reservation"/)
  assert.match(shell, /data-enabled="\$\{lanLiveSourceConfig\.enabled\}"/)
  assert.match(shell, /data-source-count="\$\{lanLiveSourceConfig\.sources\.length\}"/)
  assert.match(shell, /不会扫描设备、连接 NAS 或读取播放列表/)
  assert.match(shell, /不写入公共源文件或 VELA Worker/)
  assert.match(styles, /\.lan-live-source-slot\{[^}]*border:1px solid/s)
})

test('live guide V2 preserves the compact crescent card and independent playback Dock', async () => {
  const [shell, styles] = await Promise.all([read('./main.js'), read('./styles/obsidian-cinema.css')])
  assert.doesNotMatch(shell, /live-guide-edge/)
  assert.match(styles, /grid-template-columns:194px 267px!important/)
  assert.match(styles, /grid-template-columns:194px 267px!important/)
  assert.match(styles, /height:44px!important/)
  assert.match(styles, /height:480px!important/)
  assert.match(styles, /\.vela-live-channel-row \{/)
  assert.match(styles, /\.vela-live-active-dot\.is-playing/)
  assert.ok(styles.includes('html:not(.live-page) #app > #floating-dock{') && styles.includes('width:min(820px,calc(100vw - 64px))'))
  assert.match(styles, /html\.live-page\.live-playback #app > #live-playback-dock/)
  assert.match(shell, /id="choose-other-channel" type="button" aria-expanded="false">收起选台/)
});


test('JIEGE attribution is limited to a standalone startup screen when present and Settings → About',async()=>{
 const shell=await read('./main.js')
 assert.equal((shell.match(/class="brand-signature-lockup"/g)||[]).length,0)
 assert.equal((shell.match(/class="home-brand-footer"/g)||[]).length,0)
 assert.equal((shell.match(/class="about-brand-lockup"/g)||[]).length,1)
 assert.equal((shell.match(/class="brand-logo"/g)||[]).length,1)
 assert.ok(shell.includes('A product by JIEGE'))
 assert.ok(shell.includes('./brand/jiege-symbol.svg'))
 assert.ok(shell.includes('https://jiege.net'))
})

test('PR #124 UI closeout keeps the product sail mark, eight truthful opera entries and single-ring search', async () => {
  const [shell, cinema, icon, generator, ktv] = await Promise.all([
    read('./main.js'), read('./styles/obsidian-cinema.css'),
    read('../public/brand/vela-app-icon.svg'), read('../scripts/generate_windows_icon.py'),
    read('./ktv-page.js')
  ])
  assert.match(shell, /brand\/vela-app-icon\.svg/)
  assert.doesNotMatch(shell, /brand-signature-lockup/)
  const home=shell.split('<section class="hero" id="home-view">')[1]?.split('<section class="section home-spacer"')[0]||''
  assert.doesNotMatch(home,/home-brand-footer|A product by JIEGE|brand\/jiege-symbol\.svg|jiege\.net/)
  assert.match(shell,/id="more-view"[\s\S]*?关于 VELA[\s\S]*?class="about-brand-lockup"[\s\S]*?brand\/jiege-symbol\.svg[\s\S]*?A product by JIEGE[\s\S]*?jiege\.net/)
  assert.match(shell, /关于 VELA[\s\S]*?brand\/jiege-symbol\.svg/)
  for (const genre of ['京剧','豫剧','越剧','黄梅戏','评剧','粤剧']) assert.ok(shell.includes(genre))
  assert.match(shell, /节目与播放地址还在核对，整理好后再上架/)
  assert.match(icon, /#0B0E14/)
  assert.match(icon, /#EAE6DF/)
  assert.match(icon, /#E89B2D/)
  assert.match(generator, /vela-sail-\{size\}\.png/)
  assert.match(generator, /vela-sail\.ico/)
  assert.match(cinema, /search\.global-search:focus-within\{outline:2px solid/)
  assert.match(cinema, /search\.global-search input:focus-visible\{outline:none/)
  assert.match(cinema, /vela-live-card-body\{clip-path:none/)
  assert.match(shell, /cloud-qr-status/)
  assert.match(cinema, /cloud-qr-card/)
  assert.doesNotMatch(ktv, /A product by JIEGE|brand\/jiege-symbol\.svg|jiege\.net/)
})
