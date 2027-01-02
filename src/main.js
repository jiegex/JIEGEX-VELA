import { isStrictExtM3u, diagnoseM3uSources } from './vod-source-policy.mjs'
import './style.css'
import { compareLiveChannels, sortLiveChannels, cleanLiveDisplayName, classifyLiveM3uDiscard } from './live-channel-order.mjs'
import './styles/design-system.css'
import './styles/obsidian-cinema.css'
import { validateOperaCatalog, isOperaPlayable, getOperaStageStatus } from './opera-catalog-contract.mjs'
import { ASPECT_RATIO_MODES, ASPECT_RATIO_ORDER, normalizeAspectRatioMode, applyBrowserAspectRatio } from './playback-presentation.js'
import { attachActivityListeners } from './input-events.js'
import { RoutePreferenceStore, networkBucket, classifyAdEvidence, classifySourceHealth, routeSafetyPenalty, createRouteRecovery } from './playback-policy.js'
import { createPlaybackSessionGuard } from './playback-session.js'
import { createRouteFailureGuard, createRouteRetryPlan, createLiveRoutePlan } from './route-failover.js'
import { DEFAULT_PUBLIC_LIVE_URL, DEFAULT_LIVE_FALLBACK_URL, DEFAULT_SPORTS_URL, buildLiveSourceUrls } from './live-source-config.mjs'
let vodCatalogModulePromise
let homeFeaturedItems=[]
let homeFeaturedCatalogItems=[]
let homeFeaturedLoadPromise=null
import { clearSourceCache, fetchTextCached, readSourceCacheEntry } from './source-cache.js'
import { hydrateChannelLogos } from './channel-logo-cache.js'
import { resolveChannelLogo } from './channel-logo-map.js'
import { describeBrowserPlaybackFailure } from './browser-media-errors.js'
import { createEmptyLanLiveSourceConfig, LAN_LIVE_SOURCE_CONFIG_KEY } from './lan-live-source-config.js'

const externalProxyOrigin=window.velaWindow?.externalProxyOrigin||''
async function syncExternalProxyAllowlist(module) {
 const setter=window.velaWindow?.setExternalProxyAllowlist
 if(typeof setter!=='function')return
 const configured=typeof module?.getConfiguredExternalSourceUrls==='function'?module.getConfiguredExternalSourceUrls():[]
 const live=typeof getLiveSourceUrls==='function'?getLiveSourceUrls().flatMap(value=>{try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?[url.origin]:[]}catch{return []}}):[]
 window.__velaLiveSourceUrls=live
 try{await setter([...new Set([...configured,...live])])}catch(error){console.warn('[VELA] external proxy allowlist sync failed',error)}
}
function shouldProxyExternal(raw){
 try{
  const host=new URL(String(raw)).hostname.toLowerCase().replace(/^\\[|\\]$/g,'')
  if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local'))return false
  const mapped=host.startsWith('::ffff:')?host.slice(7):host
  const octets=mapped.split('.').map(Number)
  if(octets.length===4&&octets.every((n,index)=>Number.isInteger(n)&&n>=0&&n<=255)){
   const [a,b]=octets
   if(a===0||a===10||a===127||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127))return false
  }
  if(host==='::'||host==='::1'||host.startsWith('fc')||host.startsWith('fd')||host.startsWith('fe80')||host.startsWith('ff'))return false
  return true
 }catch{return false}
}
if(externalProxyOrigin){
 const nativeFetch=window.fetch.bind(window)
 window.fetch=(input,init={})=>{
  const raw=typeof input==='string'?input:input?.url||String(input)
  const method=String(init.method||input?.method||'GET').toUpperCase()
  if((raw.startsWith('http://')||raw.startsWith('https://'))&&shouldProxyExternal(raw)&&!raw.startsWith(externalProxyOrigin+'/')&&['GET','HEAD'].includes(method)){
   const proxyUrl=externalProxyOrigin+'/proxy?kind=json&url='+encodeURIComponent(raw)
   return nativeFetch(proxyUrl,{method,signal:init.signal,cache:init.cache||'no-store',credentials:'omit',redirect:'error',headers:{Accept:'application/json, text/plain, */*'}})
  }
  return nativeFetch(input,init)
 }
 const nativeSetAttribute=Element.prototype.setAttribute
 const proxyImage=img=>{
  const raw=img.getAttribute('src')
  if(!raw||!(raw.startsWith('http://')||raw.startsWith('https://'))||!shouldProxyExternal(raw)||raw.startsWith(externalProxyOrigin+'/'))return
  if(!img.dataset.velaOriginalSrc)img.dataset.velaOriginalSrc=raw
  nativeSetAttribute.call(img,'src',externalProxyOrigin+'/proxy?kind=image&url='+encodeURIComponent(raw))
 }
 const nativeImageSrc=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src')
 if(nativeImageSrc?.set)Object.defineProperty(HTMLImageElement.prototype,'src',{...nativeImageSrc,set(value){const raw=String(value||'');if((raw.startsWith('http://')||raw.startsWith('https://'))&&shouldProxyExternal(raw)){this.dataset.velaOriginalSrc=raw;nativeImageSrc.set.call(this,externalProxyOrigin+'/proxy?kind=image&url='+encodeURIComponent(raw))}else nativeImageSrc.set.call(this,value)}})
 const nativeElementSet=Element.prototype.setAttribute
 Element.prototype.setAttribute=function(name,value){if(this instanceof HTMLImageElement&&String(name).toLowerCase()==='src'&&(String(value||'').startsWith('http://')||String(value||'').startsWith('https://'))&&shouldProxyExternal(String(value||''))){this.dataset.velaOriginalSrc=String(value);return nativeElementSet.call(this,name,externalProxyOrigin+'/proxy?kind=image&url='+encodeURIComponent(String(value)))}return nativeElementSet.call(this,name,value)}
 const rewriteImages=root=>{if(root instanceof HTMLImageElement)proxyImage(root);root?.querySelectorAll?.('img[src]').forEach(proxyImage)}
 new MutationObserver(records=>records.forEach(record=>{if(record.type==='childList')record.addedNodes.forEach(rewriteImages);else if(record.target instanceof HTMLImageElement)proxyImage(record.target)})).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['src']})
 document.addEventListener('error',event=>{const img=event.target;if(!(img instanceof HTMLImageElement))return;const entry=performance.getEntriesByName(img.src).at(-1);const status=Number(entry?.responseStatus||0);img.dataset.velaOriginalErrorCode=String(status);img.dataset.velaOriginalError='image_load_error';try{const request=new URL(img.src);if(status===200&&request.origin===externalProxyOrigin&&request.pathname==='/proxy'&&request.searchParams.get('kind')==='image'&&!img.dataset.velaDecodeErrorReported){img.dataset.velaDecodeErrorReported='1';const record=window.velaWindow?.recordExternalProxyFailure;if(typeof record==='function')void record('decode_error').catch(()=>{})}}catch{}},true)
 window.__velaExternalProxyOrigin=externalProxyOrigin
}
const LIVE_URL = DEFAULT_PUBLIC_LIVE_URL
const LIVE_FALLBACK_URL = DEFAULT_LIVE_FALLBACK_URL
const SPORTS_URL = DEFAULT_SPORTS_URL
const ua=navigator.userAgent||''
const androidVersion=Number((ua.match(/Android\s+(\d+)/i)||[])[1]||0)
const lowHardware=(Number(navigator.deviceMemory)||4)<=2||(Number(navigator.hardwareConcurrency)||4)<=2
if((androidVersion>0&&androidVersion<=7)||lowHardware||(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches))document.documentElement.classList.add('vela-low-effects')
const lanLiveSourceConfig = createEmptyLanLiveSourceConfig()
const groups = [
  ['央视频道','央视频道'],['卫视频道','卫视频道'],['国际频道','国际频道'],
  ['体育频道','体育频道'],['赛事','赛事直播']
]
const groupShortLabels = {'体育频道':'🏅 体育频道','赛事':'⚽ 赛事直播'}
function normalizeChannelName(value){
 let name=String(value||'').trim().replace(/\s+/g,'')
 name=name.replace(/(高清|超清|FHD|HD|4K|备用)$/i,'')
 if(/^CCTV[-_ ]?5\+?$/i.test(name))return name.includes('+')?'CCTV-5+':'CCTV-5'
 const cctv=name.match(/^CCTV[-_ ]?(\d{1,2})$/i);if(cctv)return 'CCTV-'+cctv[1]
 if(/^RTHK ?31$/i.test(name)||name==='港台31')return '香港31台'
 if(/^RTHK ?32$/i.test(name)||name==='港台32')return '香港32台'
 if(/^TVB新闻$/i.test(name))return '无线新闻台'
 return name
}
function normalizeGroup(value,name=''){
 const group=String(value||'')
 const channel=String(name||'').replace(/\s*(高清|超清|FHD|HD|4K|备用)+$/i,'')
 if(/^CCTV[- ]?(?:5\+?|16)$/i.test(channel)||/广东体育|五星体育|纬来体育|东森体育|ELTA体育|Now Sports|劲爆体育|ESPN|Sky Sports|beIN Sports|DAZN|Migu Sports/i.test(channel))return '体育频道'
 if(/足球|篮球|赛事/.test(group)||/英超|西甲|意甲|德甲|法甲|欧冠|亚冠|世界杯|欧洲杯|NBA赛事|CBA赛事/.test(channel))return '赛事'
 if(/央视频道|央视/.test(group)||/^CCTV[- ]?\d+/i.test(channel))return '央视频道'
 if(/体育/.test(group))return '体育频道'
 if(/卫视/.test(group))return '卫视频道'
 if(/港澳|香港|澳门|台湾|港台|TVB|TVBS|东森|纬来|Now News|无线新闻|星空|凤凰/.test(group+' '+channel))return '国际频道'
 return ''
}

const pages = [['电视直播','◫'],['影视点播','▱'],['戏曲','🎭'],['YouTube','▶'],['KTV','♫','K歌']]
const app = document.querySelector('#app')
app.innerHTML = `
<div class="shell">
<header class="topbar">
<a class="brand" href="#" aria-label="VELA"><img class="brand-logo" src="./brand/vela-app-icon.svg" alt=""><span class="brand-wordmark">VELA</span></a>
<nav class="nav">${pages.map(([p,icon,label=p],i)=>'<button class="nav-item '+(i===0?'active':'')+'" data-page="'+p+'"><span class="nav-icon" aria-hidden="true">'+icon+'</span><span>'+label+'</span></button>').join('')}</nav>
<div class="home-control-tools" id="home-control-tools" aria-label="快捷控制">
<button class="glass-tool home-tool" id="home-search" type="button" aria-label="全局搜索" title="搜索"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.6"/><path d="m16 16 4.5 4.5"/></svg></button>
<button class="glass-tool home-tool" id="home-palette" type="button" aria-label="主题氛围与低动效" title="主题氛围与低动效"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 1 0 0 17h1.2a2.3 2.3 0 0 0 1.7-3.8 1.6 1.6 0 0 1 1.2-2.7H18a2.8 2.8 0 0 0 2.8-2.8A7.7 7.7 0 0 0 12 3.5Z"/><path d="M7.5 10h.01M10.5 7.5h.01M15 8.5h.01"/></svg></button>
<button class="glass-tool home-tool" id="home-library" type="button" aria-label="我的资源与最近观看" title="我的资源与最近观看"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7.5h7l2 2h9v9.8a1.7 1.7 0 0 1-1.7 1.7H4.7A1.7 1.7 0 0 1 3 19.3Z"/><path d="M3 7.5V5.7A1.7 1.7 0 0 1 4.7 4h5.1l2 2H19a2 2 0 0 1 2 2v1.5"/></svg></button>
<button class="glass-tool home-tool" id="home-settings" type="button" aria-label="设置" title="设置"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.8 8 4.6v9.2l-8 4.6-8-4.6V7.4Z"/><circle cx="12" cy="12" r="2.8"/></svg></button>
<button class="glass-tool home-tool network-tool" id="home-network" type="button" aria-label="联网状态" title="联网状态"><span id="home-network-glyph"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 8.8a14.2 14.2 0 0 1 19 0M5.8 12.2a9.2 9.2 0 0 1 12.4 0M9.2 15.6a4.2 4.2 0 0 1 5.6 0"/><path d="M12 19.2h.01"/></svg></span></button>
<time class="home-clock" id="home-clock" aria-label="系统本地时间">--:--</time>
</div>
<label class="search global-search" id="global-search-control" hidden>⌕ <input id="search" placeholder="让好内容，自然呈现。" aria-label="全局搜索频道、影视、戏曲" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="global-search-results"></label>
<section id="home-tool-popover" class="home-tool-popover" hidden aria-live="polite"></section>
<section id="global-search-results" class="global-search-results" hidden aria-label="全局搜索结果" role="region"></section>
</header>
<main>
<section class="hero" id="home-view"><div class="hero-backdrop" aria-hidden="true"><img class="home-atmosphere-image" alt=""></div><div class="hero-copy"><h1>让好内容，<br><em>自然呈现。</em></h1><p class="hero-note">电影、电视剧、综艺与动漫，精选呈现。</p><button class="discover" id="go-live">▶ 立即观看精选</button></div><section class="home-featured" id="home-featured" aria-label="精选影视海报"><div class="home-featured-loading">正在读取真实精选内容…</div></section><aside class="home-live-quick" id="home-live-quick" aria-label="直播分类快切"><b>直播快切</b><button data-live-quick="央视频道">央视频道</button><button data-live-quick="卫视频道">卫视频道</button><button data-live-quick="国际频道">国际频道</button><button data-live-quick="体育频道">体育频道</button><button data-live-quick="赛事">赛事直播</button></aside><section class="home-discovery" aria-label="按类型探索"><h2 class="home-discovery-head">按类型探索</h2><div class="home-discovery-grid"><button type="button" data-home-category="电影" aria-label="电影"><b>电影</b></button><button type="button" data-home-category="电视剧" aria-label="电视剧"><b>电视剧</b></button><button type="button" data-home-category="综艺" aria-label="综艺"><b>综艺</b></button><button type="button" data-home-category="动漫" aria-label="动漫"><b>动漫</b></button><button type="button" data-home-category="短剧" aria-label="短剧"><b>短剧</b></button></div></section><section class="home-resume-shelf" id="home-resume-shelf" aria-label="继续观看与最近观看" hidden></section></section>
<section class="section home-spacer" id="quick-view" aria-label="VELA 主导航区域"></section>
<section class="section live-cinema" id="live-view" hidden><button class="live-hotzone" id="live-hotzone" aria-label="打开频道节目单"></button><div class="live-empty" id="live-empty"><span>选择一个频道，开始观看</span><button class="choose-channel" id="choose-channel" type="button">选择频道</button></div><aside class="vela-live-card live-guide" id="live-guide" aria-label="电视直播频道列表" hidden>
<svg class="vela-live-card-bg" viewBox="0 0 461 480" width="461" height="480" overflow="visible" aria-hidden="true">
<defs>
<linearGradient id="velaCrescentGold" x1="0" y1="0" x2="0" y2="1">
<stop offset="0%" stop-color="#D8B77A" stop-opacity="0" />
<stop offset="18%" stop-color="#D8B77A" stop-opacity="0.42" />
<stop offset="52%" stop-color="#D8B77A" stop-opacity="0.72" />
<stop offset="82%" stop-color="#D8B77A" stop-opacity="0.38" />
<stop offset="100%" stop-color="#D8B77A" stop-opacity="0" />
</linearGradient>
<radialGradient id="velaCrescentBloom" cx="88%" cy="20%" r="56%">
<stop offset="0%" stop-color="#f5e2b3" stop-opacity="0.30" />
<stop offset="48%" stop-color="#d8c18f" stop-opacity="0.11" />
<stop offset="100%" stop-color="#14110d" stop-opacity="0" />
</radialGradient>
<filter id="velaCrescentGlow" x="-50%" y="-10%" width="200%" height="120%"><feGaussianBlur stdDeviation="6" /></filter>
<clipPath id="velaCrescentClip"><path d="M16 0 H429 C449 0 461 12 458 32 C449 148 429 324 399 460 C395 474 386 480 373 480 H16 A16 16 0 0 1 0 464 V16 A16 16 0 0 1 16 0 Z" /></clipPath>
</defs>
<path d="M16 0 H429 C449 0 461 12 458 32 C449 148 429 324 399 460 C395 474 386 480 373 480 H16 A16 16 0 0 1 0 464 V16 A16 16 0 0 1 16 0 Z" class="vela-live-card-base" fill="rgba(18, 16, 14, 0.42)" stroke="rgba(216,183,122,0.18)" stroke-width="1" />
<path class="vela-live-card-glow-fill" d="M16 0 H429 C449 0 461 12 458 32 C449 148 429 324 399 460 C395 474 386 480 373 480 H16 A16 16 0 0 1 0 464 V16 A16 16 0 0 1 16 0 Z" fill="url(#velaCrescentBloom)" />
<path class="vela-live-card-edge-shadow" d="M429 0 C449 0 461 12 458 32 C451 150 435 304 404 440 C400 462 389 480 373 480" fill="none" stroke="#070B12" stroke-width="3" stroke-opacity="0.38" stroke-linecap="round" vector-effect="non-scaling-stroke" />
<path class="vela-live-card-edge-glow" d="M429 0 C449 0 461 12 458 32 C451 150 435 304 404 440 C400 462 389 480 373 480" fill="none" stroke="url(#velaCrescentGold)" stroke-width="1" stroke-linecap="round" vector-effect="non-scaling-stroke" />

</svg>
<div class="vela-live-card-body">
<header class="vela-live-card-header live-guide-head"><span class="vela-live-brand">VELA</span><span class="vela-live-sep"> | </span><span class="vela-live-title">电视直播</span><span id="live-updated" hidden></span><span id="group-title" hidden></span><span id="channel-count" hidden></span><button id="refresh-live" class="glass-tool" aria-label="刷新频道">↻</button></header>
<div class="vela-live-card-cols"><nav class="vela-live-cat-col" id="live-sidebar"><div id="group-list"></div></nav><ul class="vela-live-channel-list" id="channel-grid"><li class="channel-empty-state">正在读取直播列表…</li></ul></div></div></aside></section>
<section class="section" id="catalog-view" hidden><div class="catalog-page-heading"><h2 id="catalog-title" class="subpage-title"></h2><nav class="catalog-subnav" aria-label="点播分类"><button type="button" data-catalog-subcategory="精选">今晚看点</button><button type="button" data-catalog-subcategory="电影">大银幕</button><button type="button" data-catalog-subcategory="电视剧">追剧</button><button type="button" data-catalog-subcategory="综艺">轻松一下</button><button type="button" data-catalog-subcategory="动漫">动画世界</button><button type="button" data-catalog-subcategory="短剧">短剧一刻</button><button type="button" data-catalog-subcategory="电影解说">影评速览</button></nav></div><div id="catalog-content"></div></section><section class="section subpage-view opera-view" id="opera-view" hidden>
<header class="opera-page-heading"><h1>国粹戏台</h1><p>选个剧种，看看已经核实的戏曲内容。</p></header>
<div id="opera-cards" class="opera-cards" aria-live="polite"><p class="opera-loading">正在读取戏曲验证目录…</p></div>
<footer class="opera-assist" aria-label="戏曲辅助入口"><button class="opera-assist-secondary" id="opera-youtube-search" type="button">去在线视频找找（需外网）</button><button class="opera-assist-primary" id="opera-cloud-link" type="button"><b>看我存的戏</b><small>设置 → 我的资源 → 云盘</small></button></footer>
<div id="opera-youtube-fallback" class="opera-youtube-fallback" hidden><a id="opera-youtube-fallback-link" target="_blank" rel="noopener noreferrer">在浏览器里打开在线视频搜索</a><button id="opera-youtube-copy" type="button">复制搜索地址</button></div>
<input id="opera-youtube-url" class="opera-copy-buffer" type="text" readonly tabindex="-1" aria-hidden="true">
</section><section class="section subpage-view" id="youtube-view" hidden><h2 class="subpage-title">YouTube</h2><p class="catalog-status">仅检索公开公开视频。无需登录个人账号；不读取 Cookie、Session 或私人凭据。</p><nav class="youtube-category-tabs" aria-label="YouTube 内容分类"><button type="button" data-youtube-category="分类精选">热门精选</button><button type="button" data-youtube-category="经典影视">经典影视</button><button type="button" data-youtube-category="纪录片">纪录片</button><button type="button" data-youtube-category="音乐现场">音乐现场</button></nav><div class="youtube-search"><input id="youtube-keyword" placeholder="搜索公开频道或视频关键词" aria-label="YouTube 搜索关键词"><button id="youtube-search-button" type="button">搜索公开内容</button></div><p id="youtube-status" class="catalog-status" role="status">正在读取公开精选目录；无需登录 YouTube 账号。</p><div id="youtube-results" class="youtube-results"></div><button type="button" id="youtube-load-more" hidden>加载更多</button><section id="youtube-player-panel" class="youtube-player-panel" hidden aria-label="YouTube 官方播放器"><div class="youtube-player-heading"><b id="youtube-playing-title">正在使用 YouTube 官方播放器</b><button type="button" id="youtube-player-close">关闭播放器</button></div><div class="youtube-iframe-wrap"><iframe id="youtube-official-player" title="YouTube 官方播放器" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div><p class="youtube-player-note">画质与 CC 字幕由 YouTube 官方播放器提供；如嵌入播放受限，可直接打开官方播放页。</p><a id="youtube-open-official" target="_blank" rel="noopener noreferrer">打开 YouTube 官方播放页 ↗</a></section><button type="button" id="youtube-official-fallback">打开 YouTube 官方搜索</button></section><section class="section subpage-view" id="cloud-view" hidden><h2 class="subpage-title">云盘</h2><p class="catalog-status">连接自己的云盘，手机也可以帮你填入连接信息。</p><section class="cloud-qr-card" aria-label="手机扫码填入"><div class="cloud-qr-copy"><span class="cloud-qr-kicker">VELA · 安全配对</span><h3>手机扫码填入</h3><p>安全配对接入后，可通过手机把 WebDAV 地址和凭据填入此设备；配对数据只走本地加密通道。</p><small id="cloud-qr-status" role="status">当前桌面版尚未接入与 Android TV 相同的 P-256 安全配对服务，暂不生成二维码。</small></div><div class="cloud-qr-placeholder" aria-hidden="true"><svg viewBox="0 0 64 64"><path d="M8 24V8h16M40 8h16v16M56 40v16H40M24 56H8V40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M19 19h8v8h-8zM37 19h8v8h-8zM19 37h8v8h-8zM38 38h5v5h-5zM48 48h8v8h-8z" fill="currentColor"/></svg><span>安全配对暂不可用</span></div></section><div id="cloud-unmounted-empty" class="catalog-empty"><h3>尚未添加云盘</h3><p>连接你自己的云盘或 NAS。VELA 不会自动扫描网络，也不会预设私人服务器。</p><button id="cloud-add-mount" type="button">添加自己的云盘</button></div><div class="cloud-layout" id="cloud-layout" hidden><aside class="cloud-categories"><a href="#cloud-api-panel">家庭 NAS / OpenList</a><a href="#cloud-webdav-panel">WebDAV</a><a href="#cloud-share-url">分享链接</a></aside><div class="cloud-content"><div class="cloud-api-panel" id="cloud-api-panel"><h3>家庭 NAS / OpenList</h3><div class="cloud-connect"><input id="cloud-api-url" type="url" placeholder="https://你的 OpenList 地址" aria-label="OpenList API 地址" autocomplete="off"><input id="cloud-api-token" type="password" placeholder="OpenList API Token（仅本次会话）" aria-label="OpenList API Token" autocomplete="off"><input id="cloud-mount-path" placeholder="填写你自己的挂载路径，例如 /Movies" aria-label="OpenList 存储挂载路径" autocomplete="off"><button id="cloud-api-connect">连接 OpenList</button></div><p id="cloud-api-status" class="catalog-status">连接后可浏览对应挂载目录；缓存清理仅在取得真实容量数据后启用。</p><button id="cloud-webdav-toggle" type="button" aria-expanded="false">高级连接方式：WebDAV</button><div class="cloud-connect"><input id="cloud-share-url" placeholder="粘贴网盘分享链接或直链" aria-label="网盘分享链接"><button id="cloud-transfer">识别网盘链接</button></div><div id="cloud-api-list" class="cloud-list"></div></div><div class="cloud-webdav-panel" id="cloud-webdav-panel"><h3>WebDAV 兼容入口</h3><div class="cloud-connect"><input id="cloud-url" type="url" placeholder="https://你的 NAS 或 WebDAV 地址/dav" aria-label="WebDAV 地址" autocomplete="off"><input id="cloud-user" placeholder="用户名（仅本次连接）" aria-label="WebDAV 用户名" autocomplete="off"><input id="cloud-password" type="password" placeholder="密码（仅本次连接）" aria-label="WebDAV 密码" autocomplete="off"><button id="cloud-connect-button">连接 WebDAV</button><label class="cloud-remember"><input id="cloud-remember-credentials" type="checkbox">记住 NAS 凭据（Windows 当前用户 DPAPI 加密）</label><button id="cloud-clear-credentials" type="button">清除授权</button></div><p id="cloud-status" class="catalog-status">可使用现有 WebDAV 目录浏览。</p><div id="cloud-list" class="cloud-list"></div></div></div></div></section><section class="section subpage-view" id="ktv-view" hidden><div id="ktv-root"></div></section><section class="section subpage-view" id="more-view" hidden><h2 class="subpage-title">设置</h2><p class="catalog-status">尚未闭环的功能收纳于此，不占用主导航位置。</p><h3 class="settings-hub-title">播放设置</h3><div class="settings-panel"><label>默认线路策略<select id="default-route-mode"><option value="auto">自动优选与故障顺延</option><option value="manual">手动选择线路</option></select></label><label>默认画面比例<select id="default-fit-mode"><option value="original">原始比例</option><option value="fit">适应屏幕</option><option value="fill">铺满屏幕</option><option value="stretch">拉伸画面</option></select></label><label>浏览器解码方式<select id="default-decoder-mode"><option value="auto">自动（浏览器管理）</option><option value="hardware" disabled>硬件解码（不可强制指定）</option><option value="software" disabled>软件解码（不可强制指定）</option></select></label><p>设置保存在本机；浏览器解码器由设备系统管理，原生 Android TV 提供独立解码方式选择。</p></div><h3 class="settings-hub-title">来源管理</h3><div class="extension-grid"><button type="button" id="source-settings"><span>⚙</span><b>直播源与线路</b><small>自定义直播源、默认地址与恢复出厂线路</small></button><button type="button" data-home-page="影视点播"><span>▧</span><b>影视源管理</b><small>导入、扫码、启停来源与分类检索</small></button></div><article class="lan-live-source-slot" id="lan-live-source-reservation" data-enabled="${lanLiveSourceConfig.enabled}" data-source-count="${lanLiveSourceConfig.sources.length}" data-config-key="${LAN_LIVE_SOURCE_CONFIG_KEY}"><div class="lan-live-source-slot-head"><span class="lan-live-source-mark">NAS</span><span class="lan-live-source-status">预留位 · 空配置</span></div><h4>局域网 NAS 自定义直播源</h4><p>为后续从家庭局域网 NAS 读取自定义 M3U 预留独立入口。当前尚未启用，不会扫描设备、连接 NAS 或读取播放列表。</p><small>默认配置：关闭 · 0 条源。未来配置只保存在当前设备，不写入公共源文件或 VELA Worker。</small></article><h3 class="settings-hub-title" id="settings-my-resources">我的资源</h3><div class="extension-grid"><button type="button" data-home-page="云盘"><span>▥</span><b>云盘</b><small>浏览和播放自己的 NAS / OpenList / WebDAV 内容</small></button></div><h3 class="settings-hub-title">关于 VELA</h3><div class="about-brand-lockup"><img src="./brand/jiege-symbol.svg" alt="JIEGE"><span><b>A product by JIEGE</b><a href="https://jiege.net" target="_blank" rel="noopener noreferrer">jiege.net</a></span></div></section>
</main></div>
<nav class="floating-dock" id="floating-dock" aria-label="VELA 主导航">
<button data-home-page="电视直播"><svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="10" width="36" height="27" rx="4"/><path d="M17 42h14M24 37v5M16 4l8 6 8-6"/></svg><b>电视直播</b></button>
<button data-home-page="影视点播"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M7 13h34v27H7zM7 13l5-8h34l-5 8M16 5l-5 8M27 5l-5 8M38 5l-5 8M15 22h18M15 29h18"/></svg><b>影视点播</b></button>
<button data-home-page="戏曲" aria-label="戏曲"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M5 27C8 13 16 6 24 6s16 7 19 21L24 39 5 27Z"/><path d="M5 27 24 39 43 27M12 19l12 20M19 10l5 29M29 10l-5 29M36 19 24 39M8 29l16-23 16 23"/></svg><b>戏曲</b></button>
<button data-home-page="YouTube"><svg viewBox="0 0 48 48" aria-hidden="true"><rect x="4" y="10" width="40" height="28" rx="8"/><path d="m20 17 12 7-12 7z"/></svg><b>YouTube</b></button>
<button data-home-page="KTV"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M29 7v25a8 8 0 1 1-5-7V13l16-4v18a8 8 0 1 1-5-7V7z"/></svg><b>K歌</b></button>
</nav>
 <div class="player-overlay" id="player-overlay" hidden><div class="player-window"><a id="playback-brand" class="playback-brand" href="#" aria-label="VELA"><img class="playback-brand-base" src="./brand/vela-wordmark.webp" alt="VELA"><img class="playback-brand-gold" src="./brand/vela-wordmark.webp" alt=""></a><div class="player-top"><b id="playing-name" class="visually-hidden">正在播放</b><div class="player-actions"><button id="switch-route" hidden aria-hidden="true" tabindex="-1">切换线路</button><button id="playback-settings-button" type="button" aria-label="画面与解码设置">画面与解码</button><button id="fit-mode-top" type="button" aria-label="切换画面比例">适应</button><button id="close-player">✕</button></div></div><section id="playback-settings-panel" class="playback-settings-panel" hidden aria-label="画面与解码设置"><div class="playback-settings-heading"><b>画面与解码</b><button id="close-playback-settings" type="button" aria-label="关闭画面与解码设置">✕</button></div><label>画面比例<select id="playback-aspect-mode"><option value="original">原始比例</option><option value="fit">适应屏幕</option><option value="fill">铺满屏幕</option><option value="stretch">拉伸画面</option></select></label><label>解码方式<select id="playback-decoder-mode"><option value="auto" selected>自动（浏览器管理）</option><option value="hardware" disabled>硬件解码（浏览器不可强制指定）</option><option value="software" disabled>软件解码（浏览器不可强制指定）</option></select></label><p>浏览器播放由浏览器和设备系统选择解码器；Android TV 原生播放器提供自动、硬件、软件解码切换。</p></section><video id="video" autoplay playsinline controls></video><section id="vod-player-controls" class="vod-player-controls" hidden aria-label="点播播放控制"><div class="vod-player-progress"><span id="vod-current-time">00:00</span><input id="vod-progress" type="range" min="0" max="1000" value="0" step="1" aria-label="播放进度"><span id="vod-total-time">00:00</span></div><div class="vod-player-actions"><button id="vod-back-10" type="button">↶ 10 秒</button><button id="vod-play-toggle" type="button">Ⅱ 暂停</button><button id="vod-forward-10" type="button">10 秒 ↷</button><button id="vod-next-episode" type="button">下一集</button><label>字幕<select id="vod-subtitle"><option value="-1">关闭</option></select></label><label>音轨<select id="vod-audio"><option value="-1">默认</option></select></label><label>倍速<select id="vod-speed"><option value="0.75">0.75×</option><option value="1" selected>1.0×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2.0×</option></select></label></div></section><div id="zap-toast" class="zap-toast" aria-live="polite" hidden></div><section id="live-playback-dock" class="live-playback-dock" hidden aria-label="播放控制栏"><button id="play-toggle" type="button" aria-label="暂停播放">Ⅱ 暂停</button><span class="live-status" aria-label="直播中">● 直播中</span><b id="live-dock-channel">正在播放</b><div id="route-bar" class="route-bar"></div><button id="fit-mode-dock" type="button" aria-label="切换画面适应方式">适应</button><div class="live-volume-control"><button id="live-volume-toggle" type="button" aria-label="展开音量与静音控制" aria-expanded="false">🔊</button><input id="live-volume-slider" type="range" min="0" max="100" step="5" value="100" aria-label="直播音量"><span id="live-volume-value" aria-live="polite">100%</span></div><button id="live-home-button" type="button" aria-label="退出播放并返回主页">⌂ 回主页</button><button id="choose-other-channel" type="button" aria-expanded="false">收起选台</button><button id="retry-playback" type="button" hidden>重试</button><button id="back-to-vod-detail" type="button" hidden>返回详情</button><span id="player-message" class="playback-status" aria-live="polite"></span></section></div></div>`
