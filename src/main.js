import './style.css'
import { attachActivityListeners } from './input-events.js'
import { createPlaybackSessionGuard } from './playback-session.js'
let vodCatalogModulePromise
import { fetchTextCached, readSourceCache } from './source-cache.js'
import { hydrateChannelLogos } from './channel-logo-cache.js'
import { resolveChannelLogo } from './channel-logo-map.js'

const LIVE_URL = 'https://velatv.jiegex.workers.dev/live.m3u'
const SPORTS_URL = 'https://velatv.jiegex.workers.dev/sports.m3u'
const groups = [
  ['央视频道','央视频道'],['卫视频道','卫视频道'],['国际频道','国际频道'],
  ['体育频道','体育频道'],['赛事','赛事']
]
const groupShortLabels = {'央视频道':'央视','卫视频道':'卫视','国际频道':'国际','体育频道':'体育','赛事':'赛事'}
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
 const channel=String(name||'')
 if(/^CCTV[- ]?5\+?$/i.test(channel)||/广东体育|五星体育|纬来体育|东森体育|ELTA体育|Now Sports|劲爆体育/i.test(channel))return '体育频道'
 if(/足球|篮球|赛事/.test(group)||/英超|西甲|意甲|德甲|法甲|欧冠|亚冠|世界杯|欧洲杯|NBA赛事|CBA赛事/.test(channel))return '赛事'
 if(/央视频道|央视/.test(group)||/^CCTV[- ]?\d+/i.test(channel))return '央视频道'
 if(/体育/.test(group))return '体育频道'
 if(/卫视/.test(group))return '卫视频道'
 if(/港澳|香港|澳门|台湾|港台|TVB|TVBS|东森|纬来|Now News|无线新闻|星空|凤凰/.test(group+' '+channel))return '国际频道'
 return ''
}

const pages = ['电视直播','电影','电视剧','综艺','动漫','短剧','YouTube','我的网盘']
const app = document.querySelector('#app')
app.innerHTML = `
<div class="shell">
<header class="topbar">
<a class="brand" href="#" aria-label="VELA"><img class="brand-logo" src="./brand/vela-app-icon.svg" alt=""><span class="brand-name">VELA</span></a>
<nav class="nav">${pages.map((p,i)=>'<button class="nav-item '+(i===0?'active':'')+'" data-page="'+p+'">'+p+'</button>').join('')}</nav><button class="settings-entry" id="source-settings" aria-label="源管理与设置" title="源管理与设置">⚙ 源管理与设置</button>
<label class="search">⌕ <input id="search" placeholder="搜索频道 / 片名" aria-label="搜索频道或片名"><kbd>/</kbd></label>
</header>
<main>
<section class="hero" id="home-view"><div class="hero-backdrop"></div><div class="hero-art" aria-hidden="true"><div class="orb"></div><span>VELA</span></div><div class="hero-copy"><h1>让好内容，<br><em>自然呈现。</em></h1><p class="hero-note">电影、直播、赛事与家庭影音，一个入口。</p><button class="discover" id="go-live">▶ 立即观看</button></div><div class="home-tools"><button class="glass-tool" id="home-search" aria-label="搜索">⌕</button><button class="glass-tool" id="home-settings" aria-label="设置">⚙</button></div></section>
<section class="home-resume-shelf" id="home-resume-shelf" aria-label="继续观看与最近观看" hidden></section>
<section class="section home-spacer" id="quick-view" aria-label="VELA 六大入口"></section>
<section class="section live-cinema" id="live-view" hidden><button class="live-hotzone" id="live-hotzone" aria-label="打开频道节目单"></button><div class="live-empty" id="live-empty"><span>选择一个频道，开始观看</span><button class="choose-channel" id="choose-channel" type="button">选择频道</button></div><aside class="live-guide" id="live-guide" hidden><div class="live-guide-head"><div><b>电视直播</b><span id="live-updated">最新更新：读取中</span></div><button id="refresh-live" class="glass-tool" aria-label="刷新频道">↻</button></div><div class="live-layout"><nav id="live-sidebar"><div id="group-list"></div></nav><div class="live-channels"><div class="channel-heading"><h3 id="group-title">📺 央视频道</h3><span id="channel-count"></span></div><div class="channel-grid" id="channel-grid"><p>正在读取直播列表…</p></div></div></div><p class="source-note">直播列表来自 JIEGEX-IPTV；线路可用性取决于源站与网络。</p><svg class="live-guide-edge" viewBox="0 0 32 1000" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="sail-glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#14283a" stop-opacity=".92"/><stop offset=".72" stop-color="#0b1c2d" stop-opacity=".82"/><stop offset="1" stop-color="#0b1c2d" stop-opacity=".64"/></linearGradient><linearGradient id="sail-champagne" x1="0" y1="0" x2="0.2" y2="1"><stop offset="0" stop-color="#f3dfb3" stop-opacity=".12"/><stop offset=".25" stop-color="#e7c78b" stop-opacity=".95"/><stop offset=".72" stop-color="#c99a59" stop-opacity=".75"/><stop offset="1" stop-color="#f3dfb3" stop-opacity=".12"/></linearGradient><filter id="sail-glow" x="-100%" y="-10%" width="300%" height="120%"><feGaussianBlur stdDeviation="2.2"/></filter></defs><path class="sail-fill" d="M0 0 C27 180 31 330 23 500 C15 690 19 850 0 1000 Z"/><path class="sail-glow" d="M0 0 C27 180 31 330 23 500 C15 690 19 850 0 1000"/><path class="sail-edge" d="M0 0 C27 180 31 330 23 500 C15 690 19 850 0 1000"/></svg></aside></section>
<section class="section" id="catalog-view" hidden><h2 id="catalog-title" class="subpage-title"></h2><div id="catalog-content"></div></section><section class="section subpage-view" id="youtube-view" hidden><h2 class="subpage-title">YouTube</h2><p class="catalog-status">搜索 YouTube 公开视频与频道；播放能力将在统一播放器接入阶段完成。</p><div class="youtube-search"><input id="youtube-keyword" placeholder="搜索频道或视频关键词" aria-label="YouTube 搜索关键词"><button id="youtube-search-button">搜索 YouTube</button></div><div class="youtube-shortcuts"><button data-youtube-query="热门音乐">热门音乐</button><button data-youtube-query="新闻直播">新闻直播</button><button data-youtube-query="纪录片">纪录片</button><button data-youtube-query="科技频道">科技频道</button></div><p id="youtube-status" class="catalog-status">输入关键词即可打开 YouTube 搜索结果。</p></section><section class="section subpage-view" id="cloud-view" hidden><h2 class="subpage-title">家庭云盘</h2><p class="catalog-status">连接你自己的家庭 NAS、OpenList 或 WebDAV。凭据仅用于当前连接，不会写入出厂源文件。</p><div class="cloud-layout"><aside class="cloud-categories"><a href="#cloud-api-panel">家庭 NAS / OpenList</a><a href="#cloud-webdav-panel">WebDAV</a><a href="#cloud-share-url">分享链接</a></aside><div class="cloud-content"><div class="cloud-api-panel" id="cloud-api-panel"><h3>家庭 NAS / OpenList</h3><div class="cloud-connect"><input id="cloud-api-url" type="url" placeholder="https://你的 OpenList 地址" aria-label="OpenList API 地址" autocomplete="off"><input id="cloud-api-token" type="password" placeholder="OpenList API Token（仅本次会话）" aria-label="OpenList API Token" autocomplete="off"><input id="cloud-mount-path" placeholder="填写你自己的挂载路径，例如 /Movies" aria-label="OpenList 存储挂载路径" autocomplete="off"><button id="cloud-api-connect">连接 OpenList</button></div><p id="cloud-api-status" class="catalog-status">连接后可浏览对应挂载目录；缓存清理仅在取得真实容量数据后启用。</p><div class="cloud-connect"><input id="cloud-share-url" placeholder="粘贴网盘分享链接或直链" aria-label="网盘分享链接"><button id="cloud-transfer">识别网盘链接</button></div><div id="cloud-api-list" class="cloud-list"></div></div><div class="cloud-webdav-panel" id="cloud-webdav-panel"><h3>WebDAV 兼容入口</h3><div class="cloud-connect"><input id="cloud-url" type="url" placeholder="https://你的 NAS 或 WebDAV 地址/dav" aria-label="WebDAV 地址" autocomplete="off"><input id="cloud-user" placeholder="用户名（仅本次连接）" aria-label="WebDAV 用户名" autocomplete="off"><input id="cloud-password" type="password" placeholder="密码（仅本次连接）" aria-label="WebDAV 密码" autocomplete="off"><button id="cloud-connect-button">连接 WebDAV</button></div><p id="cloud-status" class="catalog-status">可使用现有 WebDAV 目录浏览。</p><div id="cloud-list" class="cloud-list"></div></div></div></div></section><section class="section subpage-view" id="ktv-view" hidden><h2 class="subpage-title">KTV</h2><p class="catalog-status">KTV 曲库、点歌队列与同步歌词正在独立接入。当前版本不会展示虚构曲库或假装已连接麦克风。</p></section>
</main></div>
<nav class="floating-dock" id="floating-dock" aria-label="VELA 六大入口"><button data-home-page="电视直播"><span>▣</span><b>电视直播</b></button><button data-home-page="影视点播"><span>▧</span><b>影视点播</b></button><button data-home-page="短剧"><span>▤</span><b>短剧</b></button><button data-home-page="YouTube"><span>▶</span><b>YouTube</b></button><button data-home-page="家庭云盘"><span>▥</span><b>云盘</b></button><button data-home-page="KTV"><span>♫</span><b>KTV</b></button></nav>
 <div class="player-overlay" id="player-overlay" hidden><div class="player-window"><div class="player-top"><b id="playing-name" class="visually-hidden">正在播放</b><div class="player-actions"><button id="switch-route" hidden aria-hidden="true" tabindex="-1">切换线路</button><button id="fit-mode-top" type="button" aria-label="切换画面适应方式">适应</button><button id="close-player">✕</button></div></div><video id="video" autoplay playsinline></video><section id="live-playback-dock" class="live-playback-dock" hidden aria-label="直播播放控制"><button id="play-toggle" type="button" aria-label="暂停播放">Ⅱ 暂停</button><span class="live-status" aria-label="直播中">● 直播中</span><b id="live-dock-channel">正在播放</b><div id="route-bar" class="route-bar"></div><button id="fit-mode-dock" type="button" aria-label="切换画面适应方式">适应</button><div class="live-volume-control"><button id="live-volume-toggle" type="button" aria-label="展开音量与静音控制" aria-expanded="false">🔊</button><input id="live-volume-slider" type="range" min="0" max="100" step="5" value="100" aria-label="直播音量"><span id="live-volume-value" aria-live="polite">100%</span></div><button id="live-home-button" type="button" aria-label="退出播放并返回主页">⌂ 主页</button><button id="choose-other-channel" type="button" aria-expanded="false">返回选台</button><span id="player-message" class="playback-status" aria-live="polite"></span></section></div></div>`
