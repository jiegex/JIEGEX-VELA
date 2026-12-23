import { fetchTextCached } from './source-cache.js'

const CATALOGS = {
  '电影': { path: 'trending/movie/day', type: 'movie' },
  '电视剧': { path: 'trending/tv/day', type: 'tv' },
  '综艺': { path: 'discover/tv', type: 'tv', params: { with_genres: '10764,10767', sort_by: 'popularity.desc' } },
  '动漫': { path: 'discover/tv', type: 'tv', params: { with_genres: '16', sort_by: 'popularity.desc' } },
  '短剧': { path: 'trending/tv/day', type: 'tv' }
};
const TMDB = 'https://api.themoviedb.org/3';
const IMAGE = 'https://image.tmdb.org/t/p/w500';
const DEFAULT_VOD_MANIFEST_URL = 'https://vela.jiegex.workers.dev/vod.json';
const getVodManifestUrl = () => { try { return localStorage.getItem('vela-vod-manifest-override') || DEFAULT_VOD_MANIFEST_URL; } catch { return DEFAULT_VOD_MANIFEST_URL; } };
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const readKey = () => { try { return localStorage.getItem('vela-tmdb-token') || ''; } catch { return ''; } };
const readCustom = () => { try { const v=JSON.parse(localStorage.getItem('vela-cms-sources')||'[]'); return Array.isArray(v)?v.filter(x=>x&&typeof x.api==='string').map(x=>({...x,type:'cms'})):[]; } catch { return []; } };
const readLocalSources=()=>{try{const v=JSON.parse(localStorage.getItem('vela-vod-local-sources')||'[]');return Array.isArray(v)?v.filter(x=>x&&['cms','m3u','xtream','uz'].includes(x.type)):[]}catch{return []}};
let localIndexDbPromise;
function openLocalIndexDb(){if(typeof indexedDB==='undefined')return Promise.resolve(null);if(!localIndexDbPromise)localIndexDbPromise=new Promise(resolve=>{const req=indexedDB.open('vela-vod-local-index',1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('indexes'))req.result.createObjectStore('indexes',{keyPath:'id'})};req.onsuccess=()=>resolve(req.result);req.onerror=()=>resolve(null)});return localIndexDbPromise}
async function saveLocalM3u(name,content){const db=await openLocalIndexDb();if(!db)throw new Error('本机不支持 IndexedDB');const id='m3u-'+Date.now()+'-'+Math.random().toString(36).slice(2,7);await new Promise((resolve,reject)=>{const tx=db.transaction('indexes','readwrite');tx.objectStore('indexes').put({id,name,content});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});const list=readLocalSources();list.push({id,type:'m3u',name});localStorage.setItem('vela-vod-local-sources',JSON.stringify(list))}
async function readLocalM3u(id){const db=await openLocalIndexDb();if(!db)return '';return new Promise(resolve=>{try{const req=db.transaction('indexes','readonly').objectStore('indexes').get(id);req.onsuccess=()=>resolve(req.result?.content||'');req.onerror=()=>resolve('')}catch{resolve('')}})}
function saveLocalSource(source){const list=readLocalSources().filter(x=>x.id!==source.id);list.push(source);localStorage.setItem('vela-vod-local-sources',JSON.stringify(list))}
function titleMatch(item,title,year){const norm=v=>String(v||'').toLowerCase().replace(/[\s·•:：,，.。!！?？'\"“”‘’()（）【】\[\]_-]/g,'');const a=norm(item.title),b=norm(title),itemYear=String(item.year||'').match(/\d{4}/)?.[0]||'';return !!a&&!!b&&(a.includes(b)||b.includes(a))&&(!year||!itemYear||itemYear===String(year))}
function parseM3uVod(text,name){const lines=String(text||'').replace(/^\uFEFF/,'').split(/\r?\n/),items=[];for(let i=0;i<lines.length;i++){const line=lines[i].trim();if(!line.startsWith('#EXTINF:'))continue;const url=lines.slice(i+1).find(x=>x.trim()&&!x.trim().startsWith('#'))?.trim();if(!/^https?:\/\//i.test(url||''))continue;const title=line.split(',').slice(1).join(',').trim();const year=(line.match(/(?:19|20)\d{2}/)||[])[0]||'';if(title)items.push({id:url,title,year,source:name,routes:[url]})}return items}
async function tmdb(path, token, params={}) {
  const url = new URL(TMDbPath(path));
  Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,v));
  const response = await fetch(url, { headers: { Authorization: 'Bearer '+token, Accept: 'application/json' } });
  if (!response.ok) throw new Error('影视榜单 HTTP '+response.status);
  return response.json();
}
function TMDbPath(path) { return TMDB+'/'+path; }
function normalizeCmsRows(payload) {
  const rows = payload?.list || payload?.data?.list || payload?.data || [];
  return (Array.isArray(rows)?rows:[]).map(x=>({
    id:String(x.vod_id??x.id??''),
    title:x.vod_name??x.title??'未命名影片',
    poster:x.vod_pic??x.pic??'',
    year:Number(String(x.vod_year??'').match(/\d{4}/)?.[0]||0),
    rating:x.vod_score??x.score??'',
    overview:x.vod_blurb??x.vod_content??x.content??'',
    source:x.__source||'CMS',
    raw:x
  })).filter(x=>x.id);
}
function cmsUrl(api, params) {
  const url = new URL(api);
  Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,v));
  return url.toString();
}
async function searchCms(source,keyword,year){
 let lastError;
 for(const action of ['videolist','list']){try{const response=await fetch(cmsUrl(source.api,{ac:action,wd:keyword}),{headers:{Accept:'application/json'}});if(!response.ok)throw new Error((source.name||'CMS')+' HTTP '+response.status);const rows=normalizeCmsRows(await response.json()).filter(x=>titleMatch(x,keyword,year));if(rows.length)return rows.map(x=>({...x,source:source.name||'CMS',__api:source.api}))}catch(error){lastError=error}}
 if(lastError)throw lastError;return [];
}
async function searchLocalSources(title,year){
 const sources=[...readCustom(),...readLocalSources()],unique=[...new Map(sources.map((x,i)=>[x.id||x.api||x.url||x.baseUrl||String(i),x])).values()];
 const settled=await Promise.allSettled(unique.map(async source=>{
  if(source.type==='cms'||source.api)return searchCms(source,title,year);
  if(source.type==='m3u'){const body=source.id?await readLocalM3u(source.id):(await fetch(source.url)).text();if(!body)throw new Error('M3U 索引为空');return parseM3uVod(body,source.name||'M3U').filter(x=>titleMatch(x,title,year))}
  if(source.type==='xtream'){const api=new URL(source.baseUrl);api.pathname=api.pathname.replace(/\/$/,'')+'/player_api.php';api.search=new URLSearchParams({username:source.username,password:source.password,action:'get_vod_streams'}).toString();const response=await fetch(api,{headers:{Accept:'application/json'}});if(!response.ok)throw new Error('Xtream HTTP '+response.status);const rows=await response.json();if(!Array.isArray(rows))throw new Error('Xtream VOD 列表格式无效');return rows.filter(x=>titleMatch({title:x.name,year:x.year||x.releaseDate},title,year)).map(x=>({id:String(x.stream_id),title:x.name,year:x.year||'',poster:x.stream_icon||'',source:source.name||'Xtream',routes:[new URL('movie/'+encodeURIComponent(source.username)+'/'+encodeURIComponent(source.password)+'/'+x.stream_id+'.'+(x.container_extension||'mp4'),source.baseUrl.replace(/\/$/,'')+'/').href]}))}
  if(source.type==='uz'){const response=await fetch(source.url,{headers:{Accept:'application/json,audio/x-mpegurl,text/plain,*/*'}});if(!response.ok)throw new Error('UZ HTTP '+response.status);const body=await response.text();if(body.trimStart().startsWith('#EXTM3U'))return parseM3uVod(body,source.name||'UZ').filter(x=>titleMatch(x,title,year));const payload=JSON.parse(body),rows=payload.list||payload.data?.list||payload.data||payload.items||[];return (Array.isArray(rows)?rows:[]).map(x=>({id:String(x.vod_id??x.id??''),title:x.vod_name??x.name??x.title??'',year:String(x.vod_year??x.year??'').match(/\d{4}/)?.[0]||'',poster:x.vod_pic??x.pic??'',source:source.name||'UZ',routes:extractRoutes({list:[x]})})).filter(x=>x.routes.length&&titleMatch(x,title,year))}
  return [];
 }));
 return {items:settled.flatMap(x=>x.status==='fulfilled'?x.value:[]),failed:settled.filter(x=>x.status==='rejected').length,total:unique.length};
}
async function verifyAndPlay(routes, title, status) {
  const unique=[...new Set(routes)].filter(x=>/^https?:\/\//i.test(x));
  if(!unique.length){status.textContent='此影片没有解析到可用的直连播放地址。';return;}
  status.textContent='正在并行测速 '+unique.length+' 条线路…';
  const checks=await Promise.all(unique.map(async url=>{
    const start=performance.now();
    try {
      const r=await fetch(url,{method:'GET',headers:{Range:'bytes=0-0'},mode:'cors'});
      if(!r.ok && r.status!==206) throw new Error('HTTP '+r.status);
      return {url,ms:performance.now()-start};
    } catch { return {url,ms:Infinity}; }
  }));
  const ordered=checks.sort((a,b)=>a.ms-b.ms);
  const winner=ordered.find(x=>Number.isFinite(x.ms))?.url || unique[0];
  status.textContent=Number.isFinite(ordered[0]?.ms)?'已选响应最快线路，正在打开播放器…':'浏览器无法跨域测速，按源站顺序尝试首条线路…';
  window.dispatchEvent(new CustomEvent('vela:play-vod',{detail:{url:winner,title}}));
}
function extractRoutes(detail) {
  const rows=detail?.list||detail?.data?.list||detail?.data||[];
  const item=Array.isArray(rows)?rows[0]:rows;
  const text=item?.vod_play_url||'';
  const found=[];
  for(const part of String(text).split(/[$#|]+/)){
    const candidate=part.includes('$')?part.slice(part.lastIndexOf('$')+1):part;
    if(/^https?:\/\//i.test(candidate.trim()))found.push(candidate.trim());
  }
  return [...new Set(found)];
}
async function openCmsItem(item,status){
 status.textContent='正在读取真实播放线路…'
 try{let routes=Array.isArray(item.routes)?item.routes:[];if(!routes.length){const response=await fetch(cmsUrl(item.__api,{ac:'detail',ids:item.id}),{headers:{Accept:'application/json'}});if(!response.ok)throw new Error('详情 HTTP '+response.status);routes=extractRoutes(await response.json())}if(!routes.length)throw new Error('该片目详情没有返回真实播放地址');window.dispatchEvent(new CustomEvent('vela:show-vod-detail',{detail:{title:item.title,year:item.year||'',poster:item.poster||'',source:item.source||'本机点播源',routes:routes.map((url,index)=>({name:'线路 '+(index+1),url}))}}));status.textContent='已读取 '+routes.length+' 条真实播放线路。'}catch(error){status.textContent='详情读取失败：'+error.message}
}
function renderCards(items, kind) {
  if(!items.length)return '<p class="catalog-empty">当前没有可展示的内容。请配置公开榜单凭据或添加 CMS 源。</p>';
  return items.map(item=>{
    const title=item.title||item.name||'未命名';
    const poster=item.poster_path?IMAGE+item.poster_path:item.poster||'';
    const rating=item.vote_average?Number(item.vote_average).toFixed(1):(item.rating||'');
    const year=(item.release_date||item.first_air_date||'').slice(0,4)||item.year||'';
    return '<button class="vod-card" data-id="'+esc(item.id||'')+'" data-year="'+esc(year)+'" data-kind="'+kind+'" aria-label="查找播放源 '+esc(title)+'">'+
      '<span class="vod-poster">'+(poster?'<img loading="lazy" src="'+esc(poster)+'" alt="'+esc(title)+'">':'<span class="vod-fallback">VELA</span>')+
      (rating?'<i class="vod-rating">★ '+esc(rating)+'</i>':'')+'</span><b>'+esc(title)+'</b><small>'+esc(year)+'</small></button>';
  }).join('');
}
function catalogFreshnessLabel(generatedAt){
  const timestamp=Date.parse(generatedAt||'');
  if(!Number.isFinite(timestamp))return '更新时间未知';
  const ageHours=(Date.now()-timestamp)/36e5;
  const updated=new Date(timestamp).toLocaleString();
  return ageHours>24?'目录超过24小时未更新 · '+updated:'更新于 '+updated;
}
export function mountVodCatalog(category, root) {
  if(root.dataset.category===category && root.dataset.ready==='1'){mountVodSearch(category,root);return;}
  root.dataset.category=category;root.dataset.ready='1';
  const config=CATALOGS[category]||CATALOGS['电影'];
  root.innerHTML='<div class="catalog-toolbar"><div><button id="vod-refresh">↻ 刷新榜单</button><button id="vod-settings">⚙ 榜单设置</button><button id="cms-add">＋ 导入 CMS</button><button id="xtream-add">＋ 导入 Xtream</button><button id="uz-add">＋ 导入 UZ</button><button id="m3u-import">＋ 导入 M3U 文件</button><button id="m3u-url-add">＋ 添加 M3U 地址</button><input id="vod-m3u-file" type="file" accept=".m3u,.m3u8,.txt" hidden></div></div><p class="catalog-note" id="vod-source-truth">当前未绑定点播源，仅展示发现片单。<b>导入 CMS / M3U / Xtream / UZ 源</b>；海报不代表可播放。</p><div class="vod-featured" id="vod-featured"><div class="vod-featured-copy"><span>VELA · 精选推荐</span><b>将焦点移至海报，查看影片详情</b></div></div><p class="catalog-status" id="vod-status">正在读取每日公开榜单…</p><div class="vod-grid" id="vod-grid"></div>';
  const status=root.querySelector('#vod-status'), grid=root.querySelector('#vod-grid');
  async function load() {
    const token=readKey();
    status.dataset.state='loading';status.textContent=category==='短剧'?'正在加载短剧海报…':'正在读取每日公开榜单…';
    if(category==='短剧')grid.innerHTML='<div class="shortdrama-poster-skeleton" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
    try {
      if(token){
        const params={language:'zh-CN',...(config.params||{})};
        const payload=await tmdb(config.path,token,params);
        const items=(payload.results||[]).map(x=>({...x,title:x.title||x.name}));
        grid.innerHTML=renderCards(items,'public');
        status.textContent='每日公开榜单 · '+items.length+' 项 · TMDB 高级增强';
        return;
      }
      let items=[];
      let freshness='';
      try {
        const {text}=await fetchTextCached('/data/daily-catalog.json');
        const data=JSON.parse(text);
        items=data.categories?.[category]||[];
        if(items.length) freshness=catalogFreshnessLabel(data.generatedAt);
      } catch {}
      if(!items.length && ['电影','电视剧','综艺','短剧'].includes(category)){
        try {
          const kind=category==='电影'?'movie':'series';
          const extra=category==='综艺'?'genre=Reality':category==='短剧'?'genre=Short':'';
          const suffix=extra?'/'+extra:'';
          const response=await fetch('https://cinemeta-catalogs.strem.io/top/catalog/'+kind+'/top'+suffix+'.json');
          if(response.ok){
            const data=await response.json();
            items=(data.metas||[]).map(row=>({id:row.imdb_id||row.id,title:row.name||'',
              poster:row.poster||'',rating:row.imdbRating||'',year:(row.releaseInfo||'').slice(0,4),
              overview:row.description||''}));
          }
        } catch {}
      }
      if(!items.length && category==='动漫'){
        try {
          const response=await fetch('https://kitsu.io/api/edge/trending/anime?page%5Blimit%5D=40');
          if(response.ok){
            const data=await response.json();
            items=(data.data||[]).map(row=>{
              const a=row.attributes||{},poster=a.posterImage||{};
              return {id:row.id,title:a.canonicalTitle||a.titles?.en||'Anime',
                poster:poster.large||poster.original||'',rating:a.averageRating?String((Number(a.averageRating)/10).toFixed(1)):'',
                year:(a.startDate||'').slice(0,4),overview:a.synopsis||''};
            });
          }
        } catch {}
      }
      if(!items.length && ['电视剧','综艺','短剧'].includes(category)){
        try {
          const date=new Date().toISOString().slice(0,10);
          const response=await fetch('https://api.tvmaze.com/schedule?country=US&date='+date);
          if(response.ok){
            const data=await response.json();
            items=data.map(row=>{
              const show=row.show||{},img=show.image||{};
              return {id:String(show.id||''),title:show.name||'',poster:img.original||img.medium||'',
                rating:show.rating?.average?String(show.rating.average):'',year:(show.premiered||'').slice(0,4),
                overview:(show.summary||'').replace(/<[^>]*>/g,''),genres:show.genres||[]};
            });
            if(category==='综艺')items=items.filter(x=>(x.genres||[]).some(g=>['Talk Show','Game Show','Variety'].includes(g)));
            if(category==='短剧')items=items.filter(x=>(x.genres||[]).some(g=>g==='Drama'));
          }
        } catch {}
      }
      grid.innerHTML=renderCards(items,'public');
      status.dataset.state=items.length?'ready':'empty';
      status.textContent=items.length?'公开上游目录 · '+items.length+' 项'+(freshness?' · '+freshness:''):(category==='短剧'?'暂无短剧内容。可稍后刷新，或使用下方自定义 CMS 源搜索。':'公开榜单暂无内容；可使用自定义 CMS 源搜索。');
    } catch(error){status.dataset.state='error';grid.innerHTML='<p class="catalog-empty">目录暂时无法显示。</p>';status.textContent='加载失败：'+error.message+'。请检查网络后重试，或使用自定义 CMS 源搜索。';}
  }
  root.querySelector('#vod-refresh').addEventListener('click',load);
  root.querySelector('#vod-settings').addEventListener('click',()=>{
    const value=prompt('输入 TMDB Read Access Token（仅保存在本机浏览器）',readKey());
    if(value!==null){try{localStorage.setItem('vela-tmdb-token',value.trim())}catch{}load();}
  });
  root.querySelector('#cms-add').addEventListener('click',()=>{
   const api=prompt('标准 CMS V10 JSON API 地址（设备本地直连）');if(!api)return;
   try{const url=new URL(api.trim());if(!['http:','https:'].includes(url.protocol))throw new Error('只允许 HTTP(S)');const name=prompt('源名称',url.hostname)||url.hostname;saveLocalSource({id:'cms-'+url.href,type:'cms',name,api:url.href});refreshSourceTruth();status.textContent='已在本机保存 CMS 源：'+name}catch(error){status.textContent='导入失败：'+error.message}
  });
  root.querySelector('#xtream-add').addEventListener('click',()=>{
   const baseUrl=prompt('Xtream 服务地址（例如 https://host:port）');if(!baseUrl)return;const username=prompt('Xtream 用户名');if(!username)return;const password=prompt('Xtream 密码');if(password===null)return;
   try{const url=new URL(baseUrl);if(!['http:','https:'].includes(url.protocol))throw new Error('只允许 HTTP(S)');const name=prompt('源名称',url.hostname)||url.hostname;saveLocalSource({id:'xtream-'+url.href+'-'+username,type:'xtream',name,baseUrl:url.href.replace(/\/$/,''),username,password});refreshSourceTruth();status.textContent='Xtream 凭据仅保存在当前设备本机存储。'}catch(error){status.textContent='导入失败：'+error.message}
  });
  root.querySelector('#uz-add').addEventListener('click',()=>{
   const url=prompt('UZ 源地址（支持 M3U 或 JSON 索引）');if(!url)return;try{const parsed=new URL(url.trim());if(!['http:','https:'].includes(parsed.protocol))throw new Error('只允许 HTTP(S)');const name=prompt('源名称',parsed.hostname)||parsed.hostname;saveLocalSource({id:'uz-'+parsed.href,type:'uz',name,url:parsed.href});refreshSourceTruth();status.textContent='已保存 UZ 源入口；索引由本机直接读取。'}catch(error){status.textContent='导入失败：'+error.message}
  });
  root.querySelector('#m3u-import').addEventListener('click',()=>root.querySelector('#vod-m3u-file').click());
  root.querySelector('#m3u-url-add').addEventListener('click',()=>{
   const url=prompt('M3U 点播索引地址（由当前设备直接读取）');if(!url)return;
   try{const parsed=new URL(url.trim());if(!['http:','https:'].includes(parsed.protocol))throw new Error('只允许 HTTP(S)');const name=prompt('源名称',parsed.hostname)||parsed.hostname;saveLocalSource({id:'m3u-url-'+parsed.href,type:'m3u',name,url:parsed.href});refreshSourceTruth();status.textContent='已保存 M3U 地址；检索时由本机直接读取。'}catch(error){status.textContent='添加失败：'+error.message}
  });
  root.querySelector('#vod-m3u-file').addEventListener('change',async event=>{const file=event.target.files?.[0];if(!file)return;try{const body=await file.text();if(!body.trimStart().startsWith('#EXTM3U'))throw new Error('不是有效 M3U 文件');await saveLocalM3u(file.name,body);refreshSourceTruth();status.textContent='M3U 索引已保存在本机 IndexedDB。'}catch(error){status.textContent='导入失败：'+error.message}finally{event.target.value=''}});
  function updateFeatured(card) {
    if(!card)return;
    const featured=root.querySelector('#vod-featured');
    const title=card.querySelector('b')?.textContent||'VELA 精选';
    const poster=card.querySelector('.vod-poster img')?.src||'';
    featured.innerHTML=(poster?'<img class="vod-featured-image" src="'+esc(poster)+'" alt="">':'')+
      '<div class="vod-featured-copy"><span>VELA · '+esc(category)+'</span><b>'+esc(title)+'</b><small>选择后匹配可用播放源</small></div>';
  }
  root.addEventListener('focusin',event=>updateFeatured(event.target.closest('.vod-card')));
  root.addEventListener('pointerover',event=>updateFeatured(event.target.closest('.vod-card')));
  const sourceTruth=root.querySelector('#vod-source-truth');
  function refreshSourceTruth(){const count=readCustom().length+readLocalSources().length;sourceTruth.innerHTML=count?'已绑定 '+count+' 个本机点播源；点击影片后按片名与年份在设备本地并发匹配。':'当前未绑定点播源，仅展示发现片单。<b>导入 CMS / M3U / Xtream / UZ 源</b>；海报不代表可播放。'}
  root.style.paddingBottom='150px';
  root.addEventListener('click',event=>{
   const card=event.target.closest('.vod-card[data-kind="public"]');if(!card)return;
   const title=card.querySelector('b')?.textContent||'',year=card.dataset.year||'';
   root.dispatchEvent(new CustomEvent('vela:open-vod-search',{detail:{title,year,category}}));
  });
  refreshSourceTruth();
  load();
  mountVodSearch(category,root);
}

function mountVodSearch(category,root){
  const heading=document.querySelector('#catalog-title');
  if(!heading)return;
  const headingText=heading.textContent||'影视点播';
  heading.innerHTML='<span>'+esc(headingText)+'</span><button type="button" class="vod-search-trigger" id="vod-search-trigger" aria-label="搜索片源"><span aria-hidden="true">⌕</span> 搜索</button>';
  if(!document.getElementById('vela-vod-search-style')){
    const style=document.createElement('style');
    style.id='vela-vod-search-style';
    style.textContent=`
      #catalog-view>#catalog-title{display:flex;align-items:center;justify-content:space-between;gap:18px}
      .vod-search-trigger{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-width:78px;height:36px;padding:0 13px;border:1px solid rgba(231,211,178,.28);border-radius:11px;background:rgba(220,232,244,.09);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);color:#f4ead8;font-size:12px;cursor:pointer;box-shadow:inset 0 1px rgba(255,255,255,.12),0 5px 18px rgba(0,0,0,.16)}
      .vod-search-trigger>span{font-size:22px;line-height:1}
      .vod-search-trigger:hover,.vod-search-trigger:focus-visible{border-color:rgba(231,211,178,.72);background:rgba(220,232,244,.15);outline:2px solid rgba(231,211,178,.28);outline-offset:2px}
      .vod-search-overlay[hidden]{display:none!important}
      .vod-search-overlay{position:fixed;inset:0;z-index:1200;display:grid;place-items:center;padding:24px}
      .vod-search-backdrop{position:absolute;inset:0;width:100%;height:100%;border:0;background:rgba(3,10,18,.66);backdrop-filter:blur(9px);-webkit-backdrop-filter:blur(9px)}
      .vod-search-panel{position:relative;z-index:1;width:min(760px,94vw);max-height:min(78vh,760px);overflow:auto;padding:25px 28px 28px;border:1px solid rgba(228,211,183,.26);border-radius:22px;background:linear-gradient(145deg,rgba(23,43,62,.96),rgba(8,20,34,.96));box-shadow:0 28px 90px rgba(0,0,0,.48),inset 0 1px rgba(255,255,255,.11);color:#edf4fa}
      .vod-search-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:20px}
      .vod-search-kicker{font-size:9px;letter-spacing:.2em;color:#bca77f}
      .vod-search-header h3{margin:5px 0 0;font-size:23px;font-weight:550;letter-spacing:.08em}
      .vod-search-close{width:34px;height:34px;border:1px solid rgba(255,255,255,.16);border-radius:50%;background:rgba(255,255,255,.06);color:#dce7f0;font-size:22px;cursor:pointer}
      .vod-search-form{display:flex;gap:10px}
      .vod-search-input{flex:1;min-width:0;height:46px;padding:0 15px;border:1px solid rgba(255,255,255,.2);border-radius:12px;background:rgba(2,12,22,.58);color:#fff;font-size:14px;outline:none}
      .vod-search-input:focus{border-color:#d7bd8d;box-shadow:0 0 0 3px rgba(215,189,141,.13)}
      .vod-search-form>button,.vod-search-import{height:46px;padding:0 20px;border:1px solid rgba(231,211,178,.4);border-radius:12px;background:linear-gradient(135deg,rgba(197,165,113,.28),rgba(255,255,255,.09));color:#f4ead8;font-size:12px;cursor:pointer}
      .vod-search-hint{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:16px;padding:13px 15px;border:1px solid rgba(231,211,178,.2);border-radius:12px;background:rgba(231,211,178,.07);color:#c5d2df;font-size:11px;line-height:1.6}
      .vod-search-hint[hidden]{display:none!important}
      .vod-search-import{height:34px;flex:none;padding:0 12px}
      .vod-search-status{margin:16px 0 12px;color:#aebfd0;font-size:11px;min-height:18px}
      .vod-search-source{margin-top:18px}
      .vod-search-source h4{display:flex;align-items:center;gap:9px;margin:0 0 10px;color:#e8d6b5;font-size:12px;font-weight:550}
      .vod-search-source h4 small{color:#91a8bc;font-size:10px}
      .vod-search-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:12px}
      .vod-search-result{min-width:0;padding:0;border:1px solid rgba(255,255,255,.1);border-radius:10px;overflow:hidden;background:rgba(255,255,255,.035);color:#edf4fa;text-align:left;cursor:pointer}
      .vod-search-result:hover,.vod-search-result:focus-visible{border-color:#d7bd8d;outline:none;transform:translateY(-2px)}
      .vod-search-poster{display:grid;place-items:center;aspect-ratio:2/3;background:linear-gradient(145deg,#183750,#091827);color:#7594ad;font-size:18px}
      .vod-search-poster img{width:100%;height:100%;object-fit:cover}
      .vod-search-result>b{display:block;padding:8px 8px 2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}
      .vod-search-result>small{display:block;padding:0 8px 8px;color:#92a9bd;font-size:9px}
      @media(max-width:600px){.vod-search-overlay{padding:12px}.vod-search-panel{padding:20px 16px;border-radius:17px}.vod-search-hint{align-items:flex-start;flex-direction:column}.vod-search-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}}
    `;
    document.head.append(style);
  }
  const existing=root.querySelector('.vod-search-overlay');
  if(existing)existing.remove();
  root.insertAdjacentHTML('beforeend',`
    <div class="vod-search-overlay" hidden>
      <button class="vod-search-backdrop" type="button" data-vod-search-close aria-label="关闭寻片"></button>
      <section class="vod-search-panel" role="dialog" aria-modal="true" aria-labelledby="vod-search-title">
        <header class="vod-search-header"><div><span class="vod-search-kicker">VELA · LOCAL SOURCES</span><h3 id="vod-search-title">寻片</h3></div><button type="button" class="vod-search-close" data-vod-search-close aria-label="关闭">×</button></header>
        <form class="vod-search-form"><input class="vod-search-input" type="search" autocomplete="off" placeholder="输入影片名称" aria-label="影片名称"><button type="submit">搜索</button></form>
        <div class="vod-search-hint" hidden><span>当前尚未绑定点播源。导入后即可并发查询本机已绑定来源。</span><button type="button" class="vod-search-import">导入点播源</button></div>
        <p class="vod-search-status" aria-live="polite">输入片名，搜索当前设备已绑定的点播源。</p>
        <div class="vod-search-results"></div>
      </section>
    </div>`);
  const overlay=root.querySelector('.vod-search-overlay');
  const input=overlay.querySelector('.vod-search-input');
  const form=overlay.querySelector('.vod-search-form');
  const status=overlay.querySelector('.vod-search-status');
  const results=overlay.querySelector('.vod-search-results');
  const hint=overlay.querySelector('.vod-search-hint');
  const importButton=overlay.querySelector('.vod-search-import');
  const trigger=heading.querySelector('#vod-search-trigger');
  let latestSearch=0;
  let currentItems=[];
  const sourceList=()=>[...readCustom(),...readLocalSources()];
  function refreshHint(){
    const count=sourceList().length;
    hint.hidden=count>0;
    return count;
  }
  function close(){
    overlay.hidden=true;
    trigger?.focus();
  }
  function open(query='',year=''){
    overlay.hidden=false;
    input.value=query||'';
    results.innerHTML='';
    status.textContent='输入片名，搜索当前设备已绑定的点播源。';
    refreshHint();
    requestAnimationFrame(()=>input.focus());
    if(query)runSearch(query,year);
  }
  function renderResults(items){
    currentItems=items;
    const grouped=new Map();
    items.forEach(item=>{
      const name=item.source||'未命名来源';
      if(!grouped.has(name))grouped.set(name,[]);
      grouped.get(name).push(item);
    });
    results.innerHTML=[...grouped.entries()].map(([source,rows])=>'<section class="vod-search-source"><h4>'+esc(source)+' <small>'+rows.length+'</small></h4><div class="vod-search-grid">'+rows.map((item,index)=>{
      const itemIndex=currentItems.indexOf(item);
      return '<button type="button" class="vod-search-result" data-vod-result="'+itemIndex+'"><span class="vod-search-poster">'+(item.poster?'<img loading="lazy" src="'+esc(item.poster)+'" alt="">':'<span>VELA</span>')+'</span><b>'+esc(item.title||'未命名影片')+'</b><small>'+esc(item.year||'')+'</small></button>';
    }).join('')+'</div></section>').join('');
  }
  async function runSearch(keyword,year=''){
    const query=String(keyword||'').trim();
    if(!query)return;
    const count=refreshHint();
    results.innerHTML='';
    if(!count){
      status.textContent='当前未绑定点播源。请先导入 CMS、M3U、Xtream 或 UZ 源。';
      return;
    }
    const searchId=++latestSearch;
    status.textContent='正在本机并发查询 '+count+' 个已绑定点播源…';
    try{
      const found=await searchLocalSources(query,year);
      if(searchId!==latestSearch)return;
      renderResults(found.items);
      status.textContent=found.items.length?'找到 '+found.items.length+' 条结果，已按来源分组。':'当前已绑定源暂无此片';
      if(found.failed)status.textContent+=' · '+found.failed+'/'+found.total+' 个来源读取失败';
    }catch(error){
      if(searchId!==latestSearch)return;
      status.textContent='本机搜索失败：'+(error?.message||'未知错误');
    }
  }
  trigger.addEventListener('click',()=>open());
  form.addEventListener('submit',event=>{event.preventDefault();runSearch(input.value)});
  overlay.querySelectorAll('[data-vod-search-close]').forEach(button=>button.addEventListener('click',close));
  importButton.addEventListener('click',()=>{
    close();
    root.querySelector('.catalog-toolbar')?.scrollIntoView({behavior:'smooth',block:'nearest'});
    root.querySelector('#cms-add')?.focus();
  });
  results.addEventListener('click',event=>{
    const button=event.target.closest('[data-vod-result]');
    if(!button)return;
    const item=currentItems[Number(button.dataset.vodResult)];
    if(item)openCmsItem(item,status);
  });
  root._velaVodSearchOpen=detail=>{
    if(detail?.category!==category)return;
    open(detail.title||'',detail.year||'');
  };
  if(root.dataset.vodSearchOpen!=='1'){
    root.dataset.vodSearchOpen='1';
    root.addEventListener('vela:open-vod-search',event=>root._velaVodSearchOpen?.(event.detail));
  }
  if(!document.documentElement.dataset.vodSearchKeys){
    document.documentElement.dataset.vodSearchKeys='1';
    document.addEventListener('keydown',event=>{
      const activeOverlay=document.querySelector('.vod-search-overlay:not([hidden])');
      if(activeOverlay&&event.key==='Escape'){event.preventDefault();activeOverlay.querySelector('[data-vod-search-close]')?.click();return}
      const target=event.target;
      if(target instanceof HTMLElement&&(target.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target.tagName)))return;
      if(['Search','BrowserSearch','/'].includes(event.key)||(event.ctrlKey&&event.key.toLowerCase()==='k')){
        const button=document.querySelector('#vod-search-trigger');
        if(button){event.preventDefault();button.click()}
      }
    });
  }
}