const playbackDockNode=app.querySelector('#live-playback-dock')
if(playbackDockNode){app.appendChild(playbackDockNode);const playbackMessageNode=playbackDockNode.querySelector('#player-message');if(playbackMessageNode)app.appendChild(playbackMessageNode)}
const $ = s => document.querySelector(s)

const formatVodTime=value=>{const seconds=Math.max(0,Math.floor(Number(value)||0));const hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60),rest=seconds%60;return hours?String(hours).padStart(2,'0')+':'+String(minutes).padStart(2,'0')+':'+String(rest).padStart(2,'0'):String(minutes).padStart(2,'0')+':'+String(rest).padStart(2,'0')}
function syncVodTrackMenus(){
 const video=$('#video'),subtitle=$('#vod-subtitle'),audio=$('#vod-audio');if(!video||!subtitle||!audio)return
 const tracks=Array.from(video.textTracks||[]).filter(track=>['captions','subtitles'].includes(track.kind))
 subtitle.innerHTML='<option value="-1">关闭</option>'+tracks.map((track,index)=>'<option value="'+index+'">'+escapeHtml(track.label||track.language||('字幕 '+(index+1)))+'</option>').join('')
 const audioTracks=video.audioTracks?Array.from(video.audioTracks):[]
 audio.innerHTML='<option value="-1">默认</option>'+audioTracks.map((track,index)=>'<option value="'+index+'">'+escapeHtml(track.label||track.language||('音轨 '+(index+1)))+'</option>').join('')
 subtitle.disabled=!tracks.length;audio.disabled=!audioTracks.length
}
$('#vod-back-10').addEventListener('click',()=>{const video=$('#video');video.currentTime=Math.max(0,(video.currentTime||0)-10);showPlayerChrome()})
$('#vod-forward-10').addEventListener('click',()=>{const video=$('#video');video.currentTime=Math.min(Number.isFinite(video.duration)?video.duration:Infinity,(video.currentTime||0)+10);showPlayerChrome()})
$('#vod-play-toggle').addEventListener('click',()=>{const video=$('#video');if(video.paused)void video.play().catch(()=>{});else video.pause();showPlayerChrome()})
$('#vod-progress').addEventListener('input',event=>{const video=$('#video');if(Number.isFinite(video.duration)&&video.duration>0)video.currentTime=video.duration*(Number(event.target.value)||0)/1000;showPlayerChrome()})
$('#vod-speed').addEventListener('change',event=>{$('#video').playbackRate=Math.max(.5,Math.min(2,Number(event.target.value)||1));showPlayerChrome()})
$('#vod-subtitle').addEventListener('change',event=>{const tracks=Array.from($('#video').textTracks||[]).filter(track=>['captions','subtitles'].includes(track.kind));tracks.forEach((track,index)=>{track.mode=Number(event.target.value)===index?'showing':'disabled'});showPlayerChrome()})
$('#vod-audio').addEventListener('change',event=>{const tracks=$('#video').audioTracks;if(!tracks)return;Array.from(tracks).forEach((track,index)=>{track.enabled=Number(event.target.value)===index});showPlayerChrome()})
$('#vod-next-episode').addEventListener('click',()=>{const meta=currentPlaybackMeta;if(!meta||meta.kind!=='vod')return;const episodes=Array.isArray(meta.episodes)?meta.episodes:[];const index=episodes.findIndex(ep=>ep.url===meta.url||(ep.fallbackUrls||[]).includes(meta.url));const next=episodes[index+1];if(!next)return;const routes=[...new Set([...(next.fallbackUrls||[]),next.url].filter(Boolean))];play(routes[0],meta.title,routes,'vod',{...meta,episode:next.name,resumePosition:0,attemptedRoutes:[]});showPlayerChrome()})
$('#video').addEventListener('loadedmetadata',syncVodTrackMenus)
$('#video').addEventListener('timeupdate',()=>{if(!document.documentElement.classList.contains('playback-vod'))return;const video=$('#video');$('#vod-progress').value=Number.isFinite(video.duration)&&video.duration>0?Math.round(video.currentTime/video.duration*1000):0;$('#vod-current-time').textContent=formatVodTime(video.currentTime);$('#vod-total-time').textContent=formatVodTime(video.duration);$('#vod-play-toggle').textContent=video.paused?'▶ 播放':'Ⅱ 暂停';$('#vod-next-episode').disabled=!(currentPlaybackMeta?.episodes||[]).some((ep,index,rows)=>index>0&&((rows[index-1]?.url===currentPlaybackMeta?.url)||(rows[index-1]?.fallbackUrls||[]).includes(currentPlaybackMeta?.url)))})

