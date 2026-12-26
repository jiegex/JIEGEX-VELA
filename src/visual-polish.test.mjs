import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createEmptyLanLiveSourceConfig, LAN_LIVE_SOURCE_CONFIG_KEY } from './lan-live-source-config.js'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('live guide sail fills the half-screen panel and leaves the outer arc side transparent', async () => {
 const [shell,styles]=await Promise.all([read('./main.js'),read('./style.css')])
 assert.match(shell,/viewBox="0 0 100 100"/)
 assert.match(shell,/class="sail-fill" d="M0 0 H90/)
 assert.match(shell,/class="sail-edge" d="M90 0/)
 assert.match(shell,/class="sail-shoulder-highlight" d="M90 0/)
 assert.doesNotMatch(shell,/syncLiveGuideSail|--sail-height|--sail-top/)
 assert.match(styles,/width:50vw!important;[\s\S]*?height:50vh!important;[\s\S]*?min-height:46vh!important;[\s\S]*?max-height:52vh!important/)
 assert.match(styles,/\.live-guide-edge\{[\s\S]*?inset:0!important;[\s\S]*?width:100%!important;height:100%!important/s)
 assert.match(styles,/stroke-width:1\.5px!important/)
 assert.match(styles,/grid-template-rows:repeat\(6,32px\)!important/)
 assert.match(styles,/height:min\(34vh,220px\)!important;[\s\S]*?overflow-y:auto!important;[\s\S]*?scrollbar-width:none!important/s)
 assert.match(styles,/\.channel-play b\{[\s\S]*?text-overflow:clip!important;white-space:nowrap!important/s)
 assert.match(styles,/#group-list \.group-button\{[\s\S]*?border-radius:999px!important/s)
 assert.match(styles,/html\.live-page\.live-playback #live-view:not\(\.sports-view\) \.live-guide-edge[\s\S]*?background:transparent!important/)
 assert.match(styles,/"Inter","Noto Sans SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif/)
 assert.match(styles,/@media\(max-width:760px\)[\s\S]*?width:94vw!important/s)
})

test('VOD opens a real six-source poster wall without exposing internal source grades', async () => {
  const [styles, catalog] = await Promise.all([read('./style.css'), read('./vod-catalog.js')])
  assert.match(styles, /#catalog-content \.vod-source-actions button\{[^}]*color:#173f50!important/s)
  assert.match(styles, /#catalog-content \.vod-search-box[^}]*border:1px solid rgba\(48,91,106,\.62\)!important/s)
  assert.match(catalog, /Default VOD wall: one built-in B source plus all five public CMS B sources/)
  assert.match(catalog, /sourceCatalog\.publicCmsApis/)
  const mount = catalog.slice(catalog.indexOf('export function mountVodCatalog'))
  assert.doesNotMatch(mount, /data-vod-source-health|renderSourceHealthPanel|当前暂无 A 级实测可播片源|B 级备用候选/)
  assert.doesNotMatch(catalog, /daily-catalog\\.json|renderDailyCatalogWall|播放待验证/)
  assert.doesNotMatch(catalog, /内置免 JAR、免 Cookie.*HTTP 状态：未测/)
})


test('sports page exposes a full-width real-channel shelf and truthful categories', async () => {
  const [shell, sports] = await Promise.all([read('./main.js'), read('./sports-view.js')])
  assert.match(shell, /import \{ isSportsChannel, sportsCategory, sportsGroups \} from '\.\/sports-view\.js'/)
  assert.match(shell, /sportsPage\?isSportsChannel\(c\)&&sportsCategory\(c\)===selectedGroup/)
  assert.match(shell, /sportsOnly\?\[sports,live,/)
  assert.match(shell, /classList\.toggle\('sports-view',p==='体育赛事'\)/)
  assert.match(shell, /const firstFrameLimit=mode==='live'\?12000:10000/)
  assert.match(shell, /'first-frame-timeout'/)
  assert.match(shell, /mode==='live'\?'● 正在连接':'● 连接中'/)
  assert.match(shell, /activePlaybackMode==='live'\?'● 直播中':'● 正在播放'/)
  assert.match(shell, /Number\(v\.error\?\.code\)===2\?'http-error':'decoder-error'/)
  assert.match(shell, /d\.type==='networkError'\?'http-error':'decoder-error'/)
  assert.match(shell, /正在连接线路 .*等待首帧/)
  assert.match(sports, /export const sportsGroups=/)
  assert.match(sports, /export function isSportsChannel/)
  assert.match(sports, /export function sportsCategory/)
  assert.match(shell, /'🏅 体育频道'/)
  assert.match(shell, /'⚽ 赛事直播'/)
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
  assert.match(catalog, /if\(card\)\{const item=activeItems\[Number\(card\.dataset\.vodItem\)\];if\(item\)openEpisodePicker\(root,item\)/)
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

test('sports zapping follows the selected football or basketball shelf', async () => {
  const shell = await read('./main.js')
  assert.match(shell, /currentPage==='体育赛事'\?sportsCategory\(channel\)===selectedGroup/)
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

test('Back restores playback controls without revealing the primary Dock; duplicate live brand is hidden only during playback', async () => {
  const [shell, styles] = await Promise.all([read('./main.js'), read('./style.css')])
  assert.doesNotMatch(shell, /player-main-dock-visible/)
  assert.match(shell, /if\(document\.documentElement\.classList\.contains\('player-chrome-hidden'\)\)\{showPlayerChrome\(\);return\}void close\(\);return/)
  assert.match(styles, /html\.live-playback #live-view \.live-guide-head \.live-guide-brand img\{display:none!important/)
  assert.doesNotMatch(styles, /(?:^|\n)#live-view \.live-guide-head \.live-guide-brand img\{display:none!important/)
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

test('live sidebar keeps six visible rows and scrolls the complete canonical channel feed', async () => {
 const [shell,styles]=await Promise.all([read('./main.js'),read('./style.css')])
 assert.match(styles,/grid-template-rows:repeat\(6,32px\)!important;[\s\S]*?grid-auto-rows:32px!important/)
 assert.match(styles,/height:min\(34vh,220px\)!important;[\s\S]*?max-height:min\(34vh,220px\)!important;[\s\S]*?overflow-y:auto!important/s)
 assert.match(styles,/scrollbar-width:none!important/)
 assert.match(styles,/#channel-grid::-webkit-scrollbar\{display:none!important/)
 assert.match(styles,/grid-template-columns:minmax\(0,30%\) minmax\(0,1fr\)!important/)
 assert.match(styles,/\.channel-play b\{[\s\S]*?text-overflow:clip!important;white-space:nowrap!important/s)
 assert.doesNotMatch(shell,/syncLiveGuideSail|--sail-height|--sail-top/)
 assert.match(shell,/function dedupeDisplayChannels\([\s\S]*?channelDisplayIdentity\(channel\.name\)/)
 assert.match(shell,/const list=sportsPage\?filtered:dedupeDisplayChannels\(filtered\)/)
 assert.match(shell,/id="choose-other-channel" type="button" aria-expanded="false">收起选台/)
 assert.match(styles,/#live-dock-channel\{display:flex!important;align-items:center!important/)
})
