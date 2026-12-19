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
const DEFAULT_SHORT_DRAMA_MANIFEST_URL = 'https://vela.jiegex.workers.dev/short-drama.json';
const getManifestUrl = category => {
  const isShortDrama = category === '短剧';
  const fallback = isShortDrama ? DEFAULT_SHORT_DRAMA_MANIFEST_URL : DEFAULT_VOD_MANIFEST_URL;
  const key = isShortDrama ? 'vela-short-drama-manifest-override' : 'vela-vod-manifest-override';
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const readKey = () => { try { return localStorage.getItem('vela-tmdb-token') || ''; } catch { return ''; } };
const readCustom = (category) => { try { const key=category==='短剧'?'vela-short-drama-cms-sources':'vela-cms-sources'; const v=JSON.parse(localStorage.getItem(key)||'[]'); return Array.isArray(v)?v.filter(x=>x&&typeof x.api==='string'):[]; } catch { return []; } };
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
async function searchCms(source, keyword) {
  let lastError;
  for (const action of ['videolist','list']) {
    try {
      const response = await fetch(cmsUrl(source.api,{ac:action,wd:keyword}),{headers:{Accept:'application/json'}});
      if(!response.ok) throw new Error(source.name+' HTTP '+response.status);
      const payload=await response.json();
      const rows=normalizeCmsRows(payload);
      if(rows.length)return rows.map(x=>({...x,source:source.name,__api:source.api}));
    } catch(error) { lastError=error; }
  }
  if(lastError)throw lastError;
  return [];
}
async function loadCmsSources(category) {
  const custom=readCustom(category);
  try {
    const {text}=await fetchTextCached(getManifestUrl(category));
    const manifest=JSON.parse(text);
    const discovered=[];
    for(const provider of manifest.providers||[]) {
      for(const site of provider.sites||[]) {
        if(site.status==='online'&&site.samplePlaybackStatus==='sample-verified'&&site.api)
          discovered.push({name:site.name||provider.name,api:site.api});
      }
    }
    for(const site of manifest.publicCmsApis||[]) {
      if(site.status==='online'&&site.samplePlaybackStatus==='sample-verified'&&site.api)
        discovered.push({name:site.name||'公开 CMS',api:site.api});
    }
    const unique=new Map();
    [...discovered,...custom].forEach(source=>{if(source?.api)unique.set(source.api,{name:source.name||'CMS',api:source.api})});
    return [...unique.values()];
  } catch {
    return custom;
  }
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
async function openCmsItem(item, status) {
  status.textContent='正在读取影片详情…';
  try {
    const response=await fetch(cmsUrl(item.__api,{ac:'detail',ids:item.id}),{headers:{Accept:'application/json'}});
    if(!response.ok) throw new Error('详情 HTTP '+response.status);
    const routes=extractRoutes(await response.json());
    await verifyAndPlay(routes,item.title,status);
  } catch(error) { status.textContent='详情读取失败：'+error.message; }
}
function renderCards(items, kind) {
  if(!items.length)return '<p class="catalog-empty">当前没有可展示的内容。请配置公开榜单凭据或添加 CMS 源。</p>';
  return items.map(item=>{
    const title=item.title||item.name||'未命名';
    const poster=item.poster_path?IMAGE+item.poster_path:item.poster||'';
    const rating=item.vote_average?Number(item.vote_average).toFixed(1):(item.rating||'');
    const year=(item.release_date||item.first_air_date||'').slice(0,4)||item.year||'';
    return '<button class="vod-card" data-id="'+esc(item.id||'')+'" data-kind="'+kind+'" aria-label="查找播放源 '+esc(title)+'">'+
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
  if(root.dataset.category===category && root.dataset.ready==='1')return;
  root.dataset.category=category;root.dataset.ready='1';
  const config=CATALOGS[category]||CATALOGS['电影'];
  root.innerHTML='<div class="catalog-toolbar"><div><button id="vod-refresh">↻ 刷新榜单</button><button id="vod-settings">⚙ 榜单设置</button><button id="cms-add">＋ 添加 CMS 源</button></div></div><p class="catalog-note">公开榜单仅提供影片资料；可播放性以通过样本播放验证的 CMS 源为准。</p><div class="vod-featured" id="vod-featured"><div class="vod-featured-copy"><span>VELA · 精选推荐</span><b>将焦点移至海报，查看影片详情</b></div></div><p class="catalog-status" id="vod-status">正在读取每日公开榜单…</p><div class="vod-grid" id="vod-grid"></div><section class="cms-search"><h3>多源并行搜索</h3><div><input id="cms-keyword" placeholder="输入影片名称"><button id="cms-search">并行搜索</button></div><div class="vod-grid" id="cms-results"></div></section>';
  const status=root.querySelector('#vod-status'), grid=root.querySelector('#vod-grid');
  async function load() {
    const token=readKey();
    status.textContent='正在读取每日公开榜单…';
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
      status.textContent=items.length?'公开上游目录 · '+items.length+' 项'+(freshness?' · '+freshness:''):'公开榜单正在首次生成或上游暂不可用；可使用自定义 CMS 源搜索。';
    } catch(error){status.textContent='榜单读取失败：'+error.message+'。可使用自定义 CMS 源搜索。';}
  }
  root.querySelector('#vod-refresh').addEventListener('click',load);
  root.querySelector('#vod-settings').addEventListener('click',()=>{
    const value=prompt('输入 TMDB Read Access Token（仅保存在本机浏览器）',readKey());
    if(value!==null){try{localStorage.setItem('vela-tmdb-token',value.trim())}catch{}load();}
  });
  root.querySelector('#cms-add').addEventListener('click',()=>{
    const api=prompt('标准 MacCMS JSON API 地址（例如以 /api.php/provide/vod 结尾）');
    if(!api)return;
    try { const url=new URL(api.trim()); if(!['http:','https:'].includes(url.protocol))throw new Error('只允许 HTTP(S)');
      const name=prompt('给这个点播源起个名称',url.hostname)||url.hostname;
      const list=readCustom(category);if(!list.some(x=>x.api===url.toString()))list.push({name,api:url.toString()});
      const storageKey=category==='短剧'?'vela-short-drama-cms-sources':'vela-cms-sources';
      localStorage.setItem(storageKey,JSON.stringify(list));status.textContent='已保存 '+name+'；可在下方多源并行搜索。';
    } catch(error){status.textContent='添加失败：'+error.message;}
  });
  root.querySelector('#cms-search').addEventListener('click',async()=>{
    const keyword=root.querySelector('#cms-keyword').value.trim();if(!keyword)return;
    const result=root.querySelector('#cms-results');const sources=await loadCmsSources(category);
    status.textContent='正在并行搜索 '+sources.length+' 个已验证及自定义 CMS 源…';
    if(!sources.length){status.textContent='当前 '+(category==='短剧'?'sources/short-drama.json':'sources/vod.json')+' 暂无通过样本播放验证的站点；可添加你有权使用的标准 CMS JSON 接口。';return;}
    const settled=await Promise.allSettled(sources.map(source=>searchCms(source,keyword)));
    const items=settled.flatMap(x=>x.status==='fulfilled'?x.value:[]);
    result.innerHTML=items.map((item,index)=>'<button class="vod-card cms-card" data-index="'+index+'"><span class="vod-poster">'+(item.poster?'<img loading="lazy" src="'+esc(item.poster)+'" alt="">':'<span class="vod-fallback">VELA</span>')+'</span><b>'+esc(item.title)+'</b><small>'+esc(item.year||'')+' · '+esc(item.source)+'</small></button>').join('')||'<p class="catalog-empty">没有找到结果；请检查接口是否支持跨域访问。</p>';
    result.querySelectorAll('.cms-card').forEach((button,index)=>button.addEventListener('click',()=>openCmsItem(items[index],status)));
    const failed=settled.filter(x=>x.status==='rejected').length;
    status.textContent='搜索完成：'+items.length+' 条结果，'+failed+' 个源失败；已过滤未通过样本播放验证的内置站点。点击影片后将并行测速直连线路。';
  });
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
  root.addEventListener('click',event=>{
    const card=event.target.closest('.vod-card[data-kind="public"]');if(!card)return;
    const title=card.querySelector('b')?.textContent||'';
    root.querySelector('#cms-keyword').value=title;
    root.querySelector('#cms-search').click();
    status.textContent='正在用已验证及自定义 CMS 源匹配：'+title;
  });
  load();
}