let channels=[], selectedGroup='央视频道', hls=null, hlsModulePromise=null, currentRoutes=[], currentRouteIndex=0, routeLatencies=new Map(), autoRoute=localStorage.getItem('vela-auto-route')!=='manual', currentPage='首页', loadedFeedMode=null, primaryRouteRecheckTimer=null, primaryRouteRecoveryProbeCount=0, routeRecoverySessionId=0
let liveAutoStartPending=false
let brandTimer=null
let chromeIdleTimer=null
let playbackWindowState=null
let currentPlaybackMeta=null
let lastHistoryWrite=0
let liveVolume=Number(localStorage.getItem('vela-live-volume'))
if(!Number.isFinite(liveVolume))liveVolume=100
liveVolume=Math.max(0,Math.min(100,Math.round(liveVolume/5)*5))
let lastAudibleVolume=liveVolume>0?liveVolume:70
let volumeToastTimer=null
let firstFrameWatchdog=null, stallWatchdog=null, activePlaybackMode='live', firstFrameSeen=false, activePlaybackAutoFailover=true
let playbackMarkerState=null
const routeFailureGuard=createRouteFailureGuard()
let routeRecovery=createRouteRecovery({cooldownMs:90_000})
const currentNetworkBucket=networkBucket({transport:navigator.connection?.type||'general/unknown'})
const routePreferenceStore=new RoutePreferenceStore({storage:localStorage,bucket:currentNetworkBucket})
let zapTargetIndex=null,zapCommitTimer=null,zapToastTimer=null,manualRouteSelectionPending=false,manualRouteSelectionFailed=false
const SOURCE_SAFETY_KEY='vela.source-safety.v1'
function readSourceSafety(){try{const value=JSON.parse(localStorage.getItem(SOURCE_SAFETY_KEY)||'{}');return value&&typeof value==='object'&&!Array.isArray(value)?value:{}}catch{return {}}}
let sourceSafety=readSourceSafety()
function safetyKey(channel,route){return JSON.stringify([String(channel||'').trim(),String(route||'').trim()])}
function safetyFor(channel,route){return sourceSafety[safetyKey(channel,route)]||{}}
function saveSafety(channel,route,patch){const key=safetyKey(channel,route);sourceSafety={...sourceSafety,[key]:{...safetyFor(channel,route),...patch,updatedAt:Date.now()}};try{localStorage.setItem(SOURCE_SAFETY_KEY,JSON.stringify(sourceSafety))}catch{}}
function safetyLabel(record){const h=classifySourceHealth({risk:record});return ({'suspected-ad-downranked':'疑似广告·降权','confirmed-gambling-promotion':'确认赌博推广','hardcoded-watermark':'硬编码水印','playback-anomaly':'播放异常'})[h]||'候选线路'}
function blockRouteForCurrentChannel(channel,route){routePreferenceStore.blockRoute(channel,route,'播放态手动屏蔽');renderRouteBar();$('#player-message').textContent='已仅屏蔽此频道的此线路。'}
function restoreRouteForCurrentChannel(channel,route){routePreferenceStore.unblockRoute(channel,route);renderRouteBar();$('#player-message').textContent='已撤销此频道与线路组合的屏蔽。'}
function showZapToast(name){const toast=$('#zap-toast');if(!toast)return;toast.textContent=name;toast.hidden=false;toast.classList.remove('is-visible');requestAnimationFrame(()=>toast.classList.add('is-visible'));clearTimeout(zapToastTimer);zapToastTimer=setTimeout(()=>{toast.classList.remove('is-visible');setTimeout(()=>{toast.hidden=true},220)},1150)}
function zapLiveChannel(direction){
 if($('#player-overlay').hidden||!document.documentElement.classList.contains('live-playback')||document.documentElement.classList.contains('live-guide-over-player'))return false
 const list=channels.filter(channel=>(channel.group===selectedGroup)&&channel.routes?.length).sort((a,b)=>compareChannelNames(a.name,b.name))
 if(!list.length)return false
 const currentName=currentPlaybackMeta?.title||$('#live-dock-channel').textContent
 const currentIndex=list.findIndex(channel=>channel.name===currentName)
 const base=zapTargetIndex===null?Math.max(0,currentIndex):zapTargetIndex
 zapTargetIndex=(base+direction+list.length)%list.length
 const next=list[zapTargetIndex]
 showZapToast(next.name)
 clearTimeout(zapCommitTimer)
 zapCommitTimer=setTimeout(()=>{const target=list[zapTargetIndex];zapTargetIndex=null;if(!target)return;closeLiveGuide();play(target.routes[0],target.name,target.routes,'live',{silentZap:true})},480)
 return true
}
function clearPlaybackWatchdogs(){clearTimeout(firstFrameWatchdog);clearTimeout(stallWatchdog);firstFrameWatchdog=null;stallWatchdog=null}
function waitForManualPlayback(video,sessionToken,mode){clearPlaybackWatchdogs();$('#player-message').textContent='浏览器需要手动启动播放，请按播放键继续。';$('#live-playback-dock .live-status').textContent='● 等待操作';video.addEventListener('play',()=>{if(playbackSession.isCurrent(sessionToken))armPlaybackWatchdogs(video,sessionToken,mode)},{once:true})}
function armPlaybackWatchdogs(video,sessionToken,mode){
 clearPlaybackWatchdogs();firstFrameSeen=false
 const firstFrameLimit=mode==='live'?12000:10000
 firstFrameWatchdog=setTimeout(()=>{if(playbackSession.isCurrent(sessionToken)&&!firstFrameSeen)failCurrentRoute('线路在 '+Math.round(firstFrameLimit/1000)+' 秒内没有呈现首帧。',sessionToken,'first-frame-timeout')},firstFrameLimit)
 const markFirstFrame=()=>{
  if(!playbackSession.isCurrent(sessionToken)||firstFrameSeen)return
  firstFrameSeen=true;if(activePlaybackMode==='live'&&currentPage==='电视直播'){playbackMarkerState='playing';render()}if(manualRouteSelectionPending||manualRouteSelectionFailed){manualRouteSelectionPending=false;manualRouteSelectionFailed=false;const menu=$('#route-options');if(menu){menu.hidden=true;$('#route-bar').classList.remove('route-menu-open');$('#live-playback-dock').classList.remove('route-menu-open');$('#route-summary')?.setAttribute('aria-expanded','false');$('#route-summary')?.focus({preventScroll:true})}}clearTimeout(firstFrameWatchdog);firstFrameWatchdog=null;routeRecovery.reportStable({at:Date.now()})
  if(currentPlaybackMeta?.title&&currentRoutes[currentRouteIndex])routePreferenceStore.rememberSuccess(currentPlaybackMeta.title,currentRoutes[currentRouteIndex],{bucket:currentNetworkBucket,manual:currentPlaybackMeta?.manualRouteSelection===true})
  document.documentElement.classList.remove('first-frame-pending')
  document.documentElement.classList.add('first-frame-confirmed')
  setTimeout(()=>document.documentElement.classList.remove('first-frame-confirmed'),520)
  $('#player-message').textContent='正在播放'
  $('#live-playback-dock .live-status').textContent=activePlaybackMode==='live'?'● 直播中':'● 正在播放'
  if(currentPage==='电视直播')render()
 }
 if(typeof video.requestVideoFrameCallback==='function'){
  const onFrame=()=>{if(!playbackSession.isCurrent(sessionToken)||firstFrameSeen)return;markFirstFrame()}
  try{video.requestVideoFrameCallback(onFrame)}catch{}
 }else{
  video.addEventListener('playing',()=>requestAnimationFrame(()=>{if(video.readyState>=2)markFirstFrame()}),{once:true})
 }
 video.onplaying=()=>{clearTimeout(stallWatchdog);stallWatchdog=null;recordPlaybackStarted(video)}
 video.onwaiting=()=>{
  if(!firstFrameSeen||!playbackSession.isCurrent(sessionToken))return
  clearTimeout(stallWatchdog)
  const stallLimit=mode==='live'?10000:15000
  stallWatchdog=setTimeout(()=>{if(playbackSession.isCurrent(sessionToken)&&video.paused===false&&video.readyState<3)failCurrentRoute('播放停滞超过 '+Math.round(stallLimit/1000)+' 秒，正在恢复线路。',sessionToken)},stallLimit)
 }
}
function showBrand(){
  const liveMode=currentPage==='电视直播'
  document.documentElement.classList.toggle('live-active',liveMode)
  document.documentElement.classList.remove('brand-idle','dock-idle')
  clearTimeout(brandTimer)
  if(liveMode || !$('#player-overlay').hidden){document.documentElement.classList.add('brand-idle');return}
  brandTimer=setTimeout(()=>{
    document.documentElement.classList.add('brand-idle')
    if(currentPage!=='首页'&&currentPage!=='电视直播'&&!document.activeElement?.closest('#floating-dock'))document.documentElement.classList.add('dock-idle')
  },2500)
}
const playbackSession = createPlaybackSessionGuard()
function parseM3U(raw,sourceUrl='',countDiagnostics=true){
 if(!isStrictExtM3u(raw))return []
 const lines=raw.replace(/^\uFEFF/,'').split(/\r?\n/), merged=new Map()
 const dropped={updated_group:0,private_path:0,dynamic_php:0,dynamic_redirect:0,empty_url:0}
 for(let i=0;i<lines.length;i++){
  const line=lines[i].trim();if(!line.startsWith('#EXTINF:'))continue
  const url=lines.slice(i+1).find(x=>x.trim()&&!x.trim().startsWith('#'))?.trim()||''
  const originalGroup=(line.match(/group-title="([^"]*)"/i)||[])[1]||''
  const reason=classifyLiveM3uDiscard({groupTitle:originalGroup,url})
  if(reason){dropped[reason]++;continue}
  if(!url){dropped.empty_url++;continue}
  const rawName=line.split(',').slice(1).join(',').trim()||'未命名频道'
  const group=normalizeGroup(originalGroup,rawName)
  const category=group==='国际频道'?'international':group==='卫视频道'?'satellite':group==='央视频道'?'cctv':group
  const name=category==='international'?normalizeChannelName(rawName):rawName
  const displayName=cleanLiveDisplayName(name,category)
  const key=displayName.toLocaleLowerCase().replace(/[\s_-]+/g,'').replace(/[（）()]/g,'')
  const item=merged.get(key)
  if(item){if(!item.routes.includes(url))item.routes.push(url)}
  else merged.set(key,{name:displayName,rawName,group,originalGroup,logo:(line.match(/tvg-logo="([^"]*)"/i)||[])[1]||'',url,routes:[url]})
 }
 if(countDiagnostics){
  window.__velaLiveM3UDropped=dropped
  const totals=window.__velaLiveM3UDroppedTotals||{updated_group:0,private_path:0,dynamic_php:0,dynamic_redirect:0,empty_url:0}
  for(const key of Object.keys(dropped))totals[key]=(Number(totals[key])||0)+dropped[key]
  window.__velaLiveM3UDroppedTotals=totals
  const settings=readLiveSourceSettings(),kind=settings.custom.some(item=>item.url===sourceUrl)?'custom':'default'
  const bySource=window.__velaLiveM3UDroppedBySource||{default:{},custom:{}}
  for(const key of Object.keys(dropped))bySource[kind][key]=(Number(bySource[kind][key])||0)+dropped[key]
  window.__velaLiveM3UDroppedBySource=bySource
 }
 console.info('[VELA] live M3U discarded rows',dropped)
 return [...merged.values()].filter(channel=>channel.group).map(channel=>({...channel,routes:[...channel.routes]}))
}
function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}
function channelMark(name){return String(name||'TV').replace(/[^a-z0-9\u4e00-\u9fff]/gi,'').slice(0,6).toUpperCase()||'TV'}
function liveEpgProgram(channel){const candidates=[channel?.epg?.currentProgram,channel?.epg?.now?.title,channel?.currentProgram,channel?.epgProgram];for(const value of candidates){const title=typeof value==='string'?value:value&&typeof value==='object'?(value.title||value.name||''):'';if(typeof title==='string'&&title.trim())return title.trim()}return ''}
function compareChannelNames(a,b){return compareLiveChannels({name:a},{name:b},selectedGroup)}
function showProductNotice(message){let toast=document.querySelector('.app-status-toast');if(!toast){toast=document.createElement('div');toast.className='app-status-toast';toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');document.body.appendChild(toast)}toast.textContent=message;toast.classList.add('visible');clearTimeout(toast._hideTimer);toast._hideTimer=setTimeout(()=>toast.classList.remove('visible'),4200)}
window.velaRestoreVodDetailOrigin=()=>{const origin=window.velaVodDetailOriginPage,target=window.velaVodDetailReturnFocus;const selector=target?.dataset?.homeVod!==undefined?'#home-featured [data-home-vod="'+target.dataset.homeVod+'"]':target?.dataset?.homeResume?('#home-resume-shelf [data-home-resume="'+target.dataset.homeResume+'"]'+(target.dataset.homeHistoryIndex!==undefined?'[data-home-history-index="'+target.dataset.homeHistoryIndex+'"]':'')):null;window.velaVodDetailOriginPage=null;window.velaVodDetailReturnFocus=null;const restore=()=>requestAnimationFrame(()=>{const candidate=target?.isConnected?target:(selector?document.querySelector(selector):null);if(candidate&&!candidate.closest('[hidden]'))candidate.focus({preventScroll:true})});if(origin&&origin!==currentPage)void page(origin).then(()=>Promise.resolve(homeFeaturedLoadPromise).then(restore));else restore()}
let homeSettingsReturnFocus=null
function syncHomeSearchPlaceholder(){const input=$('#search');if(!input)return;input.setAttribute('aria-label','全局搜索频道、影视、戏曲');input.placeholder=document.activeElement===input?'':(currentPage==='首页'?'让好内容，自然呈现。':'全局搜索频道、影视、戏曲…')}
$('#search').addEventListener('focus',()=>{$('#search').placeholder=''})
$('#search').addEventListener('blur',syncHomeSearchPlaceholder)
async function page(p){
 if(p==='体育赛事')p='电视直播'
 if(p==='影视点播')p='精选';if(p==='家庭云盘'||p==='本地与 NAS'||p==='家庭云港'||p==='云盘')p='我的网盘'
 if(p!==currentPage&&!$('#player-overlay').hidden)await close()
 currentPage=p
 window.velaCurrentPage=p
 
 const liveGuideTitle=$('#live-guide .live-guide-brand b');if(liveGuideTitle)liveGuideTitle.textContent='VELA | 电视直播'
 const homeShelf=$('#home-resume-shelf');if(homeShelf&&p!=='首页'){homeShelf.hidden=true;homeShelf.innerHTML=''}
 if(p!=='首页'&&document.activeElement===$('#search'))$('#search').blur()
 syncHomeSearchPlaceholder()
 document.documentElement.classList.toggle('secondary-page',p!=='首页')
 document.documentElement.classList.toggle('live-page',p==='电视直播')
 document.documentElement.classList.remove('dock-idle')
 showBrand()
 const navKey=p==='电影'?'影视点播':p==='我的网盘'?'设置':p
 document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===navKey))
 $('#home-view').hidden=p!=='首页';$('#quick-view').hidden=p!=='首页'
 if(p==='首页')void loadHomeFeaturedShelf()
 if(p==='KTV')void import('./ktv-page.js').then(({mountKtv})=>mountKtv($('#ktv-root'))).catch(error=>{console.error('[VELA] KTV module failed',error);$('#ktv-root').textContent='K歌模块加载失败，请稍后重试。'})
 if(p==='戏曲')void loadOperaCatalog()
 const livePage=p==='电视直播'
 if(p==='电视直播')startLiveDock();else stopLiveDock()
 $('#live-view').hidden=!livePage;$('#catalog-view').hidden=!['影视直播','精选','电影','电视剧','综艺','动漫','短剧','电影解说'].includes(p);$('#opera-view').hidden=p!=='戏曲';$('#youtube-view').hidden=p!=='YouTube';$('#cloud-view').hidden=p!=='我的网盘';$('#ktv-view').hidden=p!=='KTV';$('#more-view').hidden=!['设置','更多 / 扩展'].includes(p)
 if(!$('#catalog-view').hidden){
  $('#catalog-title').textContent=p==='精选'?'影视点播':p
  if(!vodCatalogModulePromise)vodCatalogModulePromise=import('./vod-catalog.js')
  vodCatalogModulePromise.then(async module=>{
   await syncExternalProxyAllowlist(module)
   if(currentPage===p&&!$('#catalog-view').hidden)module.mountVodCatalog(p,$('#catalog-content'))
  }).catch(error=>{
   vodCatalogModulePromise=null
   const root=$('#catalog-content')
   root.innerHTML='<div class="load-error">影视模块加载失败：'+escapeHtml(error?.message||'未知模块错误')+' <button id="retry-vod-module">重新加载</button></div>'
   root.querySelector('#retry-vod-module')?.addEventListener('click',()=>{root.innerHTML='<p class="catalog-status">正在重新加载影视模块…</p>';page(p)},{once:true})
   console.error('[VELA] VOD module load failed',error)
  })
 }
 
 if(p==='电视直播'){liveAutoStartPending=true;loadLive(false);openLiveGuide()}
 if(p==='YouTube'&&!$('#youtube-results [data-youtube-video]')){youtubeCurrentCategory='分类精选';youtubeCurrentQuery='';const first=document.querySelector('[data-youtube-category="分类精选"]');first?.classList.add('active');$('#youtube-keyword').value='';$('#youtube-status').textContent='选择分类或输入关键词，再主动点击搜索。'}
 if(p==='首页'){
  renderHomeResumeShelf()
  if(homeSettingsReturnFocus){const restore=homeSettingsReturnFocus;homeSettingsReturnFocus=null;requestAnimationFrame(()=>{if(restore?.isConnected&&!restore.closest('[hidden]'))restore.focus({preventScroll:true})})}
 }
 

}

let operaCatalogCache=null
let operaCatalogLoadPromise=null
let selectedOperaGenre='秦腔'
const operaGenres=['秦腔','蒲剧','京剧','豫剧','越剧','黄梅戏','评剧','粤剧']
const operaStageNames=[['catalog','已收录'],['detail','内容核对'],['direct','播放地址'],['playback','实际播放']]
function operaStageText(status){return status==='passed'?'已确认':status==='in_progress'?'正在整理':status==='failed'||status==='blocked'?'需要复核':'待整理'}
function renderOperaPendingCards(){
 const root=$('#opera-cards')
 root.innerHTML=operaGenres.map(genre=>'<article class="opera-card is-pending"><button type="button" class="opera-card-select" data-opera-select="'+genre+'" aria-pressed="'+(selectedOperaGenre===genre)+'"><span class="opera-card-kicker">传统戏曲</span><b class="opera-card-title">'+genre+'</b><span class="opera-card-status">整理中</span><span class="opera-card-note">节目与播放地址还在核对，整理好后再上架。</span></button></article>').join('')
}
function renderOperaCatalog(catalog){
 const root=$('#opera-cards')
 root.innerHTML=operaGenres.map(genre=>{
  const entry=catalog.items.find(item=>item.genre===genre)
  if(!entry)return '<article class="opera-card is-pending"><button type="button" class="opera-card-select" data-opera-select="'+genre+'" aria-pressed="'+(selectedOperaGenre===genre)+'"><span class="opera-card-kicker">传统戏曲</span><b class="opera-card-title">'+genre+'</b><span class="opera-card-status">整理中</span><span class="opera-card-note">节目与播放地址还在核对，整理好后再上架。</span></button></article>'
  const playable=isOperaPlayable(entry)
  const stages=operaStageNames.map(([key,label])=>({label,status:getOperaStageStatus(entry,key)}))
  return '<article class="opera-card" data-opera-card="'+escapeHtml(entry.id)+'"><button type="button" class="opera-card-select" data-opera-select="'+escapeHtml(entry.genre)+'" aria-pressed="'+(selectedOperaGenre===entry.genre)+'"><span class="opera-card-kicker">传统戏曲</span><b class="opera-card-title">'+escapeHtml(entry.title)+'</b><span class="opera-card-status">'+(playable?'可以观看':'整理中')+'</span><span class="opera-card-note">'+(playable?'节目和播放地址已核对。':'节目与播放地址还在核对，整理好后再上架。')+'</span></button><ol class="opera-stage-list">'+stages.map(stage=>'<li data-stage-status="'+stage.status+'"><span>'+stage.label+'</span><small>'+operaStageText(stage.status)+'</small></li>').join('')+'</ol>'+(playable?'<button type="button" class="opera-play" data-opera-play="'+escapeHtml(entry.id)+'">播放</button>':'')+'</article>'
 }).join('')
 root.querySelectorAll('[data-opera-select]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.operaSelect===selectedOperaGenre)))
}
async function loadOperaCatalog(){
 if(operaCatalogCache){renderOperaCatalog(operaCatalogCache);return}
 if(operaCatalogLoadPromise){await operaCatalogLoadPromise;return}
 operaCatalogLoadPromise=(async()=>{
  try{
   const response=await fetch('/sources/opera-catalog.json',{headers:{Accept:'application/json'},credentials:'omit',cache:'no-store'})
   if(!response.ok)throw new Error('HTTP '+response.status)
   const catalog=await response.json()
   const issues=validateOperaCatalog(catalog)
   if(issues.length)throw new Error(issues.join('; '))
   operaCatalogCache=catalog
   renderOperaCatalog(catalog)
  }catch(error){
   console.warn('[VELA] Opera catalog unavailable; keep the verified-resource gate closed.',error)
   renderOperaPendingCards()
  }finally{operaCatalogLoadPromise=null}
 })()
 await operaCatalogLoadPromise
}
function openOperaYouTubeSearch(){
 const query=String(selectedOperaGenre||'').trim()
 page('YouTube')
 youtubeCurrentQuery=query
 youtubeCurrentCategory=null
 $('#youtube-keyword').value=query
 $('#youtube-results').innerHTML=''
 $('#youtube-load-more').hidden=true
 $('#youtube-status').textContent='已预填“'+escapeHtml(query)+'”；点击“搜索公开内容”后才会发起请求。'
 $('#youtube-official-fallback').dataset.searchQuery=query
 $('#youtube-keyword').focus({preventScroll:true})
}
$('#opera-youtube-search').addEventListener('click',openOperaYouTubeSearch)
$('#opera-youtube-copy').addEventListener('click',async()=>{
 const input=$('#opera-youtube-url'),status=$('#opera-youtube-fallback-link')
 try{await navigator.clipboard.writeText(input.value);status.textContent='搜索地址已复制；可粘贴到浏览器打开。'}
 catch{input.focus();input.select();const copied=document.execCommand('copy');status.textContent=copied?'搜索地址已复制；可粘贴到浏览器打开。':'请长按或选中下方地址复制。'}
})
$('#opera-cards').addEventListener('click',event=>{
 const select=event.target.closest('[data-opera-select]')
 if(select){selectedOperaGenre=select.dataset.operaSelect;$('#opera-cards').querySelectorAll('[data-opera-select]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.operaSelect===selectedOperaGenre)));return}
 const play=event.target.closest('[data-opera-play]')
 if(play&&operaCatalogCache){
  const entry=operaCatalogCache.items.find(item=>item.id===play.dataset.operaPlay)
  if(entry&&isOperaPlayable(entry))window.dispatchEvent(new CustomEvent('vela:play-vod',{detail:{url:entry.sourceUrl,title:entry.title,mode:'vod'}}))
 }
})
let cloudReturnTo = null;
function openCloudFrom(source) {
  cloudReturnTo = source === 'ktv' ? 'ktv' : 'opera';
  void page('我的网盘');
  const status = $('#cloud-api-status');
  if (status) status.textContent = '从' + (cloudReturnTo === 'ktv' ? 'K歌' : '戏曲') + '进入。连接与浏览均由用户主动操作。';
}
function openOperaCloudFromSettings(){
 cloudReturnTo='opera'
 void page('设置').then(()=>{
  const section=$('#settings-my-resources'),cloudEntry=document.querySelector('#settings-my-resources + .extension-grid [data-home-page="云盘"]')
  if(!section||!cloudEntry){const status=$('#cloud-api-status');if(status)status.textContent='未找到“设置 → 我的资源 → 云盘”入口。';return}
  section.scrollIntoView({block:'center'})
  cloudEntry.focus({preventScroll:true})
  cloudEntry.click()
  const status=$('#cloud-api-status');if(status)status.textContent='从国粹戏台进入。请打开自己的云盘，查找已保存的戏曲。'
 })
}
$('#opera-cloud-link').addEventListener('click',openOperaCloudFromSettings);
window.addEventListener('vela:ktv-open-cloud',()=>openCloudFrom('ktv'));
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.page)))
document.querySelectorAll('[data-home-page]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.homePage)))
document.querySelectorAll('[data-catalog-subcategory]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.catalogSubcategory)))
document.querySelectorAll('[data-home-category]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.homeCategory)))
document.querySelectorAll('[data-extension-page]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.extensionPage)))
// TV remote spatial navigation: only visible home actions participate; one capture-phase handler owns each arrow press.
document.addEventListener('keydown',event=>{
 if(currentPage!=='首页'||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)||!$('#player-overlay').hidden||!$('#global-search-results').hidden)return
 const active=document.activeElement
 if(active?.tagName==='INPUT'&&active.id!=='search')return
 if(active?.id==='search'){
  if(event.key==='ArrowDown'){}
  else if(event.key==='ArrowRight'&&active.selectionStart===active.selectionEnd&&active.selectionEnd===active.value.length){event.preventDefault();event.stopImmediatePropagation();$('#home-search').focus({preventScroll:true});return}
  else return
 }
 if(active?.closest('#home-control-tools')){
  const tools=[...document.querySelectorAll('#home-control-tools button')],index=tools.indexOf(active)
  if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();event.stopImmediatePropagation();tools[Math.max(0,Math.min(tools.length-1,index+(event.key==='ArrowRight'?1:-1)))]?.focus({preventScroll:true});return}
  if(event.key==='ArrowDown'){event.preventDefault();event.stopImmediatePropagation();const quick=[...document.querySelectorAll('#home-live-quick button:not(:disabled)')].find(el=>el.getClientRects().length);const fallback=[...document.querySelectorAll('#floating-dock button:not(:disabled)')].find(el=>el.getClientRects().length);(quick||fallback)?.focus({preventScroll:true});return}
  if(event.key==='ArrowUp'){event.preventDefault();event.stopImmediatePropagation();return}
 }
 const selector='#home-control-tools button,#search,#home-featured .home-feature-card,#home-live-quick button,.home-discovery-grid button,#home-resume-shelf:not([hidden]) button,#floating-dock button'
 const nodes=[...document.querySelectorAll(selector)].filter(el=>!el.disabled&&!el.closest('[hidden]')&&getComputedStyle(el).display!=='none'&&el.getClientRects().length)
 if(!nodes.includes(active))return
 const a=active.getBoundingClientRect(),ax=a.left+a.width/2,ay=a.top+a.height/2
 const dirs={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]},[dx,dy]=dirs[event.key]
 const candidates=nodes.filter(el=>el!==active).map(el=>{const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2,primary=dx?(x-ax)*dx:(y-ay)*dy,cross=dx?Math.abs(y-ay):Math.abs(x-ax);return{el,primary,cross,score:primary+cross*1.35}}).filter(v=>v.primary>8).sort((a,b)=>a.score-b.score)
 event.preventDefault();event.stopPropagation();event.stopImmediatePropagation()
 if(candidates[0])candidates[0].el.focus({preventScroll:true})
},true)

attachActivityListeners(document,showBrand)
setTimeout(()=>document.documentElement.classList.add('brand-idle'),3500)
const homeToolPopover=$('#home-tool-popover')
let homeToolReturnFocus=null,networkLastChange=Date.now()
function closeHomeToolPopover(restore=true){if(homeToolPopover.hidden)return;homeToolPopover.hidden=true;homeToolPopover.innerHTML='';if(restore&&homeToolReturnFocus?.isConnected)homeToolReturnFocus.focus({preventScroll:true});homeToolReturnFocus=null}
function openHomeToolPopover(trigger,kind){closeHomeToolPopover(false);homeToolReturnFocus=trigger;const history=readLocalPlaybackHistory();let html=''
 if(kind==='palette'){html='<b>主题氛围</b><button type="button" data-home-ambient>'+((document.documentElement.classList.contains('vela-ambient-muted'))?'恢复暖调环境光':'收敛暖调环境光')+'</button><button type="button" data-home-motion>'+((document.documentElement.classList.contains('vela-user-low-motion'))?'关闭低动效':'开启低动效')+'</button><small>只调整背景氛围与动效，不改变品牌配色。</small>'}
 if(kind==='library'){html='<b>我的资源</b><button type="button" data-home-cloud>设置 → 我的资源 → 云盘</button><button type="button" data-home-recent>最近观看'+(history.length?' · '+history.length:'')+'</button><small>最近观看仅读取本机播放历史。</small>'}
 if(kind==='network'){const online=navigator.onLine;const connection=navigator.connection||navigator.mozConnection||navigator.webkitConnection;html='<b>网络诊断</b><p class="home-network-state">'+(online?'● 浏览器报告已联网':'● 浏览器报告离线')+'</p><small>连接类型：'+(connection?.effectiveType||connection?.type||'系统未提供')+' · RTT：'+(Number.isFinite(connection?.rtt)?connection.rtt+' ms':'未知')+'</small><small>此状态来自浏览器网络 API，不等同于 VELA 服务端可用性。</small><button type="button" data-home-network-refresh>重新读取状态</button>'}
 homeToolPopover.innerHTML=html;homeToolPopover.dataset.kind=kind;homeToolPopover.hidden=false;requestAnimationFrame(()=>homeToolPopover.querySelector('button')?.focus({preventScroll:true}))
}
function openHomeGlobalSearch(){const control=$('#global-search-control');control.hidden=false;document.documentElement.classList.add('search-open');$('#search').focus({preventScroll:true})}
$('#home-search').addEventListener('click',()=>openHomeGlobalSearch())
$('#home-palette').addEventListener('click',event=>openHomeToolPopover(event.currentTarget,'palette'))
$('#home-library').addEventListener('click',event=>openHomeToolPopover(event.currentTarget,'library'))
$('#home-network').addEventListener('click',event=>openHomeToolPopover(event.currentTarget,'network'))
homeToolPopover.addEventListener('keydown',event=>{
 if(!['ArrowDown','ArrowUp'].includes(event.key))return
 const items=[...homeToolPopover.querySelectorAll('button:not(:disabled)')];if(!items.length)return
 event.preventDefault();const index=items.indexOf(document.activeElement),step=event.key==='ArrowDown'?1:-1
 items[(index+step+items.length)%items.length].focus({preventScroll:true})
})
document.addEventListener('pointerdown',event=>{if(!homeToolPopover.hidden&&!homeToolPopover.contains(event.target)&&!event.target.closest('#home-control-tools'))closeHomeToolPopover(false)})
homeToolPopover.addEventListener('click',event=>{
 const button=event.target.closest('button');if(!button)return
 if(button.hasAttribute('data-home-ambient')){const enabled=document.documentElement.classList.toggle('vela-ambient-muted');try{localStorage.setItem('vela-home-ambient-muted',enabled?'1':'0')}catch{}openHomeToolPopover($('#home-palette'),'palette');return}
 if(button.hasAttribute('data-home-motion')){const enabled=document.documentElement.classList.toggle('vela-user-low-motion');try{localStorage.setItem('vela-home-low-motion',enabled?'1':'0')}catch{}openHomeToolPopover($('#home-palette'),'palette');return}
 if(button.hasAttribute('data-home-cloud')){closeHomeToolPopover(false);homeSettingsReturnFocus=$('#home-library');void page('设置').then(()=>requestAnimationFrame(()=>{const entry=document.querySelector('#settings-my-resources + .extension-grid [data-home-page="云盘"]');entry?.focus({preventScroll:true});entry?.click()}));return}
 if(button.hasAttribute('data-home-recent')){closeHomeToolPopover(false);void page('首页').then(()=>requestAnimationFrame(()=>{renderHomeResumeShelf();const shelf=$('#home-resume-shelf'),first=shelf?.querySelector('button');if(first){shelf.scrollIntoView({block:'nearest',behavior:document.documentElement.classList.contains('vela-user-low-motion')?'auto':'smooth'});first.focus({preventScroll:true})}else{$('#home-featured .home-feature-card')?.focus({preventScroll:true});}}));return}
 if(button.hasAttribute('data-home-network-refresh')){openHomeToolPopover($('#home-network'),'network');return}
})
$('#home-settings').addEventListener('click',()=>{closeHomeToolPopover(false);homeSettingsReturnFocus=$('#home-settings');void page('设置').then(()=>requestAnimationFrame(()=>$('#source-settings')?.focus({preventScroll:true})))})
$('#global-search-control').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeGlobalSearch();$('#global-search-control').hidden=true;document.documentElement.classList.remove('search-open');$('#home-search').focus({preventScroll:true})}})
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!homeToolPopover.hidden){event.preventDefault();event.stopImmediatePropagation();closeHomeToolPopover();return}},true)
function syncHomeClock(){const clock=$('#home-clock');if(!clock)return;const now=new Date();clock.textContent=new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',hour12:false}).format(now)}
syncHomeClock();setInterval(syncHomeClock,1000)
function syncHomeNetwork(){const online=navigator.onLine,button=$('#home-network');if(button){button.dataset.online=online?'true':'false';button.setAttribute('aria-label',online?'联网状态：浏览器报告已联网':'联网状态：浏览器报告离线')}}
window.addEventListener('online',()=>{networkLastChange=Date.now();syncHomeNetwork()});window.addEventListener('offline',()=>{networkLastChange=Date.now();syncHomeNetwork()});syncHomeNetwork()
if(localStorage.getItem('vela-home-ambient-muted')==='1')document.documentElement.classList.add('vela-ambient-muted')
if(localStorage.getItem('vela-home-low-motion')==='1')document.documentElement.classList.add('vela-user-low-motion')
let globalSearchTimer=0,globalSearchItems=[],globalSearchOperaItems=[]
function closeGlobalSearch(){const panel=$('#global-search-results');panel.hidden=true;$('#search').setAttribute('aria-expanded','false')}
function renderGlobalSearchResults(query,liveMatches,vodResult){
 globalSearchItems=vodResult.items||[];globalSearchOperaItems=vodResult.operaItems||[]
 const panel=$('#global-search-results')
 const channelHtml=liveMatches.length?liveMatches.slice(0,8).map((channel,index)=>'<button type="button" class="global-search-result" data-global-channel="'+index+'"><span class="global-search-kind">直播</span><b>'+escapeHtml(channel.name)+'</b><small>'+escapeHtml(channel.group)+'</small></button>').join(''):'<p class="global-search-empty">没有匹配的直播频道</p>'
 const vodHtml=globalSearchItems.length?globalSearchItems.slice(0,12).map((item,index)=>'<button type="button" class="global-search-result" data-global-vod="'+index+'"><span class="global-search-kind">影视</span><b>'+escapeHtml(item.title)+'</b><small>'+escapeHtml(item.group||'影视点播')+(item.year?' · '+escapeHtml(item.year):'')+'</small></button>').join(''):'<p class="global-search-empty">影视点播暂无匹配的真实片目</p>'
 const operaHtml=globalSearchOperaItems.length?globalSearchOperaItems.slice(0,6).map((item,index)=>'<button type="button" class="global-search-result" data-global-opera="'+index+'"><span class="global-search-kind">戏曲</span><b>'+escapeHtml(item.title)+'</b><small>'+escapeHtml(item.group||'已验证戏曲')+'</small></button>').join(''):'<p class="global-search-empty">暂无通过播放验证的戏曲内容</p>'
 panel.innerHTML='<div class="global-search-heading"><b>搜索结果</b><small>关键词：'+escapeHtml(query)+'</small><button type="button" data-global-search-close aria-label="关闭搜索结果">关闭</button></div><section><h3>电视直播</h3>'+channelHtml+'</section><section><h3>影视点播 · 含短剧</h3>'+vodHtml+'</section><section><h3>已验证戏曲</h3>'+operaHtml+'</section><section class="global-search-external"><h3>YouTube</h3><p>使用 YouTube 官方搜索查看公开视频。</p><button type="button" data-global-youtube>在 YouTube 搜索“'+escapeHtml(query)+'”</button></section><section class="global-search-locked"><b>K歌暂未开放</b><small>授权曲库尚未接入，不生成搜索结果；可从自己的云盘打开已授权伴奏。</small></section><p class="global-search-foot">影视来源失败 '+Number(vodResult.failures||0)+' 项；只展示真实接口返回的数据。</p>'
 panel.hidden=false;$('#search').setAttribute('aria-expanded','true')
}
async function runGlobalSearch(){
 const query=$('#search').value.trim();if(!query){closeGlobalSearch();return}
 const panel=$('#global-search-results');panel.hidden=false;$('#search').setAttribute('aria-expanded','true')
 panel.innerHTML='<p class="global-search-loading">正在检索直播频道与真实影视来源…</p>'
 const liveMatches=channels.filter(channel=>(channel.name+' '+channel.group).toLocaleLowerCase().includes(query.toLocaleLowerCase()))
 try{if(!vodCatalogModulePromise)vodCatalogModulePromise=import('./vod-catalog.js');const vodModule=await vodCatalogModulePromise;await syncExternalProxyAllowlist(vodModule);const {searchVodCatalog}=vodModule;if(typeof searchVodCatalog!=='function')throw new TypeError('影视搜索模块缺少 searchVodCatalog 导出');const vodResult=await searchVodCatalog(query);renderGlobalSearchResults(query,liveMatches,vodResult)}
 catch(error){renderGlobalSearchResults(query,liveMatches,{items:[],operaItems:[],failures:1,groups:0});panel.insertAdjacentHTML('beforeend','<p class="global-search-error">影视搜索暂时失败：'+escapeHtml(error?.message||String(error))+'</p>');console.error('[VELA] Global VOD search failed',error)}
}
$('#search').addEventListener('input',()=>{clearTimeout(globalSearchTimer);const query=$('#search').value.trim();if(!query){closeGlobalSearch();if(!$('#live-view').hidden)render();return}globalSearchTimer=setTimeout(runGlobalSearch,260)})
$('#search').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();clearTimeout(globalSearchTimer);void runGlobalSearch()}if(event.key==='Escape'){closeGlobalSearch();$('#global-search-control').hidden=true;document.documentElement.classList.remove('search-open');$('#home-search').focus({preventScroll:true})}})
$('#global-search-results').addEventListener('click',event=>{
 if(event.target.closest('[data-global-search-close]')){closeGlobalSearch();return}
 if(event.target.closest('[data-global-youtube]')){const query=$('#search').value.trim();window.open('https://www.youtube.com/results?search_query='+encodeURIComponent(query),'_blank','noopener,noreferrer');return}
 const channelButton=event.target.closest('[data-global-channel]');if(channelButton){const query=$('#search').value.trim();const channel=channels.filter(c=>(c.name+' '+c.group).toLocaleLowerCase().includes(query.toLocaleLowerCase()))[Number(channelButton.dataset.globalChannel)];if(channel){closeGlobalSearch();page('电视直播');selectedGroup=channel.group;render();setTimeout(()=>[...document.querySelectorAll('.channel-play')].find(button=>button.dataset.name===channel.name)?.focus(),80)}return}
 const vodButton=event.target.closest('[data-global-vod]');if(vodButton){const item=globalSearchItems[Number(vodButton.dataset.globalVod)];if(item){closeGlobalSearch();page('精选');setTimeout(()=>window.velaOpenVodDetail?.(item),450)}return}
 const operaButton=event.target.closest('[data-global-opera]');if(operaButton){const item=globalSearchOperaItems[Number(operaButton.dataset.globalOpera)];if(item){closeGlobalSearch();page('精选');setTimeout(()=>window.velaOpenVodDetail?.(item),450)}}
})
$('#home-settings').addEventListener('click',()=>{homeSettingsReturnFocus=$('#home-settings');void page('设置').then(()=>requestAnimationFrame(()=>$('#source-settings')?.focus({preventScroll:true})))})
document.addEventListener('keydown',event=>{
 if(currentPage!=='设置'||!['Escape','Backspace','BrowserBack','GoBack'].includes(event.key)||!$('#player-overlay').hidden)return
 if(event.target?.matches('input,textarea,select,[contenteditable="true"]'))return
 event.preventDefault();event.stopImmediatePropagation();void page('首页')
},true)
$('#cloud-view').addEventListener('click',event=>{if(!event.target.closest('#cloud-webdav-toggle'))return;const expanded=$('#cloud-view').classList.toggle('webdav-expanded');$('#cloud-webdav-toggle').setAttribute('aria-expanded',String(expanded));$('#cloud-webdav-toggle').textContent=expanded?'收起 WebDAV 连接':'高级连接方式：WebDAV'})
$('#cloud-add-mount').addEventListener('click',()=>{$('#cloud-unmounted-empty').hidden=true;$('#cloud-layout').hidden=false;$('#cloud-api-url').focus({preventScroll:true})})
$('#live-hotzone').addEventListener('click',openLiveGuide)
document.querySelectorAll('[data-live-quick]').forEach(button=>button.addEventListener('click',()=>{selectedGroup=button.dataset.liveQuick;page('电视直播');openLiveGuide()}))
let liveGuideReturnFocus=null
function openLiveGuide(){const panel=$('#live-guide');if(!panel)return;$('#live-hotzone').tabIndex=-1;if(panel.hidden&&currentPage==='电视直播'){const active=document.activeElement;liveGuideReturnFocus=active&&active!==document.body&&!panel.contains(active)?active:null}panel.hidden=false;panel.classList.add('guide-visible');document.documentElement.classList.toggle('live-guide-over-player',!$('#player-overlay').hidden);$('#choose-other-channel').textContent='收起选台';$('#choose-other-channel').setAttribute('aria-expanded','true');if(currentPage==='电视直播')requestAnimationFrame(()=>{const current=currentPlaybackMeta?.title;const target=current?panel.querySelector('.channel-play[data-name="'+CSS.escape(current)+'"]'):null;(target||panel.querySelector('.channel-play'))?.focus({preventScroll:true})})}
function closeLiveGuide(restoreFocus=true){const panel=$('#live-guide');if(!panel)return;$('#live-hotzone').tabIndex=0;const wasOpen=!panel.hidden;panel.classList.remove('guide-visible');panel.hidden=true;document.documentElement.classList.remove('live-guide-over-player');$('#choose-other-channel').textContent='返回选台';$('#choose-other-channel').setAttribute('aria-expanded','false');if(wasOpen&&restoreFocus&&currentPage==='电视直播')requestAnimationFrame(()=>{const playbackOpen=!$('#player-overlay').hidden;const remembered=liveGuideReturnFocus?.isConnected&&!panel.contains(liveGuideReturnFocus)&&liveGuideReturnFocus.getClientRects().length?liveGuideReturnFocus:null;const target=playbackOpen?$('#choose-other-channel'):(remembered||$('#live-hotzone'));target?.focus?.({preventScroll:true});liveGuideReturnFocus=null})}
let lastDockPointer=null

