import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const [main,css,vod,docs,worker,wranglerText]=await Promise.all([readFile('src/main.js','utf8'),readFile('src/style.css','utf8'),readFile('src/vod-catalog.js','utf8'),readFile('docs/06-回归测试与发布门禁.md','utf8'),readFile('worker/index.js','utf8'),readFile('wrangler.jsonc','utf8')])
const wrangler=JSON.parse(wranglerText)
const dockStart=main.indexOf('<nav class="floating-dock"')
const dockEnd=main.indexOf('</nav>',dockStart)
const homeDock=dockStart>=0&&dockEnd>=0?main.slice(dockStart,dockEnd+6):''
const homeDockPages=[...homeDock.matchAll(/data-home-page="([^"]+)"/g)].map(match=>match[1])
const checks=[['home-only shelf',/if\(currentPage!==['"]首页['"]\)\s*\{shelf\.hidden=true/.test(main)],
['approved six-item home Dock',JSON.stringify(homeDockPages)===JSON.stringify(['电视直播','影视点播','短剧','YouTube','家庭云港','KTV'])],
['six-column Dock layout',css.includes('grid-template-columns:repeat(6,minmax(0,1fr))!important')],['left edge guide access',/event\.clientX<=28\)\{openLiveGuide\(\);showPlayerChrome\(\)\}/.test(main)],['session invalidated before media teardown',main.indexOf('playbackSession.invalidate()')<main.indexOf("const v=$('#video');v.onerror=null")],['media callbacks cleared',/v\.onerror=null;v\.onplaying=null;v\.onwaiting=null;v\.onloadeddata=null/.test(main)],['audited HTTPS browse candidates',/new URL\(source.api\)\.protocol==='https:'.*cookieFree===true.*categoryStatus==='readable'.*detailStatus==='readable'.*playbackUrlStatus==='present'/s.test(vod)],['first-frame pending label',/firstFrameStatus:'pending-local-device'/.test(vod)],['same-origin allowlisted VOD proxy',/vod-source/.test(vod)&&/VOD_UPSTREAMS/.test(worker)],
['preview host proxy scope',/host\.endsWith\("-vela\.jiegex\.workers\.dev"\)/.test(worker)],
['VOD/OAuth routes bypass SPA asset fallback',wrangler.assets?.run_worker_first?.includes('/vod-source/*')&&wrangler.assets?.run_worker_first?.includes('/oauth/google/*')],['poster verification label',/vod-verification-label/.test(vod)],['advanced WebDAV hidden by default',/#cloud-view \.cloud-webdav-panel\{display:none!important/.test(css)],['compact Dock',/\.floating-dock button b\{font-size:10px!important/.test(css)],['search/settings hit area above header',/#home-view \.home-tools\{position:absolute!important;z-index:130!important;pointer-events:auto!important/.test(css)],['live edge hidden',/#live-view \.live-guide-edge\{display:none!important/.test(css)],['hidden attribute always wins',css.includes('#app [hidden]{display:none!important}')],
['hidden live guide state',/#live-view \.live-guide\[hidden\]\{display:none!important\}/.test(css)],
['live Dock hidden outside playback',css.includes('#app > #live-playback-dock[hidden]{display:none!important}')],
['live route strip click-through',css.includes('#app > #live-playback-dock .route-bar{pointer-events:none!important}')&&css.includes('#app > #live-playback-dock .route-bar > #route-summary')],
['global Dock above live guide',css.includes('#app > .floating-dock{z-index:10010!important;pointer-events:auto!important}')],
['home Dock hidden during playback',css.includes('#app:has(#player-overlay:not([hidden])) > .floating-dock{display:none!important;pointer-events:none!important}')],['P0/P1 policy documented',/VELA-910 Web 与跨页面 P0\/P1 硬门禁/.test(docs)],['native packages excluded from web gate',/Windows \/ Android 安装包必须另行安排/.test(docs)]]
for(const [name,ok] of checks){assert.ok(ok,'VELA-910 gate failed: '+name);console.log('PASS '+name)}
console.log('VELA-910 quality gate: '+checks.length+' checks passed')