const $ = s => document.querySelector(s)
let channels=[], selectedGroup='央视频道', hls=null, hlsModulePromise=null, currentRoutes=[], currentRouteIndex=0, routeLatencies=new Map(), autoRoute=true, currentPage='首页', loadedFeedMode=null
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
let firstFrameWatchdog=null, stallWatchdog=null, activePlaybackMode='live', firstFrameSeen=false
function clearPlaybackWatchdogs(){clearTimeout(firstFrameWatchdog);clearTimeout(stallWatchdog);firstFrameWatchdog=null;stallWatchdog=null}
function armPlaybackWatchdogs(video,sessionToken,mode){
 clearPlaybackWatchdogs();firstFrameSeen=false
 const firstFrameLimit=mode==='live'?12000:20000
 firstFrameWatchdog=setTimeout(()=>{if(playbackSession.isCurrent(sessionToken)&&!firstFrameSeen)failCurrentRoute('线路在 '+Math.round(firstFrameLimit/1000)+' 秒内没有呈现首帧。')},firstFrameLimit)
 const markFirstFrame=()=>{
  if(!playbackSession.isCurrent(sessionToken)||firstFrameSeen)return
  firstFrameSeen=true;clearTimeout(firstFrameWatchdog);firstFrameWatchdog=null
  document.documentElement.classList.remove('first-frame-pending')
  document.documentElement.classList.add('first-frame-confirmed')
  setTimeout(()=>document.documentElement.classList.remove('first-frame-confirmed'),520)
  $('#player-message').textContent='首帧已呈现'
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
  stallWatchdog=setTimeout(()=>{if(playbackSession.isCurrent(sessionToken)&&video.paused===false&&video.readyState<3)failCurrentRoute('播放停滞超过 '+Math.round(stallLimit/1000)+' 秒，正在恢复线路。')},stallLimit)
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
    if(currentPage!=='首页'&&!document.activeElement?.closest('#floating-dock'))document.documentElement.classList.add('dock-idle')
  },2500)
}
const playbackSession = createPlaybackSessionGuard()
const favorites=new Set()
try{const savedFavorites=JSON.parse(localStorage.getItem('vela-favorites')||'[]');if(Array.isArray(savedFavorites))savedFavorites.forEach(name=>{if(typeof name==='string')favorites.add(name)})}catch{}
function parseM3U(raw){
 const lines=raw.replace(/^\uFEFF/,'').split(/\r?\n/), merged=new Map()
 for(let i=0;i<lines.length;i++){const line=lines[i].trim();if(!line.startsWith('#EXTINF:'))continue
 const url=lines.slice(i+1).find(x=>x.trim()&&!x.trim().startsWith('#'))?.trim();if(!url)continue
 const name=normalizeChannelName(line.split(',').slice(1).join(',').trim()||'未命名频道'), key=name.toLocaleLowerCase().replace(/[\s_-]+/g,'').replace(/[（）()]/g,'')
 const item=merged.get(key)
 if(item){if(!item.routes.includes(url))item.routes.push(url)}
 else {const originalGroup=(line.match(/group-title="([^"]*)"/i)||[])[1]||'';merged.set(key,{name,group:normalizeGroup(originalGroup,name),originalGroup,logo:(line.match(/tvg-logo="([^"]*)"/i)||[])[1]||'',url,routes:[url]})}
 }
 return [...merged.values()].filter(channel=>channel.group).map(channel=>({...channel,routes:[...channel.routes]}))
}
function escapeHtml(value){return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))}
function channelMark(name){return String(name||'TV').replace(/[^a-z0-9\u4e00-\u9fff]/gi,'').slice(0,6).toUpperCase()||'TV'}
function compareChannelNames(a,b){const parse=name=>{const m=String(name).match(/CCTV[-_ ]?(\d{1,2})(\+)?/i);return m?{n:Number(m[1]),plus:!!m[2]}:null};const x=parse(a),y=parse(b);if(x&&y)return x.n-y.n||Number(x.plus)-Number(y.plus);if(x)return -1;if(y)return 1;if(/^CGTN/i.test(a)&&!/^CGTN/i.test(b))return -1;if(/^CGTN/i.test(b)&&!/^CGTN/i.test(a))return 1;return String(a).localeCompare(String(b),'zh-CN',{numeric:true,sensitivity:'base'})}
function page(p){
 if(p==='影视点播')p='电影';if(p==='家庭云盘')p='我的网盘'
 currentPage=p
 document.documentElement.classList.toggle('secondary-page',p!=='首页')
 document.documentElement.classList.remove('dock-idle')
 showBrand()
 document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.page===p))
 $('#home-view').hidden=p!=='首页';$('#quick-view').hidden=p!=='首页'
 const livePage=p==='电视直播'||p==='体育赛事'
 if(p==='电视直播')startLiveDock();else stopLiveDock()
 $('#live-view').hidden=!livePage;$('#live-view').classList.toggle('sports-view',p==='体育赛事');$('#catalog-view').hidden=!['电影','电视剧','综艺','动漫','短剧'].includes(p);$('#youtube-view').hidden=p!=='YouTube';$('#cloud-view').hidden=p!=='我的网盘';$('#ktv-view').hidden=p!=='KTV'
 if(!$('#catalog-view').hidden){
  $('#catalog-title').textContent=p==='电影'?'影视点播':p
  if(!vodCatalogModulePromise)vodCatalogModulePromise=import('./vod-catalog.js')
  vodCatalogModulePromise.then(({mountVodCatalog})=>{
   if(currentPage===p&&!$('#catalog-view').hidden)mountVodCatalog(p,$('#catalog-content'))
  }).catch(error=>{
   vodCatalogModulePromise=null
   const root=$('#catalog-content')
   root.innerHTML='<div class="load-error">影视模块加载失败：'+escapeHtml(error?.message||'未知模块错误')+' <button id="retry-vod-module">重新加载</button></div>'
   root.querySelector('#retry-vod-module')?.addEventListener('click',()=>{root.innerHTML='<p class="catalog-status">正在重新加载影视模块…</p>';page(p)},{once:true})
   console.error('[VELA] VOD module load failed',error)
  })
 }
 
 if(p==='电视直播'){loadLive(false,false);openLiveGuide()}
 if(p==='首页')renderHomeResumeShelf()
 if(p==='体育赛事')loadLive(false,true)

}
document.querySelectorAll('[data-page]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.page)))
document.querySelectorAll('[data-home-page]').forEach(b=>b.addEventListener('click',()=>page(b.dataset.homePage)))

attachActivityListeners(document,showBrand)
setTimeout(()=>document.documentElement.classList.add('brand-idle'),3500)
$('#home-search').addEventListener('click',()=>{const search=$('.topbar .search');search.style.display='flex';$('#search').focus()})
$('#home-settings').addEventListener('click',()=>$('#source-settings').click())
$('#live-hotzone').addEventListener('click',openLiveGuide)
function openLiveGuide(){const panel=$('#live-guide');if(!panel)return;panel.hidden=false;panel.classList.add('guide-visible');document.documentElement.classList.toggle('live-guide-over-player',!$('#player-overlay').hidden);$('#choose-other-channel').textContent='收起选台';$('#choose-other-channel').setAttribute('aria-expanded','true')}
function closeLiveGuide(){const panel=$('#live-guide');if(!panel)return;panel.classList.remove('guide-visible');panel.hidden=true;document.documentElement.classList.remove('live-guide-over-player');$('#choose-other-channel').textContent='返回选台';$('#choose-other-channel').setAttribute('aria-expanded','false')}
let lastDockPointer=null

let lastChromePointer=null
let videoFitMode='contain'
function playbackDockHeld(){const dock=$('#live-playback-dock'),menu=$('#route-options');return !!dock&&(dock.matches(':hover')||dock.contains(document.activeElement)||!!(menu&&!menu.hidden))}
function showPlayerChrome(){document.documentElement.classList.remove('player-chrome-hidden','live-playback-dock-hidden');clearTimeout(chromeIdleTimer);if(!$('#player-overlay').hidden)chromeIdleTimer=setTimeout(()=>{if(playbackDockHeld()){showPlayerChrome();return}document.documentElement.classList.add('player-chrome-hidden');if(document.documentElement.classList.contains('live-playback'))document.documentElement.classList.add('live-playback-dock-hidden');if(liveDockActive())document.documentElement.classList.add('live-dock-hidden')},2500)}
function hidePlayerChrome(){clearTimeout(chromeIdleTimer);document.documentElement.classList.add('player-chrome-hidden');if(document.documentElement.classList.contains('live-playback'))document.documentElement.classList.add('live-playback-dock-hidden');if(liveDockActive())document.documentElement.classList.add('live-dock-hidden')}
function syncVideoFitControls(){const label=videoFitMode==='cover'?'铺满':'适应',aria=videoFitMode==='cover'?'切换为适应画面':'切换为铺满画面';for(const id of ['#fit-mode-top','#fit-mode-dock']){const button=$(id);if(button){button.textContent=label;button.setAttribute('aria-label',aria)}}}
function toggleVideoFit(){videoFitMode=videoFitMode==='contain'?'cover':'contain';$('#video').style.objectFit=videoFitMode;syncVideoFitControls()}
for(const id of ['#fit-mode-top','#fit-mode-dock'])$(id).addEventListener('click',event=>{event.stopPropagation();toggleVideoFit();showPlayerChrome()});
$('#play-toggle').addEventListener('click',()=>{const video=$('#video');if(video.paused)video.play().catch(()=>{$('#player-message').textContent='请重新按播放键'});else video.pause();showPlayerChrome()});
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
document.addEventListener('keydown',event=>{if($('#player-overlay').hidden||!document.documentElement.classList.contains('live-playback'))return;if(event.target?.matches('input,textarea,select,[contenteditable="true"]'))return;if(event.key==='m'||event.key==='M'){event.preventDefault();toggleLiveMute();showPlayerChrome()}else if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();setLiveVolume(Math.round($('#video').volume*100)+(event.key==='ArrowUp'?5:-5));showPlayerChrome()}});
$('#video').addEventListener('play',()=>{$('#play-toggle').textContent='Ⅱ 暂停';$('#play-toggle').setAttribute('aria-label','暂停播放')});
$('#video').addEventListener('timeupdate',()=>{const video=$('#video');if(!currentPlaybackMeta||video.paused||!Number.isFinite(video.currentTime)||video.currentTime<1)return;const now=Date.now();if(now-lastHistoryWrite<5000)return;lastHistoryWrite=now;const history=readLocalPlaybackHistory(),key=currentPlaybackMeta.kind+'|'+currentPlaybackMeta.url,record={...currentPlaybackMeta,position:video.currentTime,duration:Number.isFinite(video.duration)?video.duration:0,updatedAt:now};writeLocalPlaybackHistory([record,...history.filter(row=>row.kind+'|'+row.url!==key)])});
renderHomeResumeShelf();
$('#video').addEventListener('pause',()=>{$('#play-toggle').textContent='▶ 播放';$('#play-toggle').setAttribute('aria-label','继续播放')});
$('#live-playback-dock').addEventListener('pointerenter',()=>clearTimeout(chromeIdleTimer));
$('#live-playback-dock').addEventListener('pointerleave',()=>showPlayerChrome());
$('#live-playback-dock').addEventListener('focusin',()=>clearTimeout(chromeIdleTimer));
$('#live-playback-dock').addEventListener('focusout',event=>{if(!event.relatedTarget?.closest('#live-playback-dock'))showPlayerChrome()});
$('#player-overlay').addEventListener('pointermove',event=>{const p={x:event.clientX,y:event.clientY};if(!lastChromePointer){lastChromePointer=p;showPlayerChrome();return}const dx=p.x-lastChromePointer.x,dy=p.y-lastChromePointer.y;if(dx*dx+dy*dy>=64){lastChromePointer=p;showPlayerChrome()}},{passive:true});
$('#player-overlay').addEventListener('pointerdown',()=>showPlayerChrome(),{passive:true});
document.addEventListener('keydown',event=>{if(!$('#player-overlay').hidden&&!['Escape','Backspace','BrowserBack'].includes(event.key))showPlayerChrome()});
function liveDockActive(){return currentPage==='电视直播'}
function hideLiveDock(){document.documentElement.classList.add('live-dock-hidden')}
function armLiveDockTimer(){clearTimeout(chromeIdleTimer);if(liveDockActive())chromeIdleTimer=setTimeout(hideLiveDock,2500)}
function showLiveDock(){if(!liveDockActive())return;document.documentElement.classList.remove('live-dock-hidden');armLiveDockTimer()}
function startLiveDock(){if(!liveDockActive())return;document.documentElement.classList.add('live-dock-active');document.documentElement.classList.remove('live-dock-hidden');showLiveDock()}
function stopLiveDock(){clearTimeout(chromeIdleTimer);document.documentElement.classList.remove('live-dock-active','live-dock-hidden');lastDockPointer=null}
function resetLiveDockTimer(){if(liveDockActive())showLiveDock()}
document.addEventListener('pointermove',event=>{if(!liveDockActive())return;const point={x:event.clientX,y:event.clientY};if(!lastDockPointer){lastDockPointer=point;return}const dx=point.x-lastDockPointer.x,dy=point.y-lastDockPointer.y;if(dx*dx+dy*dy>=64){lastDockPointer=point;if(!$('#player-overlay').hidden)showPlayerChrome();else resetLiveDockTimer()}},{passive:true});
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
function getLiveSourceUrls(sportsOnly=false){
 const {custom,overrides}=readLiveSourceSettings()
 const live=overrides.live||LIVE_URL,sports=overrides.sports||SPORTS_URL
 const urls=sportsOnly?[sports,...custom.filter(x=>x.kind==='sports').map(x=>x.url)]
  :[live,sports,...custom.map(x=>x.url)]
 return [...new Set(urls)]
}
function openSourceManager(){
 const {custom,overrides}=readLiveSourceSettings()
 const list=['出厂直播总源：'+(overrides.live||LIVE_URL),'出厂体育赛事源：'+(overrides.sports||SPORTS_URL),
  ...custom.map(x=>(x.kind==='sports'?'自定义体育':'自定义直播')+'：'+(x.name||x.url)+' · '+x.url)]
 const action=prompt('VELA 源管理\n'+list.join('\n')+'\n\n1 添加直播 M3U\n2 添加体育 M3U\n3 覆盖直播总源\n4 覆盖体育赛事源\n5 恢复两个出厂地址\n6 打开影视源管理\n输入操作编号：')
 if(action==='1'||action==='2'){
  const name=prompt('源名称','我的'+(action==='2'?'体育源':'直播源'));if(name===null)return
  const url=prompt('输入 M3U 地址（HTTP/HTTPS）');if(url===null)return
  try{const parsed=new URL(url.trim());if(!['http:','https:'].includes(parsed.protocol))throw new Error('只接受 HTTP(S)')
   const next=[...custom.filter(x=>x.url!==parsed.href),{name:name.trim()||parsed.hostname,url:parsed.href,kind:action==='2'?'sports':'live'}]
   localStorage.setItem('vela-live-sources',JSON.stringify(next));loadedFeedMode=null;loadLive(true,currentPage==='体育赛事')
  }catch(error){alert('添加失败：'+error.message)}
 }else if(action==='3'||action==='4'){
  const key=action==='3'?'live':'sports',fallback=key==='live'?LIVE_URL:SPORTS_URL
  const url=prompt('输入新的 M3U 地址；留空恢复出厂地址',overrides[key]||fallback);if(url===null)return
  const next={...overrides}
  if(!url.trim())delete next[key]
  else{try{const parsed=new URL(url.trim());if(!['http:','https:'].includes(parsed.protocol))throw new Error('只接受 HTTP(S)');next[key]=parsed.href}catch(error){alert('地址无效：'+error.message);return}}
  localStorage.setItem('vela-live-overrides',JSON.stringify(next));loadedFeedMode=null;loadLive(true,currentPage==='体育赛事')
 }else if(action==='5'){
  if(confirm('恢复出厂直播与体育地址？自定义源会保留。')){localStorage.removeItem('vela-live-overrides');loadedFeedMode=null;loadLive(true,currentPage==='体育赛事')}
 }else if(action==='6'){
  page('电影');document.querySelector('#catalog-content')?.scrollIntoView({behavior:'smooth',block:'start'});setTimeout(()=>document.querySelector('#cms-add')?.focus(),250)
 }
}
$('#source-settings').addEventListener('click',openSourceManager)
function openYouTubeSearch(query){const value=String(query||$('#youtube-keyword').value||'').trim();if(!value){$('#youtube-status').textContent='请输入频道或视频关键词。';return}$('#youtube-keyword').value=value;$('#youtube-status').textContent='正在打开 YouTube 搜索：'+value;window.open('https://www.youtube.com/results?search_query='+encodeURIComponent(value),'_blank','noopener,noreferrer')}
$('#youtube-search-button').addEventListener('click',()=>openYouTubeSearch())
$('#youtube-keyword').addEventListener('keydown',event=>{if(event.key==='Enter')openYouTubeSearch()})
document.querySelectorAll('[data-youtube-query]').forEach(button=>button.addEventListener('click',()=>openYouTubeSearch(button.dataset.youtubeQuery)))
let openListClient=null,openListMount='';let openListCurrent='';
$('#cloud-api-connect').addEventListener('click',async()=>{const status=$('#cloud-api-status'),list=$('#cloud-api-list');try{const baseUrl=$('#cloud-api-url').value.trim(),token=$('#cloud-api-token').value.trim(),mount=$('#cloud-mount-path').value.trim();if(!mount)throw new Error('请填写准确的 OpenList 存储挂载路径');const {OpenListClient}=await import('./openlist-client.js');openListClient=new OpenListClient({baseUrl,token});$('#cloud-api-token').value='';openListMount=mount;openListCurrent=mount;const data=await openListClient.list(mount);status.textContent='OpenList 已连接 · '+(data?.provider||'存储')+' · '+(data?.total??(data?.content||[]).length)+' 项';renderOpenListItems(data?.content||[])}catch(error){openListClient=null;status.textContent='OpenList 连接失败：'+error.message}})
function renderOpenListItems(items){const list=$('#cloud-api-list');list.innerHTML=items.map(item=>{const name=escapeHtml(item.name||'未命名'),path=openListCurrent.replace(/\/+$/,'')+'/'+String(item.name||'').replace(/\//g,'');return '<button class="cloud-entry" data-openlist-path="'+escapeHtml(path)+'" data-openlist-dir="'+(item.is_dir?'1':'0')+'"><b>'+(item.is_dir?'📁':'🎬')+' '+name+'</b><small>'+(item.is_dir?'目录':Math.round((Number(item.size)||0)/1048576)+' MB')+'</small></button>'}).join('')||'<p class="catalog-empty">此目录暂无内容。</p>'}
$('#cloud-api-list').addEventListener('click',async event=>{const card=event.target.closest('[data-openlist-path]');if(!card||!openListClient)return;const path=card.dataset.openlistPath;try{if(card.dataset.openlistDir==='1'){openListCurrent=path;const data=await openListClient.list(path);$('#cloud-api-status').textContent='目录：'+path;renderOpenListItems(data?.content||[])}else{const detail=await openListClient.get(path);const url=detail?.raw_url;if(!url)throw new Error('OpenList 未返回可播放直链');window.dispatchEvent(new CustomEvent('vela:play-vod',{detail:{url,title:detail.name||path,mode:'vod'}}));}}catch(error){$('#cloud-api-status').textContent='读取失败：'+error.message}})
$('#cloud-transfer').addEventListener('click',async()=>{const share=$('#cloud-share-url').value.trim(),status=$('#cloud-api-status');if(!openListClient||!openListMount){status.textContent='请先连接 OpenList 并选择挂载路径。';return}try{const {detectCloudProvider}=await import('./openlist-client.js');const provider=detectCloudProvider(share);if(provider){const result=await openListClient.enqueueDirectTransfer(openListMount,share);status.textContent='已识别 '+provider+' 网盘分享链接；'+result.reason+' 请使用该网盘已授权的 OpenList 驱动/分享导入流程，未伪报转存成功。';return}const result=await openListClient.enqueueDirectTransfer(openListMount,share);status.textContent=result.status==='queued'?'已提交直链离线下载任务到 '+result.cachePath:'转存未完成。'}catch(error){status.textContent='转存失败：'+error.message}})
$('#cloud-connect-button').addEventListener('click',async()=>{const url=$('#cloud-url').value.trim(),user=$('#cloud-user').value,password=$('#cloud-password').value,status=$('#cloud-status'),list=$('#cloud-list');try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol))throw new Error('仅允许 HTTP(S) WebDAV 地址');if(!user||!password)throw new Error('请填写 WebDAV 用户名和密码');status.textContent='正在验证 WebDAV 连接…';const response=await fetch(parsed.href,{method:'PROPFIND',headers:{Authorization:'Basic '+btoa(unescape(encodeURIComponent(user+':'+password))),Depth:'1','Content-Type':'application/xml'},body:'<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>'});if(![200,207].includes(response.status))throw new Error('WebDAV HTTP '+response.status+'；请检查服务端 CORS 与 PROPFIND 权限');const xml=await response.text(),doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.querySelector('parsererror'))throw new Error('服务器返回的 WebDAV XML 无法解析');const entries=[...doc.getElementsByTagNameNS('DAV:','response')].slice(1);list.innerHTML=entries.map(entry=>{const name=entry.getElementsByTagNameNS('DAV:','displayname')[0]?.textContent||'未命名',href=entry.getElementsByTagNameNS('DAV:','href')[0]?.textContent||'';return '<div class="cloud-entry"><b>'+escapeHtml(name)+'</b><small>'+escapeHtml(href)+'</small></div>'}).join('')||'<p class="catalog-empty">已连接，但当前目录没有可列出的子项目。</p>';$('#cloud-user').value='';$('#cloud-password').value='';status.textContent='WebDAV 连接成功 · '+entries.length+' 个目录 / 文件。凭据已从输入框清除，仅用于本次连接。'}catch(error){status.textContent='连接失败：'+error.message}})
$('#go-live').addEventListener('click',()=>page('电视直播'))
function render(){
 const visibleGroups=groups
 const list=channels.filter(c=>c.group===selectedGroup&&(currentPage!=='体育赛事'||['体育频道','赛事'].includes(c.group))&&(!$('#search').value||c.name.toLowerCase().includes($('#search').value.toLowerCase()))).sort((a,b)=>Number(favorites.has(b.name))-Number(favorites.has(a.name))||compareChannelNames(a.name,b.name))
 const all=visibleGroups
 $('#group-list').innerHTML=all.map(g=>'<button class="group-button '+(selectedGroup===g[0]?'selected':'')+'" data-group="'+g[0]+'">'+groupShortLabels[g[0]]+' <small>'+(g[0]==='全部体育'?channels.length:channels.filter(c=>c.group===g[0]).length)+'</small></button>').join('')
 document.querySelectorAll('[data-group]').forEach(b=>b.addEventListener('click',()=>{selectedGroup=b.dataset.group;render()}))
 $('#group-title').textContent=(all.find(g=>g[0]===selectedGroup)||all[0])[1];$('#channel-count').textContent=list.length+' 个频道'
 $('#channel-grid').innerHTML=list.length?list.map(c=>'<div class="channel-card"><button class="channel-play" data-name="'+escapeHtml(c.name)+'" data-routes="'+encodeURIComponent(JSON.stringify(c.routes))+'"><span class="channel-logo"><span class="logo-fallback">'+escapeHtml(channelMark(c.name))+'</span>'+((c.logo||resolveChannelLogo(c.name))?'<img data-logo-src="'+escapeHtml(c.logo||resolveChannelLogo(c.name))+'" data-logo-fallback="'+escapeHtml(c.logo&&resolveChannelLogo(c.name)?resolveChannelLogo(c.name):'')+'" alt="" loading="lazy" decoding="async">':'')+'</span><b>'+escapeHtml(c.name)+'</b>'+(c.routes.length>1?'<small class="route-count">'+c.routes.length+'源</small>':'')+'<i>▶</i></button><button class="favorite-toggle" data-name="'+escapeHtml(c.name)+'" aria-label="收藏频道">'+(favorites.has(c.name)?'★':'☆')+'</button></div>').join(''):'<p>没有找到频道</p>'
 hydrateChannelLogos($('#channel-grid'))
 document.querySelectorAll('.channel-play').forEach(b=>b.addEventListener('click',()=>{const routes=JSON.parse(decodeURIComponent(b.dataset.routes));closeLiveGuide();play(routes[0],b.dataset.name,routes)}))
 document.querySelectorAll('.favorite-toggle').forEach(b=>b.addEventListener('click',()=>{const name=b.dataset.name;if(favorites.has(name))favorites.delete(name);else favorites.add(name);try{localStorage.setItem('vela-favorites',JSON.stringify([...favorites]))}catch{}render()}))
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
function isValidM3u(text){
 return typeof text==='string' && text.trimStart().startsWith('#EXTM3U') && parseM3U(text).length>0
}
function formatLiveUpdateLabel(feeds){
 const stamps=feeds.map(feed=>{
  const raw=(feed.text.match(/^# JIEGEX-UPDATED:\s*(.+)$/m)||[])[1]||''
  const match=raw.match(/(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/)
  return match?match[1]+' '+match[2]:null
 }).filter(Boolean).sort()
 const latest=stamps.at(-1)||'源文件未提供'
 const cached=feeds.some(feed=>feed.fromCache)
 return '最新更新：'+latest+(cached?'（本地缓存）':'')
}
async function loadLive(force=false,sportsOnly=false){
 const mode=sportsOnly?'sports':'all'
 if(loadedFeedMode===mode&&channels.length&&!force){render();return}
 const urls=getLiveSourceUrls(sportsOnly)
 const cached=await Promise.all(urls.map(url=>readSourceCache(url)))
 const cachedFeeds=cached.map((text,index)=>isValidM3u(text)?{url:urls[index],text,fromCache:true}:null).filter(Boolean)
 if(cachedFeeds.length){
  channels=mirrorCctvFiveIntoCctvGroup(mergeLiveFeeds(cachedFeeds.map(feed=>parseM3U(feed.text))))
  loadedFeedMode=mode
  selectedGroup=sportsOnly?'体育频道':groups[0][0]
  $('#live-updated').textContent=formatLiveUpdateLabel(cachedFeeds)
  render()
 }else if(!channels.length){
  $('#channel-grid').innerHTML='<p>正在读取直播列表…</p>'
 }
 const results=await Promise.all(urls.map(async url=>{
  try{return {url,...await fetchTextCached(url,{validate:isValidM3u,invalidMessage:'直播源格式无效或没有有效频道'})}}catch(error){return {url,error}}
 }))
 const feeds=results.filter(result=>typeof result.text==='string'&&result.text.trim())
 if(feeds.length){
  channels=mirrorCctvFiveIntoCctvGroup(mergeLiveFeeds(feeds.map(feed=>parseM3U(feed.text))))
  if(!channels.length)throw new Error('直播源没有解析到可用频道')
  loadedFeedMode=mode
  selectedGroup=sportsOnly?'体育频道':groups[0][0]
  $('#live-updated').textContent=formatLiveUpdateLabel(feeds)
  render()
 }else if(!channels.length){
  const error=results.find(result=>result.error)?.error||new Error('所有内置直播源暂不可用')
  $('#channel-grid').innerHTML='<div class="load-error">直播列表读取失败：'+escapeHtml(error.message)+' <button id="retry">重试</button></div>'
  $('#retry')?.addEventListener('click',()=>loadLive(true,sportsOnly))
 }
}
$('#refresh-live').addEventListener('click',()=>loadLive(true,currentPage==='体育赛事'));$('#search').addEventListener('input',()=>{if(!$('#live-view').hidden)render()})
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
function failCurrentRoute(reason){
 if(!currentRoutes[currentRouteIndex])return
 document.documentElement.classList.remove('first-frame-pending','first-frame-confirmed')
 clearPlaybackWatchdogs()
 routeLatencies.set(currentRoutes[currentRouteIndex],Number.MAX_SAFE_INTEGER)
 if(currentRouteIndex+1<currentRoutes.length){
  const next=currentRouteIndex+1
  $('#player-message').textContent=reason+' 正在自动切换到第 '+(next+1)+' 条线路…'
  play(currentRoutes[next],$('#playing-name').textContent,currentRoutes,activePlaybackMode)
 }else $('#player-message').textContent=reason+'；所有备用线路均已尝试，可手动切换或稍后重试。'
}
function formatRouteLatency(value){
 const latency=Number(value)
 return !Number.isFinite(latency)||latency<=0||latency>=Number.MAX_SAFE_INTEGER?'暂不可用':Math.round(latency)+'ms'
}
function renderRouteBar(){
 const bar=$('#route-bar');if(!bar)return
 const total=currentRoutes.length||1,shown=Math.min(currentRouteIndex+1,total)
 const options=currentRoutes.map((route,i)=>'<button class="route-chip '+(i===currentRouteIndex?'active':'')+'" data-route="'+i+'" aria-label="选择线路 '+(i+1)+'">线路 '+(i+1)+' · '+formatRouteLatency(routeLatencies.get(route))+'</button>').join('')
 bar.innerHTML='<button class="route-summary" id="route-summary" type="button" aria-expanded="false">线路 '+shown+'/'+total+' ▾</button><div class="route-options" id="route-options" hidden>'+options+'</div><button class="route-mode" id="route-mode" type="button">'+(autoRoute?'自动':'手动')+'</button>'
 bar.querySelectorAll('[data-route]').forEach(button=>button.addEventListener('click',()=>{autoRoute=false;$('#route-options').hidden=true;bar.classList.remove('route-menu-open');play(currentRoutes[Number(button.dataset.route)],$('#playing-name').textContent,currentRoutes,activePlaybackMode)}))
 $('#route-summary').addEventListener('click',()=>{const menu=$('#route-options'),open=menu.hidden;menu.hidden=!open;bar.classList.toggle('route-menu-open',open);$('#route-summary').setAttribute('aria-expanded',String(open));showPlayerChrome()})
 $('#route-mode').addEventListener('click',async()=>{autoRoute=!autoRoute;if(autoRoute&&currentRoutes.length>1){const candidates=[...currentRoutes];await Promise.all(candidates.map(async route=>{if(!routeLatencies.has(route)){const latency=await probeRoute(route);if(latency!==null)routeLatencies.set(route,latency)}}));if(!$('#player-overlay').hidden&&autoRoute){const best=[...candidates].sort((x,y)=>(routeLatencies.get(x)??Number.MAX_SAFE_INTEGER)-(routeLatencies.get(y)??Number.MAX_SAFE_INTEGER))[0];renderRouteBar();if(best&&best!==currentRoutes[currentRouteIndex]){play(best,$('#playing-name').textContent,candidates,activePlaybackMode);return}}}renderRouteBar()})
}
async function probeRoute(url){
 const start=performance.now()
 try{const response=await fetch(url,{headers:{Range:'bytes=0-0'},cache:'no-store',signal:AbortSignal.timeout(1800)});if(!response.ok)return null;return Math.round(performance.now()-start)}catch{return null}
}
async function play(url,name,routes=[url],mode='live',meta={}){
 if(!Object.keys(meta).length&&currentPlaybackMeta&&currentPlaybackMeta.kind===(mode==='live'?'live':'vod'))meta=currentPlaybackMeta
 currentPlaybackMeta={kind:mode==='live'?'live':'vod',title:mode==='live'?String(name||''):String(meta.title||name||''),url:String(url),poster:meta.poster||'',year:meta.year||'',episode:meta.episode||'',episodes:Array.isArray(meta.episodes)?meta.episodes.slice(0,80):[],source:meta.source||'',resumePosition:Number(meta.resumePosition)||0,duration:0,position:0,updatedAt:Date.now()}
 clearPlaybackWatchdogs()
 activePlaybackMode=mode
 const sessionToken=playbackSession.begin()
 currentRoutes=routes.length?routes:[url];currentRouteIndex=Math.max(0,currentRoutes.indexOf(url));renderRouteBar()
 const routesForProbe=[...currentRoutes]
 if(autoRoute&&routesForProbe.length>1){
  Promise.all(routesForProbe.map(async route=>{if(!routeLatencies.has(route)){const ms=await probeRoute(route);if(ms!==null)routeLatencies.set(route,ms)}})).then(()=>{
   if(!playbackSession.isCurrent(sessionToken))return
   routesForProbe.sort((a,b)=>(routeLatencies.get(a)??99999)-(routeLatencies.get(b)??99999))
   currentRoutes=routesForProbe
   const best=currentRoutes[0];currentRouteIndex=currentRoutes.indexOf(url);renderRouteBar()
   if(autoRoute&&best&&best!==url&&$('#player-overlay').hidden===false)play(best,name,currentRoutes,mode)
   else if(best===url)$('#player-message').textContent='测速完成 · 已优选最快线路'
  })
 }
 $('#switch-route').hidden=currentRoutes.length<2
 $('#switch-route').textContent='切换线路（'+(currentRouteIndex+1)+'/'+currentRoutes.length+'）'
 const livePlayback=mode==='live'&&currentPage==='电视直播';const v=$('#video');$('#player-overlay').hidden=false;$('#live-playback-dock').hidden=!livePlayback;$('#live-dock-channel').textContent=name;document.documentElement.classList.toggle('live-playback',livePlayback);document.documentElement.classList.remove('live-playback-dock-hidden');videoFitMode='contain';v.style.objectFit=videoFitMode;syncVideoFitControls();document.documentElement.classList.remove('player-chrome-hidden');document.documentElement.classList.remove('first-frame-confirmed');document.documentElement.classList.add('first-frame-pending');showPlayerChrome();showBrand();if(livePlayback){showLiveDock();$('#live-empty').hidden=true;if(window.velaWindow&&!playbackWindowState)playbackWindowState=await window.velaWindow.enterPlayback()}$('#playing-name').textContent=name;$('#player-message').textContent='正在连接线路 '+(currentRouteIndex+1)+'/'+currentRoutes.length+'…'
 if(hls){hls.destroy();hls=null}v.onerror=null;v.onloadeddata=null;v.onplaying=null;v.onwaiting=null;v.pause();v.removeAttribute('src');v.load()
 armPlaybackWatchdogs(v,sessionToken,mode)
 v.onerror=()=>failCurrentRoute('当前线路解码或网络错误。')
 if(Number(meta.resumePosition)>0)v.addEventListener('loadedmetadata',()=>{if(Number.isFinite(v.duration)&&meta.resumePosition<v.duration-10)v.currentTime=meta.resumePosition},{once:true})
 const nativeHls=v.canPlayType('application/vnd.apple.mpegurl')
 if(nativeHls){v.src=url;v.play().catch(()=>$('#player-message').textContent='请按播放键开始观看');return}
 let Hls
 try{Hls=await loadHlsEngine()}catch{if(playbackSession.isCurrent(sessionToken))$('#player-message').textContent='播放器组件加载失败，请稍后重试。';return}
 if(!playbackSession.isCurrent(sessionToken))return
 if(Hls.isSupported()){
  const profile=webPlaybackProfile(mode)
  hls=new Hls({enableWorker:true,lowLatencyMode:profile.lowLatencyMode,liveSyncDurationCount:profile.liveSyncDurationCount,liveMaxLatencyDurationCount:profile.liveMaxLatencyDurationCount,maxBufferLength:profile.maxBufferLength,maxMaxBufferLength:profile.maxMaxBufferLength,maxBufferSize:profile.targetMiB*1024*1024,backBufferLength:profile.backBufferLength,capLevelToPlayerSize:true})
  hls.loadSource(url);hls.attachMedia(v)
  hls.on(Hls.Events.MANIFEST_PARSED,()=>v.play().catch(()=>$('#player-message').textContent='请按播放键开始观看'))
  hls.on(Hls.Events.ERROR,(_,d)=>{if(d.fatal)failCurrentRoute('当前线路播放失败。')})
  $('#player-message').textContent='智能直播缓冲 · '+profile.tier+' 设备档位'
 }else $('#player-message').textContent='当前设备不支持 HLS，请使用支持 HLS 的浏览器或原生播放器。'
}

function readLocalPlaybackHistory(){try{const value=JSON.parse(localStorage.getItem('vela-playback-history')||'[]');return Array.isArray(value)?value.filter(row=>row&&typeof row.url==='string'&&/^https?:\/\//i.test(row.url)):[]}catch{return []}}
function writeLocalPlaybackHistory(rows){try{localStorage.setItem('vela-playback-history',JSON.stringify(rows.slice(0,30)))}catch{}}
function recordPlaybackStarted(video){if(!currentPlaybackMeta||!video||video.readyState<2)return;const history=readLocalPlaybackHistory(),record={...currentPlaybackMeta,duration:Number.isFinite(video.duration)?video.duration:0,position:Number.isFinite(video.currentTime)?video.currentTime:0,updatedAt:Date.now()};const key=record.kind+'|'+record.url;writeLocalPlaybackHistory([record,...history.filter(row=>row.kind+'|'+row.url!==key)]);renderHomeResumeShelf()}
function renderHomeResumeShelf(){const shelf=$('#home-resume-shelf');if(!shelf)return;const history=readLocalPlaybackHistory(),vod=history.find(row=>row.kind==='vod'&&row.position>30&&(!row.duration||row.position<row.duration-20)),live=history.find(row=>row.kind==='live');if(!vod&&!live){shelf.hidden=true;shelf.innerHTML='';return}shelf.hidden=false;shelf.innerHTML='<div class="home-resume-head"><div><small>VELA · 本机观看记录</small><h2>接着看</h2></div><span>仅显示本机真实播放记录</span></div><div class="home-resume-cards">'+(vod?'<button type="button" class="home-resume-card continue-card" data-home-resume="vod"><span class="resume-art">'+(vod.poster?'<img src="'+escapeHtml(vod.poster)+'" alt="">':'<i>▶</i>')+'</span><span class="resume-copy"><b>'+escapeHtml(vod.title||'继续观看')+'</b><small>'+escapeHtml(vod.episode||'上次播放')+' · '+(vod.duration?Math.min(100,Math.round(vod.position/vod.duration*100))+'%':'已开始播放')+'</small><em>继续播放 →</em></span></button>':'')+(live?'<button type="button" class="home-resume-card recent-live-card" data-home-resume="live"><span class="resume-art"><i>◉</i></span><span class="resume-copy"><b>最近观看频道</b><small>'+escapeHtml(live.title||'电视直播')+'</small><em>回到频道 →</em></span></button>':'')+'</div>';shelf.querySelectorAll('[data-home-resume]').forEach(button=>button.addEventListener('click',()=>{const record=button.dataset.homeResume==='vod'?vod:live;if(!record)return;if(record.kind==='live'){page('电视直播');play(record.url,record.title,[record.url],'live')}else{page('电影');openUnifiedVodDetail({title:record.title,year:record.year,poster:record.poster,source:record.source,episodes:Array.isArray(record.episodes)&&record.episodes.length?record.episodes:[{name:record.episode||'继续观看',url:record.url}],resumeUrl:record.url,resumePosition:record.position})}}))}
function openUnifiedVodDetail(item){const routes=Array.isArray(item.episodes)&&item.episodes.length?item.episodes:(item.routes||[]).map((url,i)=>({name:'线路 '+(i+1),url}));const usable=routes.filter(row=>/^https?:\/\//i.test(row.url||''));if(!usable.length)return;document.querySelector('.vela-unified-detail')?.remove();const resumeIndex=item.resumeUrl?Math.max(0,usable.findIndex(row=>row.url===item.resumeUrl)):0;const poster=item.poster?'<img class="vod-detail-backdrop-image" src="'+escapeHtml(item.poster)+'" alt="">':'';const rows=usable.map((row,i)=>'<button type="button" data-detail-play="'+i+'">'+escapeHtml(row.name||('线路 '+(i+1)))+'<small>播放</small></button>').join('');document.body.insertAdjacentHTML('beforeend','<div class="vod-detail-overlay vela-unified-detail"><button class="vod-detail-dismiss" data-detail-close aria-label="关闭详情"></button><section class="vod-detail-panel"><div class="vod-detail-backdrop">'+poster+'<div class="vod-detail-backdrop-shade"></div></div><div class="vod-detail-topline"><span>VELA · CONTENT DETAIL</span><button data-detail-close aria-label="关闭">×</button></div><div class="vod-detail-copy"><small>影视详情 · '+escapeHtml(item.source||'当前来源')+'</small><h2>'+escapeHtml(item.title||'未命名内容')+'</h2><p>'+escapeHtml(item.year||'')+' · '+usable.length+' 条真实可播放线路</p><button class="vod-detail-play" type="button" data-detail-play="'+resumeIndex+'">▶ '+(item.resumeUrl?'继续观看':'立即播放')+'</button></div><div class="vod-detail-rail"><div class="vod-detail-rail-heading"><b>选集与线路</b><span>仅显示当前来源返回的真实地址</span></div><div class="vod-detail-route-track">'+rows+'</div></div></section></div>');const overlay=document.querySelector('.vela-unified-detail');overlay.addEventListener('click',event=>{if(event.target.closest('[data-detail-close]')){overlay.remove();return}const button=event.target.closest('[data-detail-play]');if(!button)return;const row=usable[Number(button.dataset.detailPlay)];if(!row)return;window.dispatchEvent(new CustomEvent('vela:play-vod',{detail:{url:row.url,title:item.title+' · '+(row.name||'播放'),itemTitle:item.title,poster:item.poster,year:item.year,episode:row.name,episodes:usable,resumePosition:row.url===item.resumeUrl?Number(item.resumePosition)||0:0,source:item.source}}));overlay.remove()})}
window.addEventListener('vela:show-vod-detail',event=>openUnifiedVodDetail(event.detail||{}));

window.addEventListener('vela:play-vod',event=>{const detail=event.detail||{};if(detail.url)play(detail.url,detail.title||'影视播放',[detail.url],'vod',{title:detail.itemTitle||detail.title,poster:detail.poster,year:detail.year,episode:detail.episode,episodes:detail.episodes,source:detail.source,resumePosition:detail.resumePosition})})
async function close(){clearTimeout(chromeIdleTimer);lastChromePointer=null;$('#live-playback-dock').hidden=true;document.documentElement.classList.remove('player-chrome-hidden','live-playback-dock-hidden','live-playback','first-frame-pending','first-frame-confirmed');clearPlaybackWatchdogs();playbackSession.invalidate();clearTimeout(chromeIdleTimer);document.documentElement.classList.remove('live-dock-hidden');if(hls){hls.destroy();hls=null}const v=$('#video');v.pause();v.removeAttribute('src');v.load();const savedWindowState=playbackWindowState;playbackWindowState=null;if(savedWindowState&&window.velaWindow)await window.velaWindow.restoreWindow(savedWindowState);$('#player-overlay').hidden=true;showBrand();if(currentPage==='电视直播'||currentPage==='体育赛事'){$('#live-empty').hidden=false;if(currentPage==='电视直播')openLiveGuide()}}
async function returnToVelaHome(){if(!$('#player-overlay').hidden)await close();closeLiveGuide();page('首页');showBrand()}
$('#live-home-button').addEventListener('click',()=>{void returnToVelaHome()})
$('#close-player').addEventListener('click',()=>{void close()})
$('#choose-other-channel').addEventListener('click',()=>{if($('#live-guide').hidden)openLiveGuide();else closeLiveGuide()})
document.addEventListener('pointerdown',event=>{const panel=$('#live-guide');if(!panel.hidden&&!$('#player-overlay').hidden&&!panel.contains(event.target)&&!$('#choose-other-channel').contains(event.target))closeLiveGuide()},{capture:true})
$('#switch-route').addEventListener('click',()=>{if(currentRoutes.length<2)return;autoRoute=false;currentRouteIndex=(currentRouteIndex+1)%currentRoutes.length;play(currentRoutes[currentRouteIndex],$('#playing-name').textContent,currentRoutes,activePlaybackMode)})
document.addEventListener('keydown',e=>{if(e.key==='Home'&&!e.target?.matches('input,textarea,select,[contenteditable="true"]')){e.preventDefault();void returnToVelaHome();return}if(['Escape','Backspace','BrowserBack'].includes(e.key)){if(!$('#live-guide').hidden){e.preventDefault();closeLiveGuide();return}if(!$('#player-overlay').hidden){e.preventDefault();if(!document.documentElement.classList.contains('live-dock-hidden'))hideLiveDock();else void close();return}}if(e.key==='ArrowLeft'&&!$('#live-view').hidden&&(e.target===document.body||!$('#player-overlay').hidden)){e.preventDefault();openLiveGuide();}if(e.key==='/'&&document.activeElement!==$('#search')){$('#search').focus();e.preventDefault()}})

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