let lastChromePointer=null
let videoFitMode=normalizeAspectRatioMode(localStorage.getItem('vela-fit-mode'))
function playbackDockHeld(){const dock=$('#live-playback-dock'),menu=$('#route-options');return !!dock&&(dock.matches(':hover')||!!(menu&&!menu.hidden)||(currentPage!=='电视直播'&&dock.contains(document.activeElement)))}
function showPlayerChrome(){document.documentElement.classList.remove('player-chrome-hidden','live-playback-dock-hidden');clearTimeout(chromeIdleTimer);const idleDelay=currentPage==='电视直播'?3000:2500;if(!$('#player-overlay').hidden)chromeIdleTimer=setTimeout(()=>{if(playbackDockHeld()){showPlayerChrome();return}document.documentElement.classList.add('player-chrome-hidden');if(document.documentElement.classList.contains('live-playback'))document.documentElement.classList.add('live-playback-dock-hidden');if(liveDockActive())document.documentElement.classList.add('live-dock-hidden')},idleDelay)}
function adaptMistToVideoFrame(){const video=$('#video');if(!video||video.readyState<2)return;try{const canvas=document.createElement('canvas');canvas.width=24;canvas.height=14;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(video,0,0,24,14);const data=ctx.getImageData(0,0,24,14).data;let luma=0,count=0;for(let i=0;i<data.length;i+=4){luma+=(.2126*data[i]+.7152*data[i+1]+.0722*data[i+2])/255;count++}luma=count?luma/count:.5;document.documentElement.style.setProperty('--vela-live-mist-alpha',luma>.62?'.97':luma<.22?'.82':'.90');document.documentElement.dataset.velaFrameTone=luma>.62?'bright':luma<.22?'dark':'mid'}catch{document.documentElement.style.setProperty('--vela-live-mist-alpha',matchMedia('(prefers-color-scheme: dark)').matches?'.97':'.90');document.documentElement.dataset.velaFrameTone='unreadable'}}
let mistFrameScheduled=false;function scheduleMistAdapt(){if(mistFrameScheduled)return;mistFrameScheduled=true;requestAnimationFrame(()=>{mistFrameScheduled=false;adaptMistToVideoFrame()})}
$('#video').addEventListener('playing',scheduleMistAdapt);$('#video').addEventListener('timeupdate',scheduleMistAdapt);
function hidePlayerChrome(){clearTimeout(chromeIdleTimer);document.documentElement.classList.add('player-chrome-hidden');if(document.documentElement.classList.contains('live-playback'))document.documentElement.classList.add('live-playback-dock-hidden');if(liveDockActive())document.documentElement.classList.add('live-dock-hidden')}
function syncVideoFitControls(){const mode=ASPECT_RATIO_MODES[videoFitMode];for(const id of ['#fit-mode-top','#fit-mode-dock']){const button=$(id);if(button){button.textContent=mode.shortLabel;button.setAttribute('aria-label','当前画面比例：'+mode.label+'；点击切换')}}}
function setVideoFitMode(mode){videoFitMode=normalizeAspectRatioMode(mode);try{localStorage.setItem('vela-fit-mode',videoFitMode)}catch{}applyBrowserAspectRatio($('#video'),videoFitMode);syncVideoFitControls();const setting=$('#default-fit-mode'),playerSetting=$('#playback-aspect-mode');if(setting)setting.value=videoFitMode;if(playerSetting)playerSetting.value=videoFitMode}
function toggleVideoFit(){const index=ASPECT_RATIO_ORDER.indexOf(videoFitMode);setVideoFitMode(ASPECT_RATIO_ORDER[(index+1)%ASPECT_RATIO_ORDER.length])}
const routeSetting=$('#default-route-mode'),fitSetting=$('#default-fit-mode'),decoderSetting=$('#default-decoder-mode'),playbackAspectSetting=$('#playback-aspect-mode')
if(routeSetting){routeSetting.value=autoRoute?'auto':'manual';routeSetting.addEventListener('change',()=>{autoRoute=routeSetting.value==='auto';try{localStorage.setItem('vela-auto-route',autoRoute?'auto':'manual')}catch{}if(!$('#player-overlay').hidden)renderRouteBar()})}
if(fitSetting){fitSetting.value=videoFitMode;fitSetting.addEventListener('change',()=>setVideoFitMode(fitSetting.value))}
if(decoderSetting){decoderSetting.value='auto';decoderSetting.addEventListener('change',()=>{decoderSetting.value='auto'})}
if(playbackAspectSetting){playbackAspectSetting.value=videoFitMode;playbackAspectSetting.addEventListener('change',()=>{setVideoFitMode(playbackAspectSetting.value);showPlayerChrome()})}
for(const id of ['#fit-mode-top','#fit-mode-dock'])$(id).addEventListener('click',event=>{event.stopPropagation();toggleVideoFit();showPlayerChrome()});
let playbackSettingsReturnFocus=null
function openPlaybackSettings(){const panel=$('#playback-settings-panel');if(!panel||$('#player-overlay').hidden)return;playbackSettingsReturnFocus=document.activeElement;panel.hidden=false;showPlayerChrome();$('#playback-aspect-mode').focus({preventScroll:true})}
function closePlaybackSettings(){const panel=$('#playback-settings-panel');if(!panel||panel.hidden)return;panel.hidden=true;const target=playbackSettingsReturnFocus;playbackSettingsReturnFocus=null;if(target?.isConnected)target.focus({preventScroll:true});showPlayerChrome()}
$('#playback-settings-button').addEventListener('click',openPlaybackSettings)
$('#close-playback-settings').addEventListener('click',closePlaybackSettings)
document.addEventListener('keydown',event=>{const panel=$('#playback-settings-panel');if(!panel||panel.hidden)return;if(['Escape','Backspace','BrowserBack'].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();closePlaybackSettings();return}if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter'].includes(event.key)){event.stopImmediatePropagation();showPlayerChrome()}},true)
$('#play-toggle').addEventListener('click',()=>{const video=$('#video');if(video.paused)video.play().catch(()=>{$('#player-message').textContent='浏览器暂未允许播放，请再按一次播放键';$('#live-playback-dock .live-status').textContent='● 等待操作'});else video.pause();showPlayerChrome()});
function syncLiveVolumeUi(){const video=$('#video'),button=$('#live-volume-toggle'),slider=$('#live-volume-slider');if(!button||!slider)return;slider.value=String(Math.round(video.volume*100));button.textContent=video.muted?'🔇':video.volume<=.001?'🔈':'🔊';button.setAttribute('aria-label',video.muted?'取消静音':'静音');button.setAttribute('aria-expanded',String($('#live-playback-dock').classList.contains('volume-expanded')));$('#live-volume-value').textContent=(video.muted?'静音 · ':'')+Math.round(video.volume*100)+'%'}
function showVolumeToast(){const video=$('#video');$('#live-volume-value').textContent=(video.muted?'静音 · ':'音量 ')+Math.round(video.volume*100)+'%';clearTimeout(volumeToastTimer);volumeToastTimer=setTimeout(syncLiveVolumeUi,1100)}
function setLiveVolume(value){const video=$('#video');const next=Math.max(0,Math.min(100,Math.round(Number(value)/5)*5));video.volume=next/100;if(next>0){lastAudibleVolume=next;video.muted=false}liveVolume=next;try{localStorage.setItem('vela-live-volume',String(next));localStorage.setItem('vela-live-muted',video.muted?'1':'0')}catch{}syncLiveVolumeUi();showVolumeToast()}
function toggleLiveMute(){const video=$('#video');if(video.muted||video.volume===0){video.muted=false;if(video.volume===0)video.volume=(lastAudibleVolume||70)/100}else{lastAudibleVolume=Math.max(5,Math.round(video.volume*100));video.muted=true}try{localStorage.setItem('vela-live-muted',video.muted?'1':'0');localStorage.setItem('vela-live-volume',String(Math.round(video.volume*100)))}catch{}syncLiveVolumeUi();showVolumeToast()}
const initialVideo=$('#video');initialVideo.volume=liveVolume/100;initialVideo.muted=localStorage.getItem('vela-live-muted')==='1';syncLiveVolumeUi()
$('#live-volume-toggle').addEventListener('click',()=>{toggleLiveMute();$('#live-playback-dock').classList.add('volume-expanded');$('#live-volume-toggle').setAttribute('aria-expanded','true');showPlayerChrome()})
$('#live-volume-slider').addEventListener('input',event=>{setLiveVolume(event.target.value);$('#live-playback-dock').classList.add('volume-expanded');showPlayerChrome()})
$('#live-volume-slider').addEventListener('change',()=>{syncLiveVolumeUi()})
$('#live-playback-dock').addEventListener('pointerenter',()=>{$('#live-playback-dock').classList.add('volume-hover');clearTimeout(chromeIdleTimer)})
$('#live-playback-dock').addEventListener('pointerleave',()=>{$('#live-playback-dock').classList.remove('volume-hover');$('#live-playback-dock').classList.remove('volume-expanded');showPlayerChrome()})
$('#player-overlay').addEventListener('wheel',event=>{if($('#player-overlay').hidden||!document.documentElement.classList.contains('live-playback'))return;event.preventDefault();setLiveVolume(Math.round($('#video').volume*100)+(event.deltaY<0?5:-5));showPlayerChrome()},{passive:false})
function seekPlayback(delta){const v=$('#video');if(!Number.isFinite(v.duration)||!Number.isFinite(v.currentTime)||v.seekable.length===0)return false;const target=Math.max(0,Math.min(v.duration-.25,v.currentTime+delta));try{v.currentTime=target;$('#player-message').textContent=(delta>0?'快进至 ':'快退至 ')+Math.floor(target)+' 秒';showPlayerChrome();return true}catch{return false}}
document.addEventListener('keydown',event=>{if($('#player-overlay').hidden||event.target?.matches('input,textarea,select,[contenteditable="true"]'))return;const linear=activePlaybackMode==='live'&&currentPage==='电视直播';if(linear&&['ArrowUp','ArrowDown','PageUp','PageDown'].includes(event.key)){event.preventDefault();zapLiveChannel(event.key==='ArrowUp'||event.key==='PageUp'?-1:1);return}if(!linear&&activePlaybackMode!=='live'&&(event.key==='ArrowLeft'||event.key==='ArrowRight')){event.preventDefault();seekPlayback(event.key==='ArrowRight'?10:-10);return}if(event.key==='m'||event.key==='M'){event.preventDefault();toggleLiveMute();showPlayerChrome();return}if(['+','=','Add','NumpadAdd'].includes(event.key)||event.code==='NumpadAdd'){event.preventDefault();setLiveVolume(Math.round($('#video').volume*100)+5);showPlayerChrome();return}if(['-','_','Subtract','NumpadSubtract'].includes(event.key)||event.code==='NumpadSubtract'){event.preventDefault();setLiveVolume(Math.round($('#video').volume*100)-5);showPlayerChrome();return}if(event.key==='Menu'||event.key==='ContextMenu'){event.preventDefault();showPlayerChrome();if(linear)openLiveGuide()}});
// Hardware AudioVolumeUp/Down/Mute keys intentionally pass through to the operating system.

$('#video').addEventListener('play',()=>{$('#play-toggle').textContent='Ⅱ 暂停';$('#play-toggle').setAttribute('aria-label','暂停播放')});
$('#video').addEventListener('pause',()=>{$('#play-toggle').textContent='▶ 播放';$('#play-toggle').setAttribute('aria-label','继续播放')});
$('#live-playback-dock').addEventListener('pointerenter',()=>clearTimeout(chromeIdleTimer));
$('#live-playback-dock').addEventListener('pointerleave',()=>showPlayerChrome());
$('#live-playback-dock').addEventListener('focusin',()=>clearTimeout(chromeIdleTimer));
$('#live-playback-dock').addEventListener('focusout',event=>{if(!event.relatedTarget?.closest('#live-playback-dock'))showPlayerChrome()});
$('#player-overlay').addEventListener('pointermove',event=>{const p={x:event.clientX,y:event.clientY};if(!lastChromePointer){lastChromePointer=p;showPlayerChrome();return}const dx=p.x-lastChromePointer.x,dy=p.y-lastChromePointer.y;if(dx*dx+dy*dy>=64){lastChromePointer=p;showPlayerChrome()}},{passive:true});
let touchStartPoint=null;$('#player-overlay').addEventListener('pointerdown',event=>{showPlayerChrome();if(event.pointerType==='touch')touchStartPoint={x:event.clientX,y:event.clientY}},{passive:true});$('#player-overlay').addEventListener('pointerup',event=>{if(!touchStartPoint||event.pointerType!=='touch')return;const dx=event.clientX-touchStartPoint.x,dy=event.clientY-touchStartPoint.y;touchStartPoint=null;if(Math.abs(dx)<48||Math.abs(dx)<Math.abs(dy)*1.25)return;if(activePlaybackMode==='live'){if(dx>0)openLiveGuide();return}seekPlayback(dx<0?15:-15)},{passive:true});
document.addEventListener('keydown',event=>{if($('#player-overlay').hidden||['Escape','Backspace','BrowserBack'].includes(event.key))return;if(currentPage==='电视直播'&&document.documentElement.classList.contains('live-playback')&&['ArrowUp','ArrowDown','PageUp','PageDown'].includes(event.key))return;showPlayerChrome()});
function liveDockActive(){return currentPage==='电视直播'}
function hideLiveDock(){document.documentElement.classList.add('live-dock-hidden')}
function armLiveDockTimer(){clearTimeout(chromeIdleTimer)}
function showLiveDock(){if(!liveDockActive()||(currentPage==='电视直播'&&!$('#player-overlay').hidden))return;document.documentElement.classList.remove('live-dock-hidden');armLiveDockTimer()}
function startLiveDock(){if(!liveDockActive())return;document.documentElement.classList.add('live-dock-active');document.documentElement.classList.remove('live-dock-hidden');showLiveDock()}
function stopLiveDock(){clearTimeout(chromeIdleTimer);document.documentElement.classList.remove('live-dock-active','live-dock-hidden');lastDockPointer=null}
function resetLiveDockTimer(){if(liveDockActive())showLiveDock()}
document.addEventListener('pointermove',event=>{if(!$('#player-overlay').hidden&&document.documentElement.classList.contains('live-playback')&&event.clientX<=28){openLiveGuide();showPlayerChrome()}if(!liveDockActive())return;const point={x:event.clientX,y:event.clientY};if(!lastDockPointer){lastDockPointer=point;return}const dx=point.x-lastDockPointer.x,dy=point.y-lastDockPointer.y;if(dx*dx+dy*dy>=64){lastDockPointer=point;if(!$('#player-overlay').hidden)showPlayerChrome();else resetLiveDockTimer()}},{passive:true});
document.addEventListener('pointerdown',()=>{if(liveDockActive()){if(!$('#player-overlay').hidden)showPlayerChrome();else resetLiveDockTimer()}},{passive:true});
document.addEventListener('keydown',event=>{if(liveDockActive()&&!['Escape','Backspace','BrowserBack'].includes(event.key))resetLiveDockTimer()});
$('#floating-dock').addEventListener('focusin',()=>{if(liveDockActive())resetLiveDockTimer()});
$('#floating-dock').addEventListener('focusout',event=>{if(!event.relatedTarget?.closest('#floating-dock')&&liveDockActive())armLiveDockTimer()});
$('#live-view').addEventListener('pointermove',event=>{if(event.clientX<=window.innerWidth*.12)openLiveGuide()})
$('#choose-channel').addEventListener('click',openLiveGuide)

function readLiveSourceSettings(){
 try{
  const custom=JSON.parse(localStorage.getItem('vela-live-sources')||'[]')
  const overrides=JSON.parse(localStorage.getItem('vela-live-overrides')||'{}')
  return {custom:Array.isArray(custom)?custom.filter(x=>x&&/^https?:\/\//i.test(x.url||'')):[],overrides:overrides&&typeof overrides==='object'?overrides:{}}
 }catch{return {custom:[],overrides:{}}}
}
function getLiveSourceUrls(){
 const {custom,overrides}=readLiveSourceSettings()
 return buildLiveSourceUrls({liveOverride:overrides.live,sportsOverride:overrides.sports,customSources:custom})
}
function openSourceManager(){
 const {custom,overrides}=readLiveSourceSettings()
 const list=['出厂直播主源：'+(overrides.live||LIVE_URL),...(overrides.live&&overrides.live!==LIVE_FALLBACK_URL?['出厂直播补充源：'+LIVE_FALLBACK_URL]:[]),'出厂体育赛事源：'+(overrides.sports||SPORTS_URL),
  ...custom.map(x=>(x.kind==='sports'?'自定义体育':'自定义直播')+'：'+(x.name||x.url)+' · '+x.url)]
 const action=prompt('VELA 源管理\n'+list.join('\n')+'\n\n1 添加直播 M3U\n2 添加体育 M3U\n3 覆盖直播总源\n4 覆盖体育赛事源\n5 恢复两个出厂地址\n6 打开影视源管理\n输入操作编号：')
 if(action==='1'||action==='2'){
  const name=prompt('源名称','我的'+(action==='2'?'体育源':'直播源'));if(name===null)return
  const url=prompt('输入 M3U 地址（HTTP/HTTPS）');if(url===null)return
  try{const parsed=new URL(url.trim());if(!['http:','https:'].includes(parsed.protocol))throw new Error('只接受 HTTP(S)')
   const next=[...custom.filter(x=>x.url!==parsed.href),{name:name.trim()||parsed.hostname,url:parsed.href,kind:action==='2'?'sports':'live'}]
   localStorage.setItem('vela-live-sources',JSON.stringify(next));loadedFeedMode=null;loadLive(true)
  }catch(error){alert('添加失败：'+error.message)}
 }else if(action==='3'||action==='4'){
  const key=action==='3'?'live':'sports',fallback=key==='live'?LIVE_URL:SPORTS_URL
  const url=prompt('输入新的 M3U 地址；留空恢复出厂地址',overrides[key]||fallback);if(url===null)return
  const next={...overrides}
  if(!url.trim())delete next[key]
  else{try{const parsed=new URL(url.trim());if(!['http:','https:'].includes(parsed.protocol))throw new Error('只接受 HTTP(S)');next[key]=parsed.href}catch(error){alert('地址无效：'+error.message);return}}
  localStorage.setItem('vela-live-overrides',JSON.stringify(next));loadedFeedMode=null;loadLive(true)
 }else if(action==='5'){
  if(confirm('恢复出厂直播与体育地址？自定义源会保留。')){localStorage.removeItem('vela-live-overrides');loadedFeedMode=null;loadLive(true)}
 }else if(action==='6'){
  page('电影');document.querySelector('#catalog-content')?.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>document.querySelector('#cms-add')?.focus(),250)
 }
}
$('#source-settings').addEventListener('click',openSourceManager)
const YOUTUBE_CATEGORY_IDS={'热门精选':'popular','经典影视':'classic','纪录片':'documentary','音乐现场':'music'}
let youtubeCurrentQuery=''
let youtubeCurrentCategory='热门精选'
let youtubeNextPageToken=''
let youtubeRequestController=null
function openYouTubeSearch(query){
 const value=String(query||$('#youtube-keyword').value||'').trim()
 if(!value){$('#youtube-status').textContent='请输入频道或视频关键词。';return}
 $('#youtube-keyword').value=value
 window.open('https://www.youtube.com/results?search_query='+encodeURIComponent(value),'_blank','noopener,noreferrer')
 $('#youtube-status').textContent='已打开 YouTube 官方搜索网页。'
}
function renderYouTubeCards(items,append=false){
 const results=$('#youtube-results')
 const markup=items.length?items.map(item=>'<button type="button" class="youtube-result-card" data-youtube-video="'+escapeHtml(item.videoId)+'" data-youtube-url="'+escapeHtml(item.officialUrl)+'" data-youtube-title="'+escapeHtml(item.title)+'">'+(item.thumbnail?'<img loading="lazy" src="'+escapeHtml(item.thumbnail)+'" alt="">':'')+'<b>'+escapeHtml(item.title)+'</b><small>'+escapeHtml(item.channelName)+'</small><span class="youtube-duration">'+escapeHtml(item.duration||'时长未知')+'</span></button>').join(''):'<p class="global-search-empty">当前分类暂时没有可展示的公开视频。</p>'
 if(append){const empty=results.querySelector('.global-search-empty');if(empty)empty.remove();results.insertAdjacentHTML('beforeend',markup)}else results.innerHTML=markup
}
async function searchYouTubePublic(query,pageToken=''){
 const value=String(query??$('#youtube-keyword').value??'').trim()
 if(value)youtubeCurrentQuery=value
 else if(!youtubeCurrentCategory){$('#youtube-status').textContent='请输入频道或视频关键词。';return}
 const status=$('#youtube-status'),results=$('#youtube-results'),more=$('#youtube-load-more')
 if(youtubeRequestController)youtubeRequestController.abort()
 const controller=new AbortController();youtubeRequestController=controller
 const timeout=setTimeout(()=>controller.abort(),12000)
 if(!pageToken){youtubeNextPageToken='';more.hidden=true;results.innerHTML='<p class="youtube-loading">正在加载公开内容…</p>'}
 status.textContent=pageToken?'正在读取下一页公开视频…':'正在读取 YouTube 公开目录…'
 try{
  const params=new URLSearchParams()
  if(value)params.set('q',value)
  else params.set('category',YOUTUBE_CATEGORY_IDS[youtubeCurrentCategory]||'popular')
  if(pageToken)params.set('pageToken',pageToken)
  let response,payload
  if(window.velaWindow?.youtubePublicSearch){const result=await window.velaWindow.youtubePublicSearch({q:params.get('q')||'',category:params.get('category')||'',pageToken:params.get('pageToken')||''});response={ok:result.ok,status:result.status};payload=result.data}
  else{response=await fetch('/youtube/public/search?'+params.toString(),{headers:{Accept:'application/json'},credentials:'omit',cache:'no-store',signal:controller.signal});payload=await response.json().catch(()=>null)}
  if(!response.ok){
   const code=payload?.error?.code||'upstreamError'
   const messages={notConfigured:'YouTube 服务尚未完成 Worker 密钥配置，请稍后再试或直接打开 YouTube 官方搜索。',quotaExceeded:'YouTube 今日公开目录配额已用完，请稍后再试或打开官方搜索。',keyInvalid:'YouTube 服务密钥暂不可用，请联系维护者检查 Worker 配置。',networkUnavailable:'当前网络无法连接 YouTube 目录服务，可重试或打开官方搜索。',metadataUnavailable:'YouTube 视频资料暂时无法读取，可重试或打开官方播放页。',invalidCategory:'YouTube 分类暂时不可用，请重新选择分类。'}
   throw new Error(messages[code]||'YouTube 目录暂时不可用（HTTP '+response.status+'）。')
  }
  const items=Array.isArray(payload?.items)?payload.items:[]
  renderYouTubeCards(items,!!pageToken)
  youtubeNextPageToken=String(payload?.nextPageToken||'')
  more.hidden=!youtubeNextPageToken
  status.textContent='已载入 '+$('#youtube-results').querySelectorAll('.youtube-result-card').length+' 条公开视频。播放由 YouTube 官方播放器处理。'
 }catch(error){
  if(!pageToken)results.innerHTML='<p class="youtube-error">'+(error.name==='AbortError'?'YouTube 请求超时或已取消。':escapeHtml((error.message==='Failed to fetch'?'当前设备暂时无法连接公开视频目录，可直接打开 YouTube 官方搜索。':error.message)||'暂时无法连接公开视频目录。'))+' 请重试，或打开 YouTube 官方页面。</p>'
  status.textContent=(error.name==='AbortError'?'YouTube 请求超时或已取消。':escapeHtml((error.message==='Failed to fetch'?'当前设备暂时无法连接公开视频目录，可直接打开 YouTube 官方搜索。':error.message)||'网络连接失败。'))+' 已停止加载；可重试或打开官方页面。'
 }finally{clearTimeout(timeout);if(youtubeRequestController===controller)youtubeRequestController=null}
}
function playYouTubeOfficial(videoId,officialUrl,title){
 const panel=$('#youtube-player-panel'),frame=$('#youtube-official-player')
 $('#youtube-playing-title').textContent=title||'YouTube 官方播放器'
 $('#youtube-open-official').href=officialUrl||('https://www.youtube.com/watch?v='+encodeURIComponent(videoId))
 frame.src='https://www.youtube.com/embed/'+encodeURIComponent(videoId)+'?autoplay=1&playsinline=1&cc_load_policy=1'
 panel.hidden=false
 panel.scrollIntoView({behavior:'smooth',block:'nearest'})
}
$('#youtube-search-button').addEventListener('click',()=>{youtubeCurrentQuery=$('#youtube-keyword').value.trim();youtubeCurrentCategory=null;void searchYouTubePublic(youtubeCurrentQuery)})
$('#youtube-keyword').addEventListener('keydown',event=>{if(event.key==='Enter'){youtubeCurrentQuery=$('#youtube-keyword').value.trim();youtubeCurrentCategory=null;void searchYouTubePublic(youtubeCurrentQuery)}})
$('#youtube-load-more').addEventListener('click',()=>{if(youtubeNextPageToken)void searchYouTubePublic(youtubeCurrentQuery,youtubeNextPageToken)})
document.querySelectorAll('[data-youtube-category]').forEach(button=>button.addEventListener('click',()=>{
 const category=button.dataset.youtubeCategory
 document.querySelectorAll('[data-youtube-category]').forEach(item=>item.classList.toggle('active',item===button))
 youtubeCurrentCategory=category
 youtubeCurrentQuery=''
 youtubeNextPageToken=''
 $('#youtube-keyword').value=''
 $('#youtube-status').textContent='已选择“'+category+'”；点击“搜索公开内容”后开始检索。'
}))
$('#youtube-results').addEventListener('click',event=>{
 const card=event.target.closest('[data-youtube-video]')
 if(card)playYouTubeOfficial(card.dataset.youtubeVideo,card.dataset.youtubeUrl,card.dataset.youtubeTitle)
})
$('#youtube-player-close').addEventListener('click',()=>{
 $('#youtube-official-player').src='about:blank'
 $('#youtube-player-panel').hidden=true
})
$('#youtube-official-fallback').addEventListener('click',()=>openYouTubeSearch($('#youtube-official-fallback').dataset.searchQuery||''))
$('#youtube-open-official').addEventListener('click',event=>{
 const url=event.currentTarget.href
 if(!url||url==='#')return
})
document.querySelectorAll('[data-youtube-query]').forEach(button=>button.addEventListener('click',()=>{page('YouTube');$('#youtube-keyword').value=button.dataset.youtubeQuery;void searchYouTubePublic()}))
let openListClient=null,openListMount='';let openListCurrent='';let webDavSessionToken='',webDavRootUrl='',webDavCurrentUrl='';
function renderWebDavListing(xml,baseUrl){
 const list=$('#cloud-list'),doc=new DOMParser().parseFromString(xml,'application/xml')
 if(doc.querySelector('parsererror'))throw new Error('服务器返回的 WebDAV XML 无法解析')
 const responses=[...doc.getElementsByTagNameNS('DAV:','response')].slice(1)
 const root=new URL(webDavRootUrl),current=new URL(baseUrl),rows=[]
 if(current.pathname.replace(/\/$/,'')!==root.pathname.replace(/\/$/,'')){
  rows.push('<button class="cloud-entry" data-webdav-parent="1"><b>⬆️ 返回上一级</b><small>上级目录</small></button>')
 }
 for(const entry of responses){
  const href=entry.getElementsByTagNameNS('DAV:','href')[0]?.textContent||''
  if(!href)continue
  const target=new URL(href,baseUrl)
  const name=entry.getElementsByTagNameNS('DAV:','displayname')[0]?.textContent||decodeURIComponent(target.pathname.split('/').filter(Boolean).pop()||'未命名')
  const isDirectory=entry.getElementsByTagNameNS('DAV:','collection').length>0
  const size=Number(entry.getElementsByTagNameNS('DAV:','getcontentlength')[0]?.textContent||0)
  const detail=isDirectory?'目录':size>0?Math.round(size/1048576)+' MB':'文件'
  const url=escapeHtml(target.href),safeName=escapeHtml(name)
  if(isDirectory||/\.(mp4|m4v|mkv|mov|avi|ts|m2ts|mpg|mpeg|webm|m3u8|mpd|mp3|flac|m4a|aac)(?:$|\?)/i.test(target.href)){
   rows.push('<button class="cloud-entry" data-webdav-url="'+url+'" data-webdav-dir="'+(isDirectory?'1':'0')+'"><b>'+(isDirectory?'📁 ':'🎬 ')+safeName+'</b><small>'+detail+'</small></button>')
  }else{
   rows.push('<div class="cloud-entry"><b>📄 '+safeName+'</b><small>'+detail+'</small></div>')
  }
 }
 list.innerHTML=rows.join('')||'<p class="catalog-empty">已连接，但当前目录没有可列出的子项目。</p>'
}
async function loadWebDavDirectory(url){
 const result=await window.velaWindow.webDavList({token:webDavSessionToken,url})
 webDavCurrentUrl=result.url||url
 renderWebDavListing(result.xml,webDavCurrentUrl)
}

$('#cloud-api-connect').addEventListener('click',async()=>{const status=$('#cloud-api-status'),list=$('#cloud-api-list');try{const baseUrl=$('#cloud-api-url').value.trim(),token=$('#cloud-api-token').value.trim(),mount=$('#cloud-mount-path').value.trim();if(!mount)throw new Error('请填写准确的 OpenList 存储挂载路径');const {OpenListClient}=await import('./openlist-client.js');openListClient=new OpenListClient({baseUrl,token});$('#cloud-api-token').value='';openListMount=mount;openListCurrent=mount;const data=await openListClient.list(mount);$('#cloud-unmounted-empty').hidden=true;$('#cloud-layout').hidden=false;status.textContent='OpenList 已连接 · '+(data?.provider||'存储')+' · '+(data?.total??(data?.content||[]).length)+' 项';renderOpenListItems(data?.content||[])}catch(error){openListClient=null;status.textContent='OpenList 连接失败：'+error.message}})
function renderOpenListItems(items){const list=$('#cloud-api-list');list.innerHTML=items.map(item=>{const name=escapeHtml(item.name||'未命名'),path=openListCurrent.replace(/\/+$/,'')+'/'+String(item.name||'').replace(/\//g,'');return '<button class="cloud-entry" data-openlist-path="'+escapeHtml(path)+'" data-openlist-dir="'+(item.is_dir?'1':'0')+'"><b>'+(item.is_dir?'📁':'🎬')+' '+name+'</b><small>'+(item.is_dir?'目录':Math.round((Number(item.size)||0)/1048576)+' MB')+'</small></button>'}).join('')||'<p class="catalog-empty">此目录暂无内容。</p>'}
$('#cloud-api-list').addEventListener('click',async event=>{const card=event.target.closest('[data-openlist-path]');if(!card||!openListClient)return;const path=card.dataset.openlistPath;try{if(card.dataset.openlistDir==='1'){openListCurrent=path;const data=await openListClient.list(path);$('#cloud-api-status').textContent='目录：'+path;renderOpenListItems(data?.content||[])}else{const detail=await openListClient.get(path);const url=detail?.raw_url;if(!url)throw new Error('OpenList 未返回可播放直链');window.dispatchEvent(new CustomEvent('vela:play-vod',{detail:{url,title:detail.name||path,mode:'vod',returnTo:cloudReturnTo}}));}}catch(error){$('#cloud-api-status').textContent='读取失败：'+error.message}})
$('#cloud-transfer').addEventListener('click',async()=>{const share=$('#cloud-share-url').value.trim(),status=$('#cloud-api-status');if(!openListClient||!openListMount){status.textContent='请先连接 OpenList 并选择挂载路径。';return}try{const {detectCloudProvider}=await import('./openlist-client.js');const provider=detectCloudProvider(share);if(provider){const result=await openListClient.enqueueDirectTransfer(openListMount,share);status.textContent='已识别 '+provider+' 网盘分享链接；'+result.reason+' 请使用该网盘已授权的 OpenList 驱动/分享导入流程，未伪报转存成功。';return}const result=await openListClient.enqueueDirectTransfer(openListMount,share);status.textContent=result.status==='queued'?'已提交直链离线下载任务到 '+result.cachePath:'转存未完成。'}catch(error){status.textContent='转存失败：'+error.message}})
$('#cloud-connect-button').addEventListener('click',async()=>{
 const url=$('#cloud-url').value.trim(),status=$('#cloud-status'),remember=$('#cloud-remember-credentials').checked
 let user=$('#cloud-user').value,password=$('#cloud-password').value,credentialNotice=''
 try{
  if(!window.velaWindow?.webDavConnect)throw new Error('当前桌面端未启用本机 WebDAV 连接服务')
  if(!url)throw new Error('请填写 NAS 局域网地址')
  if((!user||!password)&&window.velaWindow.webDavCredentialLoad){
   const saved=await window.velaWindow.webDavCredentialLoad({url})
   if(saved.found){if(!user)user=saved.username;if(!password)password=saved.password}
   if(saved.invalidated)credentialNotice='本机 DPAPI 解密失败，失效授权已清除；请重新输入账号密码。'
  }
  if(!user||!password)throw new Error(credentialNotice||'请填写 NAS 用户名和密码')
  status.textContent='正在通过本机安全通道验证 NAS 局域网连接…'
  if(webDavSessionToken)await window.velaWindow.webDavClose({token:webDavSessionToken}).catch(()=>{})
  const result=await window.velaWindow.webDavConnect({url,username:user,password})
  webDavSessionToken=result.token;webDavRootUrl=result.url;webDavCurrentUrl=result.url
  let stored=false
  try{
   const saveResult=await window.velaWindow.webDavCredentialSave({url,username:user,password,remember})
   stored=saveResult.saved===true
  }catch(saveError){credentialNotice='连接已建立，但本机 DPAPI 保存失败：'+saveError.message}
  $('#cloud-user').value='';$('#cloud-password').value=''
  $('#cloud-unmounted-empty').hidden=true;$('#cloud-layout').hidden=false
  renderWebDavListing(result.xml,webDavCurrentUrl)
  status.textContent='WebDAV 已连接 · '+($('#cloud-list').querySelectorAll('[data-webdav-url]').length)+' 项。'+(stored?'凭据已按 NAS 地址使用 Windows 当前用户 DPAPI 加密保存。':'凭据仅保留在本次运行会话中。')+(credentialNotice?' '+credentialNotice:'')
 }catch(error){status.textContent='连接失败：'+error.message}
})
$('#cloud-clear-credentials').addEventListener('click',async()=>{
 const url=$('#cloud-url').value.trim(),status=$('#cloud-status')
 try{
  if(!url)throw new Error('请先填写需要清除授权的 NAS 地址')
  if(webDavSessionToken){await window.velaWindow.webDavClose({token:webDavSessionToken}).catch(()=>{});webDavSessionToken=''}
  const result=await window.velaWindow.webDavCredentialClear({url})
  webDavRootUrl='';webDavCurrentUrl='';$('#cloud-list').innerHTML=''
  $('#cloud-user').value='';$('#cloud-password').value='';$('#cloud-remember-credentials').checked=false
  status.textContent=result.cleared?'已清除该 NAS 地址的 DPAPI 授权及当前连接。':'该 NAS 地址没有已保存的授权；当前连接已关闭。'
 }catch(error){status.textContent='清除授权失败：'+error.message}
})
$('#cloud-list').addEventListener('click',async event=>{
 const parent=event.target.closest('[data-webdav-parent]')
 const card=event.target.closest('[data-webdav-url]')
 if(!webDavSessionToken||(!parent&&!card))return
 const status=$('#cloud-status')
 try{
  if(parent){
   const target=new URL('../',webDavCurrentUrl)
   await loadWebDavDirectory(target.href)
   status.textContent='目录：'+webDavCurrentUrl
   return
  }
  const target=card.dataset.webdavUrl
  if(card.dataset.webdavDir==='1'){
   await loadWebDavDirectory(target)
   status.textContent='目录：'+webDavCurrentUrl
  }else{
   status.textContent='正在建立本机直连播放通道…'
   const result=await window.velaWindow.webDavPlay({token:webDavSessionToken,url:target})
   const title=card.querySelector('b')?.textContent?.replace(/^🎬\s*/,'')||'NAS 视频'
   window.dispatchEvent(new CustomEvent('vela:play-vod',{detail:{url:result.url,title,mode:'vod',source:'本机 WebDAV'}}))
   status.textContent='已通过本机局域网代理开始播放。'
  }
 }catch(error){status.textContent='WebDAV 操作失败：'+error.message}
})
window.addEventListener('beforeunload',()=>{if(webDavSessionToken&&window.velaWindow?.webDavClose)void window.velaWindow.webDavClose({token:webDavSessionToken})})
$('#go-live').addEventListener('click',()=>{const first=$('#home-featured [data-home-vod]');if(first)first.click();else page('精选')})
function renderHomeCategoryThumbs(items,featured){
 const buttons=[...document.querySelectorAll('#home-view .home-discovery-grid [data-home-category]')];
 const excluded=new Set((featured||[]).map(item=>String(item?.poster||'')));
 const used=new Set();
 for(const button of buttons){
  const kind=button.dataset.homeCategory;
  const candidate=(items||[]).filter(item=>item?.kind===kind&&item.poster&&Array.isArray(item.episodes)&&item.episodes.some(ep=>/^https?:\/\//i.test(String(ep?.url||'')))&&!excluded.has(String(item.poster))&&!used.has(String(item.poster))).sort((a,b)=>(Number(b.popularity)||0)-(Number(a.popularity)||0))[0];
  button.querySelector('.home-category-art')?.remove();
  if(!candidate)continue;
  used.add(String(candidate.poster));
  const img=document.createElement('img');img.className='home-category-art';img.alt='';img.loading='lazy';img.decoding='async';img.src=candidate.poster;
  button.prepend(img);
 }
}
async function loadHomeFeaturedShelf(){
 const root=$('#home-featured');if(!root||homeFeaturedLoadPromise)return homeFeaturedLoadPromise
 homeFeaturedLoadPromise=(async()=>{try{
  const vodModule=await import('./vod-catalog.js')
  await syncExternalProxyAllowlist(vodModule)
  const {loadHomeFeatured,selectHomeFeatured}=await import('./home-featured.js')
  const selectLivingRoomFeatured=items=>selectHomeFeatured((items||[]).filter(item=>{
   const title=String(item?.title||'')
   const unsuitable=/中国梦·我的梦|年度盛典|提姆[·・ ]?迪伦|Tim Dillon|我是你的妈|脱口秀|stand[ -]?up|几近成年/i.test(title)
   const playable=Array.isArray(item?.episodes)&&item.episodes.some(episode=>/^https?:\/\//i.test(String(episode?.url||'')))
   return !unsuitable&&playable&&!!item?.poster
  }),5)
  const items=await loadHomeFeatured({onUpdate:partial=>{
   if(currentPage!=='首页'||!partial.length)return
   homeFeaturedCatalogItems=partial.slice()
   homeFeaturedItems=selectLivingRoomFeatured(partial)
   renderHomeCategoryThumbs(homeFeaturedCatalogItems,homeFeaturedItems)
   renderHomeResumeShelf()
   root.innerHTML=homeFeaturedItems.map((item,index)=>'<button type="button" class="home-feature-card" data-home-vod="'+index+'" aria-label="查看影片详情 '+escapeHtml(item.title)+'"><span class="home-feature-art" data-poster-state="pending"><img data-vela-original-src="'+escapeHtml(item.posterOriginalSrc||item.poster)+'" src="'+escapeHtml(item.poster)+'" alt="" loading="eager" decoding="async"></span><span class="home-feature-copy"><small>'+escapeHtml(item.kind)+(item.year?' · '+escapeHtml(item.year):'')+'</small><b>'+escapeHtml(item.title)+'</b><em>查看详情</em></span></button>').join('')
  }})
  if(currentPage!=='首页')return
  homeFeaturedCatalogItems=items.slice()
  homeFeaturedItems=selectLivingRoomFeatured(items)
  renderHomeCategoryThumbs(homeFeaturedCatalogItems,homeFeaturedItems)
  renderHomeResumeShelf()
  root.innerHTML=homeFeaturedItems.length?homeFeaturedItems.map((item,index)=>'<button type="button" class="home-feature-card" data-home-vod="'+index+'" aria-label="查看影片详情 '+escapeHtml(item.title)+'"><span class="home-feature-art" data-poster-state="pending"><img data-vela-original-src="'+escapeHtml(item.posterOriginalSrc||item.poster)+'" src="'+escapeHtml(item.poster)+'" alt="" loading="eager" decoding="async"></span><span class="home-feature-copy"><small>'+escapeHtml(item.kind)+(item.year?' · '+escapeHtml(item.year):'')+'</small><b>'+escapeHtml(item.title)+'</b><em>查看详情</em></span></button>').join(''):'<div class="home-featured-empty"><b>热门影视正在准备中</b><span>网络恢复后自动显示真实海报</span></div>'
  root.classList.remove('has-posters','no-posters');root.classList.add('is-settling')
  const backdrop=root.closest('#home-view')?.querySelector('.home-atmosphere-image')
  const syncAtmosphere=()=>{
   if(!backdrop)return
   const low=document.documentElement.classList.contains('vela-low-effects')
   if(low){backdrop.removeAttribute('src');backdrop.hidden=true;return}
   const first=[...root.querySelectorAll('.home-feature-art[data-poster-state=loaded]')][0]
   if(first?.dataset.posterUrl){backdrop.hidden=false;if(backdrop.src!==first.dataset.posterUrl)backdrop.src=first.dataset.posterUrl}
  }
  root.addEventListener('focusin',event=>{
   const card=event.target.closest('.home-feature-card');if(!card)return
   const image=card.querySelector('.home-feature-art img'),backdrop=root.closest('#home-view')?.querySelector('.home-atmosphere-image')
   if(!image||!backdrop||document.documentElement.classList.contains('vela-low-effects')||document.documentElement.classList.contains('vela-user-low-motion'))return
   const source=image.currentSrc||image.src;if(source&&backdrop.src!==source){backdrop.hidden=false;backdrop.src=source}
  })
  const posterTimers=new WeakMap()
  const settlePoster=(img,failed=false)=>{
   const timer=posterTimers.get(img);if(timer)clearTimeout(timer)
   const art=img.closest('.home-feature-art');if(!art)return
   art.dataset.posterUrl=img.currentSrc||img.src
   if(failed||!img.naturalWidth||!img.naturalHeight){art.classList.add('poster-failed');art.dataset.posterState='fallback';img.remove()}
   else{art.dataset.posterState='loaded';art.dataset.naturalWidth=String(img.naturalWidth);art.dataset.naturalHeight=String(img.naturalHeight);img.style.objectFit='contain';img.style.objectPosition='center'}
   const arts=[...root.querySelectorAll('.home-feature-art')]
   if(arts.length===5&&arts.every(node=>['loaded','fallback'].includes(node.dataset.posterState))){
    const loaded=arts.filter(node=>node.dataset.posterState==='loaded').length
    root.classList.toggle('has-posters',loaded>=3);root.classList.toggle('no-posters',loaded<3);root.classList.remove('is-settling')
    const homeView=root.closest('#home-view');homeView?.classList.toggle('has-posters',loaded>=3);homeView?.classList.toggle('no-posters',loaded<3)
    syncAtmosphere()
   }
  }
  window.__velaHomeAtmosphereObserver?.disconnect?.()
  window.__velaHomeAtmosphereObserver=new MutationObserver(syncAtmosphere)
  window.__velaHomeAtmosphereObserver.observe(document.documentElement,{attributes:true,attributeFilter:['class']})
  root.querySelectorAll('.home-feature-art img').forEach(img=>{
   img.addEventListener('load',()=>settlePoster(img),{once:true})
   img.addEventListener('error',()=>settlePoster(img,true),{once:true})
   posterTimers.set(img,setTimeout(()=>settlePoster(img,true),10000))
   if(img.complete)Promise.resolve().then(()=>settlePoster(img,!img.naturalWidth||!img.naturalHeight))
  })
 }catch(error){root.innerHTML='<div class="home-featured-empty"><b>热门影视暂不可用</b><span>可继续使用直播与影视点播</span></div>';console.warn('[VELA] Home featured posters unavailable',error)}finally{homeFeaturedLoadPromise=null}})();return homeFeaturedLoadPromise
}
$('#home-featured').addEventListener('click',event=>{const card=event.target.closest('[data-home-vod]');if(!card)return;const item=homeFeaturedItems[Number(card.dataset.homeVod)];if(!item)return;window.velaVodDetailOriginPage='首页';window.velaVodDetailReturnFocus=card;window.velaPendingVodDetail=item;page('精选')})
$('#home-featured').addEventListener('keydown',event=>{if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;const cards=[...$('#home-featured').querySelectorAll('.home-feature-card')];const current=cards.indexOf(document.activeElement);if(current<0)return;event.preventDefault();event.stopImmediatePropagation();const next=Math.max(0,Math.min(cards.length-1,current+(event.key==='ArrowRight'?1:-1)));cards[next]?.focus()})
void loadHomeFeaturedShelf()
function render(){
 const all=groups
  const filtered=channels.filter(c=>c.group===selectedGroup&&(!$('#search').value||c.name.toLowerCase().includes($('#search').value.toLowerCase())))
  const list=selectedGroup==='赛事'?sortLiveChannels(filtered,'赛事'):filtered.sort((a,b)=>compareChannelNames(a.name,b.name))
 $('#group-list').innerHTML=groups.map(g=>'<button class="group-button vela-live-cat-item '+(selectedGroup===g[0]?'selected vela-live-cat-active':'')+'" data-group="'+g[0]+'">'+g[1]+'</button>').join('')
 document.querySelectorAll('[data-group]').forEach(b=>b.addEventListener('click',()=>{selectedGroup=b.dataset.group;render()}))
 $('#group-title').textContent=(all.find(g=>g[0]===selectedGroup)||all[0])[1];$('#channel-count').textContent=list.length+' 个频道'
 $('#channel-grid').innerHTML=list.length?list.map(c=>{const program=liveEpgProgram(c);const resolvedLogo=resolveChannelLogo(c.name,selectedGroup);const sportIcon=selectedGroup==='赛事'&&resolvedLogo.includes('/icons/sport-');const logo=sportIcon?resolvedLogo:(c.logo||resolvedLogo);const logoFallback=sportIcon?'':(c.logo&&resolvedLogo?resolvedLogo:'');const isPlaying=!!(playbackMarkerState&&!$('#player-overlay').hidden&&activePlaybackMode==='live'&&currentPlaybackMeta?.title===c.name);return '<li class="channel-card vela-live-channel-row'+(isPlaying?' is-playing is-playing-'+playbackMarkerState:'')+'"'+(isPlaying?' data-playback-state="'+playbackMarkerState+'" aria-label="'+escapeHtml(c.name)+(playbackMarkerState==='playing'?'，正在播放':'，已选定，正在加载')+'"':'')+'><button class="channel-play" data-name="'+escapeHtml(c.name)+'" data-routes="'+encodeURIComponent(JSON.stringify(c.routes))+'"><span class="channel-logo"><span class="logo-fallback">'+escapeHtml(channelMark(c.name))+'</span>'+(logo?'<img data-logo-src="'+escapeHtml(logo)+'" data-logo-fallback="'+escapeHtml(logoFallback)+'" alt="" loading="eager" decoding="async" fetchpriority="high">':'')+'</span><span class="channel-copy"><b>'+escapeHtml(c.name)+'</b>'+(program?'<small class="channel-program vela-live-channel-epg">'+escapeHtml(program)+'</small>':'')+'</span></button>'+(isPlaying?'<span class="vela-live-active-dot'+(playbackMarkerState==='playing'?' is-playing':'')+'" aria-hidden="true"></span>':'')+'</li>'}).join(''):'<li class="channel-empty-state"><b>没有找到匹配频道</b><span>试试其他关键词或切换频道分类。</span></li>'
 hydrateChannelLogos($('#channel-grid'))
 document.querySelectorAll('.channel-play').forEach(b=>{b.addEventListener('focus',()=>{if(currentPage!=='电视直播')return;const list=$('#channel-grid'),row=b.closest('.vela-live-channel-row');if(!list||!row)return;row.classList.add('is-focused');const rowRect=row.getBoundingClientRect(),listRect=list.getBoundingClientRect();list.scrollTo({top:Math.max(0,list.scrollTop+rowRect.top-listRect.top-(list.clientHeight-rowRect.height)/2),behavior:'smooth'})});b.addEventListener('blur',()=>b.closest('.vela-live-channel-row')?.classList.remove('is-focused'));b.addEventListener('click',()=>{const routes=JSON.parse(decodeURIComponent(b.dataset.routes));closeLiveGuide();play(routes[0],b.dataset.name,routes)})})
}
// Keyboard activation for live categories: preserve remote/keyboard operation
// even when the active button is re-rendered immediately after selection.
$('#group-list').addEventListener('keydown',event=>{
 if((event.key!=='Enter'&&event.key!==' ')||event.repeat)return
 const button=event.target.closest('button[data-group]')
 if(!button)return
 event.preventDefault()
 button.click()
})
function maybeStartDefaultLive(){
 if(!liveAutoStartPending||currentPage!=='电视直播'||!channels.length||!$('#player-overlay').hidden)return
 const history=readLocalPlaybackHistory()
 const lastLive=history.find(row=>row.kind==='live'&&row.title)
 const remembered=lastLive?channels.find(channel=>channel.name===lastLive.title):null
 const cctvOne=channels.find(channel=>/^CCTV-1$/i.test(channel.name))
 const chosen=remembered||cctvOne||channels.find(channel=>channel.routes?.length)
 if(!chosen){liveAutoStartPending=false;return}
 liveAutoStartPending=false
 const routes=Array.isArray(chosen.routes)&&chosen.routes.length?chosen.routes:[chosen.url]
 $('#live-empty').hidden=true
 play(routes[0],chosen.name,routes,'live')
 closeLiveGuide(false)
 if(!remembered&&!cctvOne)$('#player-message').textContent='CCTV-1 暂不可用，已播放当前可用频道：'+chosen.name
}
function mergeLiveFeeds(feeds){
 const merged=new Map()
 for(const channel of feeds.flat()){
  const key=channel.name.toLocaleLowerCase().replace(/[\s_-]+/g,'').replace(/[（）()]/g,'')
  const existing=merged.get(key)
  if(existing){for(const route of channel.routes)if(!existing.routes.includes(route))existing.routes.push(route)}
  else merged.set(key,{...channel,routes:[...channel.routes]})
 }
 return [...merged.values()]
}
function mirrorCctvFiveIntoCctvGroup(rows){
 const originals=rows.filter(channel=>/^CCTV-5(?:\+)?$/i.test(channel.name))
 const existing=new Set(rows.filter(channel=>channel.group==='央视频道').map(channel=>channel.name))
 const mirrors=originals.filter(channel=>!existing.has(channel.name)).map(channel=>({...channel,group:'央视频道',routes:[...channel.routes]}))
 return rows.concat(mirrors)
}
function isValidM3u(text,sourceId='live-source'){
 const header=diagnoseM3uSources([{sourceId,text}])[0]?.startsWithExtM3u===true
 return header&&parseM3U(text,'',false).length>0
}
const LIVE_SOURCE_CACHE_MAX_AGE_MS=6*60*60*1000
function formatCacheAge(ageMs){
 if(!Number.isFinite(ageMs))return '时间未知'
 const minutes=Math.max(0,Math.floor(ageMs/60000))
 if(minutes<1)return '不足1分钟'
 if(minutes<60)return minutes+'分钟'
 const hours=Math.floor(minutes/60),remaining=minutes%60
 return hours+'小时'+(remaining?remaining+'分钟':'')
}
let localDistributionRevisionPromise
async function getLocalDistributionRevision(){
 if(!location.hostname.endsWith('jiegex.workers.dev'))return null
 if(!localDistributionRevisionPromise)localDistributionRevisionPromise=fetch(new URL('/',location.origin),{method:'HEAD',cache:'no-store'})
  .then(response=>response.headers.get('x-vela-distribution-revision'))
  .catch(()=>null)
 return localDistributionRevisionPromise
}
async function filterConsistentCloudflareFeeds(feeds,localVersion){
 const rejected=new Set()
 for(const feed of feeds){
  const isVelaLive=(()=>{try{const parsed=new URL(feed.url);return parsed.hostname==='velatv.jiegex.workers.dev'&&['/live.m3u','/JIEGEX-IPTV.m3u','/sports.m3u','/VELA-SPORTS.m3u'].includes(parsed.pathname)}catch{return false}})()
  const distributionRevision=feed.responseMetadata?.['x-vela-distribution-revision']
  const upstreamRevision=feed.responseMetadata?.['x-vela-upstream-revision']
  if(isVelaLive&&localVersion&&localVersion!=='unversioned'&&(!distributionRevision||distributionRevision!==localVersion||!upstreamRevision))rejected.add(feed.url)
 }
 const managed=feeds.filter(feed=>feed.responseMetadata?.['x-vela-upstream-revision']&&!rejected.has(feed.url))
 const revisions=new Set(managed.map(feed=>feed.responseMetadata['x-vela-upstream-revision']))
 if(revisions.size>1)managed.forEach(feed=>rejected.add(feed.url))
 if(rejected.size){
  await Promise.all([...rejected].map(url=>clearSourceCache(url)))
  console.warn('[VELA] skipped mismatched Cloudflare source versions', [...rejected])
 }
 return feeds.filter(feed=>!rejected.has(feed.url))
}
function formatLiveUpdateLabel(feeds){
 const stamps=feeds.map(feed=>{
  const raw=(feed.text.match(/^# JIEGEX-UPDATED:\s*(.+)$/m)||[])[1]||''
  const match=raw.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/)
  return match?match[1]+' '+match[2]:null
 }).filter(Boolean).sort()
 const latest=stamps.at(-1)
 const cachedFeeds=feeds.filter(feed=>feed.fromCache)
 const cacheAge=cachedFeeds.length?Math.max(...cachedFeeds.map(feed=>feed.cacheAgeMs||0)):null
 const cacheLabel=cachedFeeds.length?'（本机缓存，约'+formatCacheAge(cacheAge)+'前）':''
 return latest?'最新更新：'+latest+cacheLabel:cachedFeeds.length?'频道列表来自本机缓存（约'+formatCacheAge(cacheAge)+'前）':'频道列表已加载'
}
async function loadLive(force=false){
 const mode='all'
 if(loadedFeedMode===mode&&channels.length&&!force){render();maybeStartDefaultLive();return}
 const urls=getLiveSourceUrls()
 try{if(!vodCatalogModulePromise)vodCatalogModulePromise=import('./vod-catalog.js');await syncExternalProxyAllowlist(await vodCatalogModulePromise)}catch(error){console.warn('[VELA] live proxy allowlist sync deferred',error)}
 const localVersion=await getLocalDistributionRevision()
 const cached=await Promise.all(urls.map(url=>readSourceCacheEntry(url,{maxAgeMs:LIVE_SOURCE_CACHE_MAX_AGE_MS})))
 const cachedFeeds=await filterConsistentCloudflareFeeds(cached.map((entry,index)=>entry&&isValidM3u(entry.text,'live-source-'+(index+1))?{url:urls[index],text:entry.text,fromCache:true,cacheAgeMs:entry.ageMs,responseMetadata:entry.metadata}:null).filter(Boolean),localVersion)
 if(cachedFeeds.length){
  channels=mirrorCctvFiveIntoCctvGroup(mergeLiveFeeds(cachedFeeds.map(feed=>parseM3U(feed.text,feed.url,false))))
  $('#live-updated').textContent=formatLiveUpdateLabel(cachedFeeds)
  loadedFeedMode=mode;if(!groups.some(group=>group[0]===selectedGroup))selectedGroup=groups[0][0]
  render();maybeStartDefaultLive()
 }else if(!channels.length)$('#channel-grid').innerHTML='<p>正在读取直播列表…</p>'
 let results=await Promise.all(urls.map(async (url,index)=>{
  try{return {url,...await fetchTextCached(url,{validate:text=>isValidM3u(text,'live-source-'+(index+1)),invalidMessage:'直播源格式无效或没有有效频道',maxStaleMs:LIVE_SOURCE_CACHE_MAX_AGE_MS})}}catch(error){return {url,error}}
 }))
 const failedResults=results.filter(result=>result.error)
 const consistentFeeds=await filterConsistentCloudflareFeeds(results.filter(result=>typeof result.text==='string'&&result.text.trim()),localVersion)
 results=[...consistentFeeds,...failedResults]
 const feeds=results.filter(result=>typeof result.text==='string'&&result.text.trim())
 if(feeds.length){
  channels=mirrorCctvFiveIntoCctvGroup(mergeLiveFeeds(feeds.map(feed=>parseM3U(feed.text,feed.url,true))))
  $('#live-updated').textContent=formatLiveUpdateLabel(feeds)
  if(!channels.length)throw new Error('直播源没有解析到可用频道')
  loadedFeedMode=mode;if(!groups.some(group=>group[0]===selectedGroup))selectedGroup=groups[0][0]
  render();maybeStartDefaultLive()
 }else if(!channels.length){
  liveAutoStartPending=false
  const error=results.find(result=>result.error)?.error||new Error('所有内置直播源暂不可用')
  $('#channel-grid').innerHTML='<div class="load-error">直播列表读取失败：'+escapeHtml(error.message)+' <button id="retry">重试</button></div>'
  $('#retry')?.addEventListener('click',()=>loadLive(true))
 }
}
$('#refresh-live').addEventListener('click',()=>loadLive(true));$('#search').addEventListener('input',()=>{if(!$('#live-view').hidden)render()})
function webPlaybackProfile(mode='live'){
 const memoryGb=Number(navigator.deviceMemory)||4
 const cores=Number(navigator.hardwareConcurrency)||4
 const tier=memoryGb<=2||cores<=2?'entry':memoryGb>=8&&cores>=8?'high':'balanced'
 const targetMiB=tier==='entry'?8:tier==='high'?32:16
 if(mode==='live')return {tier,targetMiB,lowLatencyMode:true,liveSyncDurationCount:2,liveMaxLatencyDurationCount:5,maxBufferLength:8,maxMaxBufferLength:16,backBufferLength:12}
 return {tier,targetMiB,lowLatencyMode:false,maxBufferLength:tier==='entry'?20:tier==='high'?60:40,maxMaxBufferLength:tier==='entry'?30:tier==='high'?90:60,backBufferLength:tier==='entry'?15:30}
}
async function loadHlsEngine(){
 if(!hlsModulePromise)hlsModulePromise=import('hls.js').then(module=>module.default).catch(error=>{hlsModulePromise=null;throw error})
 return hlsModulePromise
}
function failCurrentRoute(reason,sessionToken,kind='decoder-error'){
 if(!playbackSession.isCurrent(sessionToken)||!routeFailureGuard.claim(sessionToken))return
 if(!currentRoutes[currentRouteIndex])return
 const failedRoute=currentRoutes[currentRouteIndex]
 if(manualRouteSelectionPending){if(activePlaybackMode==='live'&&currentPage==='电视直播'){playbackMarkerState=null;render()}manualRouteSelectionPending=false;manualRouteSelectionFailed=true;routeLatencies.set(failedRoute,Number.MAX_SAFE_INTEGER);$('#player-message').textContent=reason+' 手动选择的线路暂不可用，请在菜单中选择其他线路。';$('#player-message').classList.add('is-error');$('#live-playback-dock .live-status').textContent='● 线路切换失败';$('#live-playback-dock').classList.add('route-selection-error');const menu=$('#route-options'),summary=$('#route-summary');if(menu){menu.hidden=false;$('#route-bar').classList.add('route-menu-open');$('#live-playback-dock').classList.add('route-menu-open');summary?.setAttribute('aria-expanded','true')}showPlayerChrome();return}
 const recovery=routeRecovery.reportFailure({sessionId:routeRecoverySessionId,routeId:failedRoute,kind});window.__velaRouteFailureDebug={sessionId:routeRecoverySessionId,sessionToken,failedRoute,kind,currentRouteIndex,currentRoutes:[...currentRoutes],state:routeRecovery.state,result:recovery,autoRoute:activePlaybackAutoFailover}
 if(!recovery.advance){if(activePlaybackMode==='live'&&currentPage==='电视直播'){playbackMarkerState=null;render()}$('#player-message').textContent=reason+' 已保留你选择的线路；可手动切换或重试。';$('#player-message').classList.add('is-error');$('#live-playback-dock .live-status').textContent='● 暂不可播放';if(activePlaybackMode==='vod'){$('#retry-playback').hidden=false;$('#back-to-vod-detail').hidden=false}return}
 document.documentElement.classList.remove('first-frame-pending','first-frame-confirmed')
 clearPlaybackWatchdogs()
 routeLatencies.set(failedRoute,Number.MAX_SAFE_INTEGER)
 const retryPlan=createRouteRetryPlan(currentRoutes,currentPlaybackMeta?.attemptedRoutes,failedRoute,currentPlaybackMeta?.retryCount||0)
 const {attemptedRoutes,nextRoute,retryCount}=retryPlan
 if(nextRoute){
  const next=currentRoutes.indexOf(nextRoute)
  $('#player-message').textContent=reason+' 正在自动切换到第 '+(next+1)+' 条线路…';$('#live-playback-dock .live-status').textContent='● 正在换线'
  const resumePosition=activePlaybackMode==='vod'?(Number($('#video').currentTime)||Number(currentPlaybackMeta?.resumePosition)||0):0
  const retryMeta=activePlaybackMode==='vod'?{...(currentPlaybackMeta||{}),resumePosition,forceRoute:true,attemptedRoutes,retryCount}:{...(currentPlaybackMeta||{}),forceRoute:true,attemptedRoutes,retryCount}
  window.__velaRouteRetryCount=retryCount
  const failoverRows=Array.isArray(window.__velaLiveFailoverDiagnostics)?window.__velaLiveFailoverDiagnostics:[]
  failoverRows.push({mode:activePlaybackMode,failedRouteIndex:currentRouteIndex,nextRouteIndex:next,retryCount,kind,reasonCode:(String(reason).match(/-10054\b/)||[])[0]||''})
  window.__velaLiveFailoverDiagnostics=failoverRows.slice(-20)
  play(nextRoute,$('#playing-name').textContent,currentRoutes,activePlaybackMode,retryMeta)
 }else{if(activePlaybackMode==='live'&&currentPage==='电视直播'){playbackMarkerState=null;render()}$('#player-message').textContent=reason+' 已尝试其他可用线路。';$('#player-message').classList.add('is-error');$('#live-playback-dock .live-status').textContent='● 暂不可播放';if(activePlaybackMode==='vod'){$('#retry-playback').hidden=false;$('#back-to-vod-detail').hidden=false}}
}
function formatRouteLatency(value){
 const latency=Number(value)
 return !Number.isFinite(latency)||latency<=0||latency>=Number.MAX_SAFE_INTEGER?'暂不可用':Math.round(latency)+'ms'
}
function renderRouteBar(){
 const bar=$('#route-bar');if(!bar)return
 $('#live-playback-dock').classList.remove('route-menu-open')
 const channel=$('#playing-name').textContent,total=currentRoutes.length||1,shown=Math.min(currentRouteIndex+1,total)
 const options=currentRoutes.map((route,i)=>'<div class="route-option-row"><button class="route-chip '+(i===currentRouteIndex?'active':'')+'" data-route="'+i+'">线路 '+(i+1)+'</button></div>').join('')
 const modeControl=activePlaybackMode==='live'?'<button class="route-mode" id="route-mode" type="button">'+(autoRoute?'自动':'手动')+'</button>':''
 bar.innerHTML='<button class="route-summary" id="route-summary" type="button" aria-expanded="false">线路 '+shown+'/'+total+' ▾</button><div class="route-options" id="route-options" hidden>'+options+'</div>'+modeControl
 bar.querySelectorAll('[data-route]').forEach(button=>button.addEventListener('click',()=>{autoRoute=false;const route=currentRoutes[Number(button.dataset.route)],isTvLive=activePlaybackMode==='live'&&currentPage==='电视直播',routeMeta={...(currentPlaybackMeta||{}),manualRouteSelection:true,resumePosition:activePlaybackMode==='vod'?(Number($('#video').currentTime)||Number(currentPlaybackMeta?.resumePosition)||0):0};if(isTvLive){manualRouteSelectionFailed=false;play(route,channel,currentRoutes,activePlaybackMode,routeMeta)}else{routePreferenceStore.rememberSuccess(channel,route,{manual:true,bucket:currentNetworkBucket});$('#route-options').hidden=true;bar.classList.remove('route-menu-open');$('#live-playback-dock').classList.remove('route-menu-open');play(route,channel,currentRoutes,activePlaybackMode,routeMeta)}}))
 $('#route-summary').addEventListener('click',()=>{const menu=$('#route-options'),open=menu.hidden;menu.hidden=!open;if(!open)manualRouteSelectionFailed=false;bar.classList.toggle('route-menu-open',open);$('#live-playback-dock').classList.toggle('route-menu-open',open);$('#route-summary').setAttribute('aria-expanded',String(open));showPlayerChrome();if(open)menu.querySelector('.route-chip')?.focus({preventScroll:true});else $('#route-summary').focus({preventScroll:true})})
 if(manualRouteSelectionPending||manualRouteSelectionFailed){const menu=$('#route-options');if(menu){menu.hidden=false;bar.classList.add('route-menu-open');$('#live-playback-dock').classList.add('route-menu-open');$('#route-summary').setAttribute('aria-expanded','true')}}
 bar.querySelector('#route-mode')?.addEventListener('click',async()=>{autoRoute=!autoRoute;if(autoRoute&&currentRoutes.length>1){const candidates=[...currentRoutes];await Promise.all(candidates.map(async route=>{if(!routeLatencies.has(route)){const latency=await probeRoute(route);if(latency!==null)routeLatencies.set(route,latency)}}));if(!$('#player-overlay').hidden&&autoRoute){const best=[...candidates].sort((x,y)=>routeSafetyPenalty(safetyFor(channel,x))-routeSafetyPenalty(safetyFor(channel,y))||(routeLatencies.get(x)??Number.MAX_SAFE_INTEGER)-(routeLatencies.get(y)??Number.MAX_SAFE_INTEGER))[0];renderRouteBar();if(best&&best!==currentRoutes[currentRouteIndex]){play(best,channel,currentRoutes,activePlaybackMode);return}}}renderRouteBar()})
}
async function probeRoute(url){
 const start=performance.now()
 try{const response=await fetch(url,{headers:{Range:'bytes=0-0'},cache:'no-store',signal:AbortSignal.timeout(1800)});if(!response.ok)return null;return Math.round(performance.now()-start)}catch{return null}
}
async function play(url,name,routes=[url],mode='live',meta={}){
 if(!Object.keys(meta).length&&currentPlaybackMeta&&currentPlaybackMeta.kind===(mode==='live'?'live':'vod'))meta=currentPlaybackMeta
 manualRouteSelectionPending=mode==='live'&&currentPage==='电视直播'&&meta.manualRouteSelection===true;manualRouteSelectionFailed=false
 const forcePrimaryRoute=meta.forcePrimaryRoute===true
 const primaryRouteId=Array.isArray(routes)&&routes.includes(meta.primaryRouteId)?meta.primaryRouteId:(routes?.[0]||url)
 currentPlaybackMeta={kind:mode==='live'?'live':'vod',title:mode==='live'?String(name||''):String(meta.title||name||''),url:String(url),primaryRouteId,poster:meta.poster||'',year:meta.year||'',episode:meta.episode||'',episodes:Array.isArray(meta.episodes)?meta.episodes.slice(0,80):[],adSegments:Array.isArray(meta.adSegments)?meta.adSegments.filter(item=>item&&Number.isFinite(item.start)&&Number.isFinite(item.end)&&item.end>item.start).slice(0,100):[],source:meta.source||'',manualRouteSelection:meta.manualRouteSelection===true,attemptedRoutes:Array.isArray(meta.attemptedRoutes)?[...new Set(meta.attemptedRoutes.filter(route=>typeof route==='string'))]:[],retryCount:Math.max(0,Number(meta.retryCount)||0),resumePosition:Number(meta.resumePosition)||0,duration:0,position:0,updatedAt:Date.now()};window.__velaRouteRetryCount=currentPlaybackMeta.retryCount
 clearPlaybackWatchdogs()
 activePlaybackMode=mode
 const sessionToken=playbackSession.begin()
 playbackMarkerState=mode==='live'&&currentPage==='电视直播'?'loading':null;if(mode==='live'&&currentPage==='电视直播')render()
 routeRecovery=createRouteRecovery({primaryRouteId,cooldownMs:90_000})
 routeRecoverySessionId=routeRecovery.begin(primaryRouteId)
 primaryRouteRecoveryProbeCount=0
 clearInterval(primaryRouteRecheckTimer);primaryRouteRecheckTimer=null
 const manuallyPinned=routePreferenceStore.isManuallyPinned(name,{bucket:currentNetworkBucket})
 const playbackAutoFailover=mode==='vod'?(meta.manualRouteSelection!==true&&!manuallyPinned):(autoRoute&&!manuallyPinned)
 activePlaybackAutoFailover=playbackAutoFailover
 currentRoutes=mode==='live'?createLiveRoutePlan(routes.length?routes:[url],url,route=>routePreferenceStore.isBlocked(name,route)).routes:routePreferenceStore.orderRoutes(name,routes.length?routes:[url],{bucket:currentNetworkBucket,manualRouteId:forcePrimaryRoute?primaryRouteId:(playbackAutoFailover?null:url)})
 if(mode!=='live'&&playbackAutoFailover&&!meta.forceRoute)currentRoutes.sort((a,b)=>routeSafetyPenalty(safetyFor(name,a))-routeSafetyPenalty(safetyFor(name,b))||(routeLatencies.get(a)??Number.MAX_SAFE_INTEGER)-(routeLatencies.get(b)??Number.MAX_SAFE_INTEGER))
 if(!currentRoutes.length){if(mode==='live'&&currentPage==='电视直播'){playbackMarkerState=null;render()}$('#player-message').textContent='该频道的线路均已被本机精准屏蔽；可在线路菜单撤销屏蔽。';return}
 const rememberedRoute=routePreferenceStore.preferredRoute(name,{bucket:currentNetworkBucket})
 if(mode==='live'&&manuallyPinned&&rememberedRoute&&currentRoutes.includes(rememberedRoute))url=rememberedRoute
 if(mode!=='live'&&playbackAutoFailover&&!forcePrimaryRoute&&!meta.forceRoute&&rememberedRoute&&currentRoutes.includes(rememberedRoute))url=rememberedRoute
 if(forcePrimaryRoute)url=primaryRouteId
 if(!currentRoutes.includes(url))url=currentRoutes[0]
 // Keep the original route order so the selector shows the real line number; attemptedRoutes prevents retry loops.
 currentRouteIndex=Math.max(0,currentRoutes.indexOf(url));window.__velaPlaybackDebug={url,currentRouteIndex,routes:[...currentRoutes]};routeRecovery.activate(url);if(!playbackAutoFailover)routeRecovery.selectManually(url);renderRouteBar()
 // After a backup has played steadily, probe the original primary twice before trying a position-preserving recovery.
 if(mode!=='live'&&primaryRouteId&&currentRoutes.includes(primaryRouteId)&&currentRoutes.length>1&&url!==primaryRouteId&&playbackAutoFailover&&routeSafetyPenalty(safetyFor(name,primaryRouteId))===0)primaryRouteRecheckTimer=setInterval(async()=>{
  if(!playbackSession.isCurrent(sessionToken)||!playbackAutoFailover||!routeRecovery.canProbePrimary())return
  const latency=await probeRoute(primaryRouteId)
  if(!playbackSession.isCurrent(sessionToken))return
  if(latency===null){primaryRouteRecoveryProbeCount=0;routeLatencies.set(primaryRouteId,Number.MAX_SAFE_INTEGER);renderRouteBar();return}
  routeLatencies.set(primaryRouteId,latency);primaryRouteRecoveryProbeCount++
  if(primaryRouteRecoveryProbeCount>=2&&!$('#video').paused&&$('#video').readyState>=2){const position=mode==='vod'?(Number($('#video').currentTime)||0):0;const recoveryMeta={...currentPlaybackMeta,resumePosition:position,forcePrimaryRoute:true};primaryRouteRecoveryProbeCount=0;play(primaryRouteId,name,currentRoutes,mode,recoveryMeta);return}
  renderRouteBar()
 },30000)
 const routesForProbe=[...currentRoutes]
 if(mode!=='live'&&playbackAutoFailover&&!meta.forceRoute&&routesForProbe.length>1){
  Promise.all(routesForProbe.map(async route=>{if(!routeLatencies.has(route)){const ms=await probeRoute(route);if(ms!==null)routeLatencies.set(route,ms)}})).then(()=>{
   if(!playbackSession.isCurrent(sessionToken))return
   routesForProbe.sort((a,b)=>routeSafetyPenalty(safetyFor(name,a))-routeSafetyPenalty(safetyFor(name,b))||(routeLatencies.get(a)??99999)-(routeLatencies.get(b)??99999))
   currentRoutes=routesForProbe
   const best=currentRoutes[0];currentRouteIndex=currentRoutes.indexOf(url);renderRouteBar()
   if(playbackAutoFailover&&!meta.forceRoute&&best&&best!==url&&$('#player-overlay').hidden===false)play(best,name,currentRoutes,mode)
   else if(best===url&&!firstFrameSeen&&!/手动启动播放|暂未允许播放/.test($('#player-message').textContent))$('#player-message').textContent='测速完成，已优选线路 · 等待首帧…'
  })
 }
 $('#switch-route').hidden=currentRoutes.length<2
 $('#switch-route').textContent='切换线路（'+(currentRouteIndex+1)+'/'+currentRoutes.length+'）'
 const livePlayback=mode==='live'&&currentPage==='电视直播';const v=$('#video');$('#player-message').classList.remove('is-error');document.documentElement.classList.toggle('playback-vod',mode==='vod');$('#vod-player-controls').hidden=mode!=='vod';if(mode==='vod'){syncVodTrackMenus();$('#vod-speed').value='1';v.playbackRate=1}$('#player-overlay').hidden=false;$('#live-playback-dock').hidden=false;$('#live-playback-dock').classList.remove('route-selection-error');$('#live-dock-channel').textContent=name;$('#live-playback-dock .live-status').textContent=mode==='live'?'● 正在连接':'● 连接中';document.documentElement.classList.toggle('live-playback',livePlayback);document.documentElement.classList.add('playback-active');document.documentElement.classList.remove('live-playback-dock-hidden');$('#retry-playback').hidden=true;$('#back-to-vod-detail').hidden=true;videoFitMode=normalizeAspectRatioMode(localStorage.getItem('vela-fit-mode'));applyBrowserAspectRatio(v,videoFitMode);syncVideoFitControls();if(meta.silentZap===true){document.documentElement.classList.add('player-chrome-hidden','live-playback-dock-hidden');clearTimeout(chromeIdleTimer)}else{document.documentElement.classList.remove('player-chrome-hidden');showPlayerChrome()}document.documentElement.classList.remove('first-frame-confirmed');document.documentElement.classList.add('first-frame-pending');showBrand();if(livePlayback){if(currentPage==='电视直播')document.documentElement.classList.add('live-dock-hidden');else showLiveDock();$('#live-empty').hidden=true;if(window.velaWindow&&!playbackWindowState)playbackWindowState=await window.velaWindow.enterPlayback()}$('#playing-name').textContent=name;$('#player-message').textContent='正在连接 '+name+'… 正在等待首帧（线路 '+(currentRouteIndex+1)+'/'+currentRoutes.length+'）';if(mode==='live'&&currentPage==='电视直播')render()
 if(hls){hls.destroy();hls=null}v.onerror=null;v.onloadeddata=null;v.onplaying=null;v.onwaiting=null;v.pause();v.removeAttribute('src');v.load()
 armPlaybackWatchdogs(v,sessionToken,mode)
 v.onerror=()=>failCurrentRoute(describeBrowserPlaybackFailure({error:v.error,url,origin:location.origin}),sessionToken,Number(v.error?.code)===2?'http-error':'decoder-error')
 if(Number(meta.resumePosition)>0)v.addEventListener('loadedmetadata',()=>{if(Number.isFinite(v.duration)&&meta.resumePosition<v.duration-10)v.currentTime=meta.resumePosition},{once:true})
 const nativeHls=v.canPlayType('application/vnd.apple.mpegurl')
 if(nativeHls){v.src=url;v.play().catch(error=>{if(!playbackSession.isCurrent(sessionToken))return;if(error?.name==='NotAllowedError')waitForManualPlayback(v,sessionToken,mode);else failCurrentRoute(describeBrowserPlaybackFailure({error,url,origin:location.origin}),sessionToken)});return}
 let Hls
 try{Hls=await loadHlsEngine()}catch(error){if(playbackSession.isCurrent(sessionToken)){if(mode==='live'&&currentPage==='电视直播'){playbackMarkerState=null;render()}$('#player-message').textContent='浏览器播放器组件加载失败：'+(error?.message||'请稍后重试。');$('#player-message').classList.add('is-error');if(mode==='vod'){$('#retry-playback').hidden=false;$('#back-to-vod-detail').hidden=false}}return}
 if(!playbackSession.isCurrent(sessionToken))return
 if(Hls.isSupported()){
  const profile=webPlaybackProfile(mode)
  hls=new Hls({enableWorker:true,lowLatencyMode:profile.lowLatencyMode,liveSyncDurationCount:profile.liveSyncDurationCount,liveMaxLatencyDurationCount:profile.liveMaxLatencyDurationCount,maxBufferLength:profile.maxBufferLength,maxMaxBufferLength:profile.maxMaxBufferLength,maxBufferSize:profile.targetMiB*1024*1024,backBufferLength:profile.backBufferLength,capLevelToPlayerSize:true})
  hls.loadSource(url);hls.attachMedia(v)
  hls.on(Hls.Events.MANIFEST_PARSED,()=>v.play().catch(error=>{if(error?.name==='NotAllowedError')waitForManualPlayback(v,sessionToken,mode);else if(playbackSession.isCurrent(sessionToken))failCurrentRoute(describeBrowserPlaybackFailure({error,url,origin:location.origin}),sessionToken)}))
  hls.on(Hls.Events.ERROR,(_,d)=>{if(d.fatal&&playbackSession.isCurrent(sessionToken)){const reason=describeBrowserPlaybackFailure({error:d.error,url,origin:location.origin,status:d.response?.code||d.networkDetails?.status,details:d.details});failCurrentRoute(reason,sessionToken,d.type==='networkError'?'http-error':'decoder-error')}})
  $('#player-message').textContent='智能直播缓冲 · '+profile.tier+' 设备档位'
 }else{if(mode==='live'&&currentPage==='电视直播'){playbackMarkerState=null;render()}$('#player-message').textContent='当前设备不支持 HLS，请使用支持 HLS 的浏览器或原生播放器。'}
}
window.addEventListener('vela:play-vod',event=>{const detail=event.detail||{};if(detail.url){const routes=[...new Set((Array.isArray(detail.routes)?detail.routes:[]).concat(detail.url).filter(url=>/^https?:\/\//i.test(String(url||''))))];play(detail.url,detail.title||'影视播放',routes,'vod',{title:detail.itemTitle||detail.title,poster:detail.poster,year:detail.year,episode:detail.episode,episodes:detail.episodes,source:detail.source,adSegments:detail.adSegments,resumePosition:detail.resumePosition})}})
$('#retry-playback').addEventListener('click',()=>{if(!currentPlaybackMeta)return;const meta={...currentPlaybackMeta};play(meta.url||currentRoutes[currentRouteIndex],meta.title||'影视播放',currentRoutes,'vod',meta)})
$('#back-to-vod-detail').addEventListener('click',async()=>{const item=window.velaLastVodDetail;await close();if(!item)return;await page('电影');setTimeout(()=>window.velaOpenVodDetail?.(item),160)})
function readLocalPlaybackHistory(){try{const value=JSON.parse(localStorage.getItem('vela-playback-history')||'[]');return Array.isArray(value)?value.filter(row=>row&&typeof row.url==='string'&&/^https?:\/\//i.test(row.url)):[]}catch{return []}}
function writeLocalPlaybackHistory(rows){try{localStorage.setItem('vela-playback-history',JSON.stringify(rows.slice(0,30)))}catch{}}
function recordPlaybackStarted(video){if(!currentPlaybackMeta||!video||video.readyState<2)return;const history=readLocalPlaybackHistory(),record={...currentPlaybackMeta,duration:Number.isFinite(video.duration)?video.duration:0,position:Number.isFinite(video.currentTime)?video.currentTime:0,updatedAt:Date.now()};const key=record.kind+'|'+record.url;writeLocalPlaybackHistory([record,...history.filter(row=>row.kind+'|'+row.url!==key)]);renderHomeResumeShelf()}
function renderHomeResumeShelf(){
 const shelf=$('#home-resume-shelf');if(!shelf)return;
 if(currentPage!=='首页'){shelf.hidden=true;shelf.innerHTML='';return;}
 const history=readLocalPlaybackHistory();
 const vod=history.find(row=>row.kind==='vod'&&row.position>30&&(!row.duration||row.position<row.duration-20));
 const openVod=(item,button)=>{
  window.velaVodDetailOriginPage='首页';window.velaVodDetailReturnFocus=button;
  window.velaPendingVodDetail={title:item.title,year:item.year,poster:item.poster,source:item.source,episodes:Array.isArray(item.episodes)&&item.episodes.length?item.episodes:[{name:item.episode||'最近更新',url:item.url}],resumeUrl:item.url||'',resumePosition:Number(item.position)||0};
  page('精选');
 };
 if(vod){
  shelf.hidden=false;
  const progress=vod.duration?Math.min(100,Math.round(vod.position/vod.duration*100))+'%':'已开始播放';
  shelf.innerHTML='<div class="home-resume-head"><b>继续观看</b></div><div class="home-resume-cards"><button type="button" class="home-resume-card continue-card" data-home-resume="vod"><span class="resume-art">'+(vod.poster?'<img src="'+escapeHtml(vod.poster)+'" alt="">':'<i>▶</i>')+'</span><span class="resume-copy"><b>'+escapeHtml(vod.title||'继续观看')+'</b><small>'+escapeHtml(vod.episode||'上次播放')+' · '+progress+'</small><em>继续播放 →</em></span></button></div>';
  shelf.querySelector('[data-home-resume="vod"]')?.addEventListener('click',event=>openVod({title:vod.title,year:vod.year,poster:vod.poster,source:vod.source,episodes:Array.isArray(vod.episodes)&&vod.episodes.length?vod.episodes:[{name:vod.episode||'继续观看',url:vod.url}],url:vod.url,position:vod.position},event.currentTarget));
  return;
 }
 const toTime=value=>{
  const raw=String(value??'').trim();if(!raw)return 0;
  if(/^\d{10,13}$/.test(raw)){const n=Number(raw);return raw.length===10?n*1000:n}
  const parsed=Date.parse(raw);return Number.isFinite(parsed)?parsed:0;
 };
 const recent=(homeFeaturedCatalogItems||[]).filter(item=>item?.poster&&Array.isArray(item.episodes)&&item.episodes.some(ep=>/^https?:\/\//i.test(String(ep?.url||'')))&&toTime(item.updatedAt)>0).sort((a,b)=>toTime(b.updatedAt)-toTime(a.updatedAt)).slice(0,5);
 if(!recent.length){shelf.hidden=true;shelf.innerHTML='';return}
 shelf.hidden=false;
 shelf.innerHTML='<div class="home-resume-head"><b>最近更新</b></div><div class="home-resume-cards">'+recent.map((item,index)=>'<button type="button" class="home-resume-card recent-update-card" data-home-updated="'+index+'"><span class="resume-art"><img src="'+escapeHtml(item.poster)+'" alt="" loading="lazy"></span><span class="resume-copy"><b>'+escapeHtml(item.title)+'</b><small>'+escapeHtml(item.kind||'影视')+(item.year?' · '+escapeHtml(item.year):'')+'</small><em>查看更新 →</em></span></button>').join('')+'</div>';
 shelf.querySelectorAll('[data-home-updated]').forEach(button=>button.addEventListener('click',()=>openVod(recent[Number(button.dataset.homeUpdated)],button)));
}
$('#video').addEventListener('timeupdate',()=>{const video=$('#video');if(!currentPlaybackMeta||video.paused||!Number.isFinite(video.currentTime)||video.currentTime<1)return;const segment=(currentPlaybackMeta.adSegments||[]).find(item=>Number.isFinite(item.start)&&Number.isFinite(item.end)&&video.currentTime>=item.start&&video.currentTime<item.end&&classifyAdEvidence({confirmedAd:item.confirmedAd===true,independentSegment:item.independentSegment===true,confidence:Number(item.confidence)||0}).action==='skip-independent-ad');if(segment&&Number.isFinite(segment.end)&&segment.end>video.currentTime){video.currentTime=segment.end;$('#player-message').textContent='已跳过经确认的独立广告片段。';}const now=Date.now();if(now-lastHistoryWrite<5000)return;lastHistoryWrite=now;const history=readLocalPlaybackHistory(),key=currentPlaybackMeta.kind+'|'+currentPlaybackMeta.url,record={...currentPlaybackMeta,position:video.currentTime,duration:Number.isFinite(video.duration)?video.duration:0,updatedAt:now};writeLocalPlaybackHistory([record,...history.filter(row=>row.kind+'|'+row.url!==key)])})
renderHomeResumeShelf()
async function close(){clearInterval(primaryRouteRecheckTimer);primaryRouteRecheckTimer=null;clearTimeout(chromeIdleTimer);clearTimeout(volumeToastTimer);clearTimeout(zapCommitTimer);clearTimeout(zapToastTimer);lastChromePointer=null;manualRouteSelectionPending=false;manualRouteSelectionFailed=false;$('#live-playback-dock').hidden=true;$('#live-playback-dock').classList.remove('route-menu-open','route-selection-error');document.documentElement.classList.remove('player-chrome-hidden','live-playback-dock-hidden','live-playback','playback-active','playback-vod','first-frame-pending','first-frame-confirmed','live-guide-over-player','live-dock-hidden');clearPlaybackWatchdogs();playbackSession.invalidate();if(hls){hls.destroy();hls=null}const v=$('#video');v.onerror=null;v.onplaying=null;v.onwaiting=null;v.onloadeddata=null;v.pause();v.removeAttribute('src');v.load();currentRoutes=[];currentRouteIndex=0;routeLatencies.clear();currentPlaybackMeta=null;$('#live-dock-channel').textContent='';$('#route-bar').replaceChildren();playbackMarkerState=null;if(currentPage==='电视直播')render();$('#player-message').textContent='';closeLiveGuide();const savedWindowState=playbackWindowState;playbackWindowState=null;try{if(savedWindowState&&window.velaWindow)await window.velaWindow.restoreWindow(savedWindowState)}catch(error){console.warn('[VELA] Playback window restore failed',error)}finally{$('#player-overlay').hidden=true;document.documentElement.classList.remove('player-chrome-hidden','live-playback-dock-hidden','live-playback','playback-active','playback-vod','first-frame-pending','first-frame-confirmed','live-guide-over-player','live-dock-hidden','dock-idle');showBrand();if(cloudReturnTo){const returnPage=cloudReturnTo==='ktv'?'KTV':'戏曲';cloudReturnTo=null;void page(returnPage)}if(currentPage==='电视直播'){$('#live-empty').hidden=false;if(currentPage==='电视直播'){startLiveDock();openLiveGuide()}}}}
async function returnToVelaHome(){if(!$('#player-overlay').hidden)await close();closeLiveGuide();page('首页');showBrand()}
$('#live-home-button').addEventListener('click',()=>{void returnToVelaHome()})
$('#close-player').addEventListener('click',()=>{void close()})
$('#choose-other-channel').addEventListener('click',()=>{if($('#live-guide').hidden)openLiveGuide();else closeLiveGuide()})
document.addEventListener('pointerdown',event=>{const panel=$('#live-guide');if(!panel.hidden&&!$('#player-overlay').hidden&&!panel.contains(event.target)&&!$('#choose-other-channel').contains(event.target))closeLiveGuide()},{capture:true})
$('#switch-route').addEventListener('click',()=>{if(currentRoutes.length<2)return;autoRoute=false;currentRouteIndex=(currentRouteIndex+1)%currentRoutes.length;play(currentRoutes[currentRouteIndex],$('#playing-name').textContent,currentRoutes,activePlaybackMode)})
document.addEventListener('keydown',e=>{if(e.key==='Home'&&!e.target?.matches('input,textarea,select,[contenteditable="true"]')){e.preventDefault();void returnToVelaHome();return}if(['Escape','Backspace','BrowserBack','GoBack'].includes(e.key)){const routeOptions=$('#route-options');if(routeOptions&&!routeOptions.hidden){e.preventDefault();routeOptions.hidden=true;manualRouteSelectionFailed=false;$('#route-bar').classList.remove('route-menu-open');$('#live-playback-dock').classList.remove('route-menu-open');$('#route-summary')?.setAttribute('aria-expanded','false');$('#route-summary')?.focus({preventScroll:true});return}if(!$('#live-guide').hidden){e.preventDefault();closeLiveGuide();return}if(!$('#player-overlay').hidden){e.preventDefault();if(document.documentElement.classList.contains('player-chrome-hidden')){showPlayerChrome();return}void close();return}}if(e.key==='ArrowLeft'&&!$('#live-view').hidden&&(e.target===document.body||!$('#player-overlay').hidden)){e.preventDefault();openLiveGuide();}if(e.key==='/'&&document.activeElement!==$('#search')){$('#search').focus();e.preventDefault()}})

document.addEventListener('keydown',e=>{
 if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)||!$('#player-overlay').hidden)return
 if(document.activeElement===$('#search'))return
 const nodes=[...document.querySelectorAll('button:not(:disabled)')].filter(n=>n.getClientRects().length)
 const current=document.activeElement
 if(!nodes.includes(current)){nodes[0]?.focus();e.preventDefault();return}
 const a=current.getBoundingClientRect(), ax=a.left+a.width/2, ay=a.top+a.height/2
 const horizontal=e.key==='ArrowLeft'||e.key==='ArrowRight'
 const candidates=nodes.filter(n=>n!==current).map(n=>{const r=n.getBoundingClientRect();return {n,x:r.left+r.width/2,y:r.top+r.height/2}})
 .filter(p=>e.key==='ArrowLeft'?p.x<ax:e.key==='ArrowRight'?p.x>ax:e.key==='ArrowUp'?p.y<ay:p.y>ay)
 .sort((p,q)=>{
  const pd=horizontal?Math.abs(p.x-ax):Math.abs(p.y-ay),qd=horizontal?Math.abs(q.x-ax):Math.abs(q.y-ay)
  const pc=horizontal?Math.abs(p.y-ay):Math.abs(p.x-ax),qc=horizontal?Math.abs(q.y-ay):Math.abs(q.x-ax)
  return pd+pc*1.8-(qd+qc*1.8)
 })
 if(candidates[0]){e.preventDefault();candidates[0].n.focus()}
})
