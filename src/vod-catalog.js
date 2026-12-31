import { fetchTextCached } from './source-cache.js'
import sourceCatalog from '../sources/vod.json' with { type: 'json' }
import { describeBrowserFetchFailure } from './browser-media-errors.js'
import { splitVodSourcePool, isStrictExtM3u, diagnoseM3uSources, extractVodVersions, classifyVodRecommendation, normalizeVodTitle, matchVodIdentity } from './vod-source-policy.mjs'
import { extractTvBoxDataConfig } from './tvbox-data-import.mjs'

const STORE_KEY = 'vela-vod-local-sources'
let sourceAccessNotice=''

export function gradeVodSource(source={}) {
  if(source.firstFrameStatus==='verified'&&source.samplePlaybackStatus==='first-frame-verified')return 'A'
  const status=Number(source.httpStatus||0)
  if([404,410].includes(status)&&(source.url||source.configStatus==='unreachable'||source.status==='unavailable'))return 'D'
  if(source.requires_spider_jar)return 'C'
  if(source.verified===true||source.mediaSampleStatus==='byte-range-readable'||Number(source.mediaReadableSites||0)>0)return 'B'
  return 'C'
}

// Only a real first-frame verification may enter the default playable source list.
const verifiedBuiltinRows = [
  ...(sourceCatalog.publicCmsApis || []),
  ...(sourceCatalog.providers || []).flatMap(provider => (provider.sites || []).map(site => ({ ...site, name: site.name + ' · ' + provider.name }))),
].filter(source => gradeVodSource(source)==='A' && source.api && source.cookieFree === true)
export const BUILTIN_DEFAULT_SOURCES = verifiedBuiltinRows.map(source => ({id:'builtin-'+source.api,type:'cms',name:source.name,api:source.api,board:/短剧|微短剧/.test(source.name||'')?'短剧':'影视点播',boardExplicit:true,builtin:true,grade:'A'}))

// Default VOD wall: one built-in B source plus five public CMS B sources audited on current main.
// A byte-readable sample is enough to browse honestly, never to claim first-frame verification.
export function auditedVodProxyId(api) {
  const url=new URL(api)
  if(url.hostname==='360zy.com'&&url.pathname.includes('/seaxml/'))return '360'
  if(url.hostname==='caiji.moduapi.cc')return 'modu'
  if(url.hostname==='cj.rycjapi.com')return 'ruyi'
  if(url.hostname==='360zy.com')return '360cms'
  if(url.hostname==='ckzy.me')return 'ck'
  if(url.hostname==='www.mdzyapi.com')return 'mdzy'
  return ''
}
const browseCandidateRows=[
  ...(sourceCatalog.providers||[]).flatMap(provider=>(provider.sites||[]).map(site=>({...site,name:site.name+' · '+provider.name}))),
  ...(sourceCatalog.publicCmsApis||[]),
]
export const BUILTIN_BROWSE_SOURCES=[...new Map(browseCandidateRows
  .filter(source=>source.api&&new URL(source.api).protocol==='https:'&&source.cookieFree===true&&source.categoryStatus==='readable'&&source.detailStatus==='readable'&&source.playbackUrlStatus==='present'&&source.mediaSampleStatus==='byte-range-readable'&&gradeVodSource(source)==='B'&&auditedVodProxyId(source.api))
  .map(source=>{const proxyId=auditedVodProxyId(source.api);return [source.api,{id:'browse-'+proxyId,type:'cms',name:source.name,api:'/vod-source/'+proxyId,upstreamApi:source.api,board:'影视点播',boardExplicit:true,builtin:true,browseOnly:true,grade:'B',firstFrameStatus:'pending-local-device'}]})).values()]
export function combineSourceOptions(builtins=[], imported=[]) {
  return [...builtins, ...imported]
}
const DB_NAME = 'vela-vod-local-index'
const DB_STORE = 'indexes'
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const httpUrl = value => { try { const raw=String(value||'').trim(); if(!raw)return ''; const u=new URL(raw.startsWith('//')?'https:'+raw:raw); return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.hash?u.href:'' } catch { return '' } }
export function resolveCmsPoster(row={}) {
  for(const field of ['vod_pic','vod_pic_slide','pic','poster']){
    const url=httpUrl(row?.[field])
    if(url)return {url,field,originalSrc:url}
  }
  return {url:'',field:'',originalSrc:''}
}
export function getConfiguredExternalSourceUrls() {
  const sources=combineSourceOptions([...BUILTIN_DEFAULT_SOURCES,...BUILTIN_BROWSE_SOURCES],readSources())
  return [...new Set(sources.flatMap(source=>[source.upstreamApi,source.api,source.url,source.baseUrl]).map(httpUrl).filter(Boolean).map(value=>new URL(value).origin))]
}
function syncExternalProxyAllowlist() {
  if(typeof window==='undefined')return
  const setter=window.velaWindow?.setExternalProxyAllowlist
  if(typeof setter!=='function')return
  const live=Array.isArray(window.__velaLiveSourceUrls)?window.__velaLiveSourceUrls:[]
  Promise.resolve(setter([...new Set([...getConfiguredExternalSourceUrls(),...live])])).catch(error=>console.warn('[VELA] external source allowlist update failed',error))
}

const safeJson = value => { try { return JSON.parse(value) } catch { return null } }
const readSources = () => {
  try {
    const current = JSON.parse(localStorage.getItem(STORE_KEY) || '[]')
    const legacy = JSON.parse(localStorage.getItem('vela-cms-sources') || '[]')
    const rows = [...(Array.isArray(current)?current:[]),...(Array.isArray(legacy)?legacy.filter(x=>x&&typeof x.api==='string').map(x=>({...x,type:'cms',board:x.board||'影视点播'})):[])]
    return [...new Map(rows.filter(x=>x&&['cms','m3u','xtream','uz','cms-file'].includes(x.type)).map(x=>[x.id||x.api||x.url||JSON.stringify(x),x])).values()]
  } catch { return [] }
}
let dbPromise
function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('当前设备不支持本地索引缓存'))
  if (!dbPromise) dbPromise = new Promise((resolve,reject) => {
    const request = indexedDB.open(DB_NAME,1)
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE,{keyPath:'id'}) }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return dbPromise
}
async function storeText(name,content) {
  const db = await openDb()
  const id = 'local-'+Date.now()+'-'+Math.random().toString(36).slice(2,9)
  await new Promise((resolve,reject) => {
    const tx = db.transaction(DB_STORE,'readwrite')
    tx.objectStore(DB_STORE).put({id,name,content})
    tx.oncomplete = resolve
    tx.onerror = () => reject(tx.error)
  })
  return id
}
async function readText(id) {
  const db = await openDb()
  return new Promise((resolve,reject) => {
    const request = db.transaction(DB_STORE,'readonly').objectStore(DB_STORE).get(id)
    request.onsuccess = () => resolve(request.result?.content || '')
    request.onerror = () => reject(request.error)
  })
}
function saveSource(source) {
  const rows = readSources().filter(x => x.id !== source.id)
  rows.unshift({...source,createdAt:Date.now()})
  localStorage.setItem(STORE_KEY,JSON.stringify(rows))
  syncExternalProxyAllowlist()
}
function removeSource(id) {
  localStorage.setItem(STORE_KEY,JSON.stringify(readSources().filter(x => x.id !== id)))
  syncExternalProxyAllowlist()
}
export function classifyBoard(name='',group='',hint='') {
  const primary = String(group||'').toLowerCase()
  const secondary = String(name||'').toLowerCase()
  const fallback = String(hint||'').toLowerCase()
  const shortDrama = /短剧|微短剧|short.?drama/
  const movieLive = /影视直播|直播|轮播|movie.?live/
  const movieVod = /影视点播|电影|电视剧|剧集|综艺|动漫|动画|纪录片|少儿|vod/
  if (shortDrama.test(primary)) return '短剧'
  if (movieLive.test(primary)) return '影视直播'
  if (movieVod.test(primary)) return '影视点播'
  if (shortDrama.test(secondary)) return '短剧'
  if (movieLive.test(secondary)) return '影视直播'
  if (shortDrama.test(fallback)) return '短剧'
  if (movieLive.test(fallback)) return '影视直播'
  return '影视点播'
}
export function parseM3u(text,sourceName='M3U') {
  if (!isStrictExtM3u(String(text||''))) return []
  const lines = String(text||'').replace(/^\uFEFF/,'').split(/\r?\n/)
  const items = []
  let pending = null
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith('#EXTINF:')) {
      const attrs = Object.fromEntries([...line.matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1].toLowerCase(),m[2]]))
      pending = {title:line.slice(line.lastIndexOf(',')+1).trim(),group:attrs['group-title']||'未分类',poster:attrs['tvg-logo']||'',year:(line.match(/(?:19|20)\d{2}/)||[])[0]||''}
    } else if (pending && /^https?:\/\//i.test(line)) {
      items.push({id:line,title:pending.title||line.split('/').pop(),group:pending.group||'未分类',poster:pending.poster,year:pending.year,source:sourceName,episodes:[{name:'直接播放',url:line}]})
      pending = null
    } else if (!line.startsWith('#') && pending && /^https?:\/\//i.test(line)) {
      pending = null
    }
  }
  return items
}
function rowsOf(payload) {
  const candidates = [payload?.list,payload?.data?.list,payload?.data,payload?.vod,payload?.items]
  for (const candidate of candidates) if (Array.isArray(candidate)) return candidate
  if (Array.isArray(payload)) return payload
  return []
}
export function extractCmsCategories(payload) {
  const candidates = [payload?.class,payload?.class_list,payload?.data?.class,payload?.data?.class_list,payload?.categories]
  for (const candidate of candidates) {
    const rows = Array.isArray(candidate) ? candidate : Array.isArray(candidate?.list) ? candidate.list : []
    const result = rows.map(row=>({id:String(row.type_id??row.id??row.value??''),name:String(row.type_name??row.name??row.label??'').trim()})).filter(x=>x.id&&x.name)
    if (result.length) return result
  }
  const derived = new Map()
  for (const row of rowsOf(payload)) {
    const id = String(row.type_id??row.type_id_1??row.category_id??row.group_id??'')
    const name = String(row.type_name??row.type_name_1??row.category_name??row.group_title??'').trim()
    if (id && name && !derived.has(id)) derived.set(id,{id,name})
  }
  return [...derived.values()]
}
export function extractCmsEpisodes(payload) {
  const row = rowsOf(payload)[0] || payload?.data?.vod || payload?.data || payload?.vod || payload
  const playText = String(row?.vod_play_url??row?.play_url??row?.url??'')
  const lineNames = String(row?.vod_play_from??row?.play_from??'').split('$$$')
  const lineTexts = playText.split('$$$')
  const episodes = []
  lineTexts.forEach((line,index)=>{
    line.split('#').forEach(entry=>{
      const pair = entry.split('$')
      if (pair.length < 2) return
      const url = httpUrl(pair.slice(1).join('$').trim())
      if (url) episodes.push({name:(lineNames[index]||'线路 '+(index+1))+' · '+pair[0].trim(),url})
    })
  })
  if (!episodes.length) {
    const direct = httpUrl(row?.vod_play_url||row?.play_url||row?.url)
    if (direct) episodes.push({name:'直接播放',url:direct})
  }
  return [...new Map(episodes.map(x=>[x.url,x])).values()]
}
function cmsApiUrl(api,params={}) {
  let target=String(api||'')
  if(window.velaWindow?.externalProxyOrigin){
    const builtin=BUILTIN_BROWSE_SOURCES.find(source=>source.api===target)
    if(builtin?.upstreamApi)target=builtin.upstreamApi
  }
  const base=window.location.protocol==='file:'?'https://vela.jiegex.workers.dev':window.location.origin
  const url = new URL(target, base)
  Object.entries(params).forEach(([key,value])=>url.searchParams.set(key,String(value)))
  return url.href
}
async function fetchJson(url) {
  let cached
  try{cached=await fetchTextCached(url,{validate:text=>!!safeJson(text),invalidMessage:'源返回的 JSON 格式无效'})}catch(error){throw new Error(describeBrowserFetchFailure(error,url,location.origin),{cause:error})}
  if(cached.error)sourceAccessNotice=describeBrowserFetchFailure(cached.error,url,location.origin)
  const payload = safeJson(cached.text)
  if (!payload || typeof payload !== 'object') throw new Error('源返回内容不是有效 JSON')
  return payload
}
async function fetchM3u(source) {
  const rawSourceId=String(source.id||'')
  const sourceId=/^m3u-https?:/i.test(rawSourceId)?'imported-m3u':String(source.name||rawSourceId||'m3u-source').replace(/https?:\/\/\S+/gi,'source').slice(0,64)
  if (source.contentId||source.id?.startsWith('m3u-')) {
    const text=await readText(source.contentId||source.id)
    diagnoseM3uSources([{sourceId,text}])
    if(!isStrictExtM3u(text))throw new Error('不是有效 M3U 播放列表')
    return text
  }
  let cached
  try{cached=await fetchTextCached(source.url,{validate:isStrictExtM3u,invalidMessage:'不是有效 M3U 播放列表'})}
  catch(error){diagnoseM3uSources([{sourceId,text:''}]);throw new Error(describeBrowserFetchFailure(error,source.url,location.origin),{cause:error})}
  diagnoseM3uSources([{sourceId,text:cached.text}])
  if(cached.error)sourceAccessNotice=describeBrowserFetchFailure(cached.error,source.url,location.origin)
  return cached.text
}
function categorySort(name) {
  const value = String(name||'')
  const order = ['电影','电视剧','短剧','综艺','动漫','纪录片','少儿','体育','音乐','其他','未分类']
  const index = order.findIndex(key=>value.includes(key))
  return index < 0 ? 100 : index
}
function makeGroup(source, id, name, loader) {
  const board=source.boardExplicit?source.board:classifyBoard(source.name,name)
  return {key:source.id+'::'+id,sourceId:source.id,sourceName:source.name||'本机源',sourceUrl:source.api||source.url||source.baseUrl||'',id,name,board,loader}
}
async function cmsGroups(source) {
  const payload = await fetchJson(cmsApiUrl(source.api,{ac:'list',pg:1}))
  let categories = extractCmsCategories(payload)
  if (!categories.length) categories = [{id:'all',name:'全部内容'}]
  return categories.map(category=>makeGroup(source,category.id,category.name,async()=>{
    const params = {ac:'list',pg:1}
    if (category.id !== 'all') params.t = category.id
    const result = await fetchJson(cmsApiUrl(source.api,params))
    const rows = rowsOf(result).slice(0,120)
    const needsDetail = rows.filter(row=>{
      const vodId=String(row.vod_id??row.id??'')
      return vodId&&(!resolveCmsPoster(row).url||!extractCmsEpisodes(row).length)
    })
    const details = new Map()
    const ids=[...new Set(needsDetail.map(row=>String(row.vod_id??row.id??'')).filter(Boolean))]
    const batches=[]
    for(let offset=0;offset<ids.length;offset+=20)batches.push(ids.slice(offset,offset+20))
    await Promise.all(batches.map(async batch=>{
      try{
        const detailPayload=await fetchJson(cmsApiUrl(source.api,{ac:'detail',ids:batch.join(',')}))
        for(const detail of rowsOf(detailPayload)){
          const id=String(detail?.vod_id??detail?.id??'')
          if(id)details.set(id,detail)
        }
      }catch{}
    }))
    const enrichedRows=rows.map(row=>{
      const id=String(row.vod_id??row.id??'')
      const detail=details.get(id)
      if(!detail)return row
      const merged={...row}
      for(const [key,value] of Object.entries(detail))if(value!==undefined&&value!==null&&value!=='')merged[key]=value
      return merged
    })
    const resolved = enrichedRows.map(row=>{
      const vodId=String(row.vod_id??row.id??'')
      const episodes=extractCmsEpisodes(row)
      const title=String(row.vod_name??row.title??'').trim()
      const posterResult=resolveCmsPoster(row)
      const poster=posterResult.url
      const posterField=posterResult.field
      if(!title||!poster)return null
      return {id:vodId||title,title,poster,posterField,posterOriginalSrc:posterResult.originalSrc,year:String(row.vod_year??'').match(/\d{4}/)?.[0]||'',region:String(row.vod_area??row.vod_region??row.vod_country??''),season:Number(row.vod_season)||String(row.vod_season||'').match(/\d+/)?.[0]||undefined,sequelNumber:Number(row.vod_part)||String(row.vod_part||'').match(/\d+/)?.[0]||undefined,totalEpisodes:Number(row.vod_total??row.vod_total_episode)||String(row.vod_total??row.vod_total_episode??'').match(/\d+/)?.[0]||undefined,remarks:String(row.vod_remarks??''),versions:extractVodVersions({...row,title}),popularity:Number(row.vod_hits??row.hits??0)||0,publishedAt:String(row.vod_time??row.vod_time_add??row.update_time??''),description:String(row.vod_content??row.vod_blurb??row.description??''),rating:String(row.vod_score??row.score??'').trim(),director:String(row.vod_director??row.director??''),actors:String(row.vod_actor??row.actors??''),cast:String(row.vod_actor??row.actors??'').split(/[,，、/]/).map((name,index)=>({name:name.trim(),avatar:httpUrl(String(row.vod_actor_pic??'').split(/[,，|]/)[index]||'')})).filter(person=>person.name),backdrop:httpUrl(row.vod_pic_slide)||httpUrl(row.backdrop)||poster,source:source.name,sourceApi:source.api,vodId,episodes,group:category.name,browseOnly:!!source.browseOnly,grade:source.grade||(source.browseOnly?'B':undefined),fallbackUrls:episodes.slice(0,1).map(ep=>ep.url)}
    })
    return resolved.filter(Boolean)
  }))
}
async function xtreamGroups(source) {
  const base = source.baseUrl.replace(/\/+$/,'')+'/'
  const api = (action,extra={}) => {
    const url = new URL('player_api.php',base)
    Object.entries({username:source.username,password:source.password,action,...extra}).forEach(([k,v])=>url.searchParams.set(k,String(v)))
    return url.href
  }
  const categories = await fetchJson(api('get_vod_categories'))
  if (!Array.isArray(categories)) throw new Error('Xtream 分类列表格式无效')
  return categories.map(category=>makeGroup(source,category.category_id,category.category_name,async()=>{
    const rows = await fetchJson(api('get_vod_streams',{category_id:category.category_id}))
    if (!Array.isArray(rows)) throw new Error('Xtream 片单格式无效')
    return rows.filter(row=>row.stream_id&&row.name).map(row=>({
      id:String(row.stream_id),title:String(row.name),year:String(row.year||row.releaseDate||'').match(/\d{4}/)?.[0]||'',popularity:Number(row.views??row.play_count??0)||0,publishedAt:String(row.added??row.last_modified??row.releaseDate??''),
      poster:httpUrl(row.stream_icon),posterField:'stream_icon',source:source.name,group:category.category_name,
      episodes:[{name:String(row.name),url:new URL('movie/'+encodeURIComponent(source.username)+'/'+encodeURIComponent(source.password)+'/'+row.stream_id+'.'+(row.container_extension||'mp4'),base).href}]
    }))
  }))
}
async function staticJsonGroups(source,payload) {
  const categories = extractCmsCategories(payload)
  const allRows = rowsOf(payload)
  const groupRows = categories.length ? categories : [...new Map(allRows.map(row=>{
    const name=String(row.type_name??row.group??row.group_title??'未分类')
    return [name,{id:name,name}]
  })).values()]
  return groupRows.map(category=>makeGroup(source,category.id,category.name,async()=>{
    const rows = allRows.filter(row=>category.id==='all'||String(row.type_id??row.type_id_1??row.category_id??row.group??row.group_title??'')===String(category.id)||String(row.type_name??row.group??row.group_title??'未分类')===category.name)
    return rows.map(row=>{
      const episodes=extractCmsEpisodes(row)
      if(!episodes.length)return null
      const posterResult=resolveCmsPoster(row)
      return {id:String(row.vod_id??row.id??episodes[0].url),title:String(row.vod_name??row.name??row.title??'未命名影片'),year:String(row.vod_year??row.year??'').match(/\d{4}/)?.[0]||'',region:String(row.vod_area??row.vod_region??row.vod_country??''),season:Number(row.vod_season)||String(row.vod_season||'').match(/\d+/)?.[0]||undefined,sequelNumber:Number(row.vod_part)||String(row.vod_part||'').match(/\d+/)?.[0]||undefined,totalEpisodes:Number(row.vod_total??row.vod_total_episode)||String(row.vod_total??row.vod_total_episode??'').match(/\d+/)?.[0]||undefined,remarks:String(row.vod_remarks??''),versions:extractVodVersions({...row,title:String(row.vod_name??row.name??row.title??'')}),poster:posterResult.url,posterField:posterResult.field,posterOriginalSrc:posterResult.originalSrc,source:source.name,group:category.name,episodes}
    }).filter(Boolean)
  }))
}
export function classifyUzExtensions(sites) {
  const safe=[], blocked=[]
  for (const site of sites||[]) {
    if(!site||!site.api)continue
    const api=String(site.api), ext=String(site.ext||site.js||'')
    const headers=site.header||site.headers||{}
    const hasAuth=Object.keys(headers).some(key=>/^(cookie|authorization|proxy-authorization|x-api-key|token|auth)$/i.test(key))
    const hasScript=/^csp_/i.test(api)||/\.js(?:$|[?#])/i.test(api)||/\.jar(?:$|[?#])/i.test(api)||/\.js(?:$|[?#])/i.test(ext)||/\.jar(?:$|[?#])/i.test(ext)||!!site.js
    const requiresAuth=!!(site.cookie||site.loginRequired||site.requiresCookie||site.requiresAuth||hasAuth)
    if(!['0','1'].includes(String(site.type??'1'))||site.jar||site.spider||hasScript||requiresAuth)blocked.push(site)
    else safe.push(site)
  }
  return {safe,blocked}
}
async function uzGroups(source) {
  const text = source.contentId||source.id?.startsWith('m3u-')||source.id?.startsWith('local-') ? await readText(source.contentId||source.id) : (await fetchTextCached(source.url)).text
  if (isStrictExtM3u(String(text))) {
    const items = parseM3u(text,source.name)
    const groups = [...new Set(items.map(x=>x.group))]
    return groups.map(name=>makeGroup(source,name,name,async()=>items.filter(x=>x.group===name)))
  }
  const payload=safeJson(text)
  if (!payload) throw new Error('UZ 配置不是可识别的 JSON/M3U')
  const sites=payload.sites||payload.providers||payload.data?.sites
  if (Array.isArray(sites)) {
    const classified=classifyUzExtensions(sites)
    source.compatibilityNotice=classified.blocked.length?'已安全跳过 '+classified.blocked.length+' 条插件、非标准类型、远程 JS/JAR 或 Cookie/登录依赖；未执行远程代码。':'未发现需隔离的插件或凭据依赖。'
    const groups=[]
    for(const site of classified.safe.filter(row=>String(row.type)==='1')){
      const nested={...source,id:source.id+'-'+String(site.key||site.name||site.api),name:site.name||source.name,api:httpUrl(site.api)||new URL(site.api,source.url).href,type:'cms'}
      try{groups.push(...await cmsGroups(nested))}catch{}
    }
    const xmlCount=classified.safe.filter(row=>String(row.type)==='0').length
    if(xmlCount)source.compatibilityNotice+=' '+xmlCount+' 条 XML 站点已作为纯数据候选保留，等待服务端标准化。'
    return groups
  }
  return staticJsonGroups(source,payload)
}
async function groupsForSource(source) {
  if (source.type==='cms') return cmsGroups(source)
  if (source.type==='xtream') return xtreamGroups(source)
  if (source.type==='m3u') {
    const items=parseM3u(await fetchM3u(source),source.name)
    return [...new Set(items.map(x=>x.group))].map(name=>makeGroup(source,name,name,async()=>items.filter(x=>x.group===name)))
  }
  if (source.type==='uz'||source.type==='cms-file') return uzGroups(source)
  return []
}
async function searchCmsSource(source,needle) {
  const payload=await fetchJson(cmsApiUrl(source.api,{ac:'list',wd:needle,pg:1}))
  const rows=rowsOf(payload).slice(0,30)
  if(!rows.length)return []
  const ids=rows.map(row=>String(row.vod_id??row.id??'').trim()).filter(Boolean)
  let detailRows=[]
  if(ids.length){
    const detailPayload=await fetchJson(cmsApiUrl(source.api,{ac:'detail',ids:ids.join(',')}))
    detailRows=rowsOf(detailPayload)
    if(!detailRows.length){const detail=detailPayload?.data?.vod||detailPayload?.data||detailPayload?.vod;if(Array.isArray(detail))detailRows=detail;else if(detail&&typeof detail==='object')detailRows=[detail]}
  }
  const byId=new Map(detailRows.map(row=>[String(row.vod_id??row.id??''),row]))
  return rows.map(row=>{
    const id=String(row.vod_id??row.id??''),full={...row,...(byId.get(id)||{})}
    const title=String(full.vod_name??full.title??'').trim(),posterResult=resolveCmsPoster(full),poster=posterResult.url,episodes=extractCmsEpisodes(full)
    if(!title||!poster||!episodes.length)return null
    return {id:id||title,title,posterField:posterResult.field,year:String(full.vod_year??'').match(/\d{4}/)?.[0]||'',region:String(full.vod_area??full.vod_region??full.vod_country??''),season:Number(full.vod_season)||String(full.vod_season||'').match(/\d+/)?.[0]||undefined,sequelNumber:Number(full.vod_part)||String(full.vod_part||'').match(/\d+/)?.[0]||undefined,totalEpisodes:Number(full.vod_total??full.vod_total_episode)||String(full.vod_total??full.vod_total_episode??'').match(/\d+/)?.[0]||undefined,remarks:String(full.vod_remarks??''),versions:extractVodVersions({...full,title}),popularity:Number(full.vod_hits??full.hits??0)||0,publishedAt:String(full.vod_time??full.vod_time_add??full.update_time??''),poster,description:String(full.vod_content??full.vod_blurb??full.description??''),rating:String(full.vod_score??full.score??'').trim(),director:String(full.vod_director??full.director??''),actors:String(full.vod_actor??full.actors??''),cast:String(full.vod_actor??full.actors??'').split(/[,，、/]/).map((name,index)=>({name:name.trim(),avatar:httpUrl(String(full.vod_actor_pic??'').split(/[,，|]/)[index]||'')})).filter(person=>person.name),backdrop:httpUrl(full.vod_pic_slide)||httpUrl(full.backdrop)||poster,source:source.name,sourceApi:source.api,vodId:id,episodes,group:String(full.type_name??'影视点播'),browseOnly:!!source.browseOnly,grade:source.grade||(source.browseOnly?'B':undefined),fallbackUrls:episodes.slice(0,1).map(ep=>ep.url)}
  }).filter(Boolean)
}
async function searchOtherSource(source,needle) {
  const groups=await groupsForSource(source),matches=[]
  for(let offset=0;offset<groups.length;offset+=4){
    const batch=groups.slice(offset,offset+4),results=await Promise.allSettled(batch.map(group=>group.loader()))
    results.forEach((result,index)=>{if(result.status!=='fulfilled')return;const group=batch[index];for(const item of result.value){const title=String(item.title||'').trim();if(!title||!httpUrl(item.poster)||!Array.isArray(item.episodes)||!item.episodes.some(episode=>httpUrl(episode.url)))continue;if([title,item.year,item.group,item.source,group.name,group.sourceName].join(' ').toLocaleLowerCase().includes(needle))matches.push({...item,group:item.group||group.name,source:item.source||group.sourceName})}})
  }
  return matches
}
export async function searchVodCatalog(query) {
  const needle=String(query||'').trim().toLocaleLowerCase()
  if(!needle)return {items:[],operaItems:[],failures:0,groups:0}
  const pools=splitVodSourcePool(combineSourceOptions([...BUILTIN_DEFAULT_SOURCES,...BUILTIN_BROWSE_SOURCES],readSources()))
  const rows=[...pools.a,...pools.custom]
  const sources=[...new Map(rows.filter(source=>sourceForPage(source,'影视点播')||sourceForPage(source,'短剧')).map(source=>[source.id||source.api||source.url||JSON.stringify(source),source])).values()]
  const results=await Promise.allSettled(sources.map(source=>source.type==='cms'?searchCmsSource(source,needle):searchOtherSource(source,needle)))
  return {items:mergeDuplicateVodItems(results.flatMap(result=>result.status==='fulfilled'?result.value:[])),operaItems:[],failures:results.filter(result=>result.status==='rejected').length,groups:sources.length}
}

async function mapLimit(items,limit,mapper) {
  const output=new Array(items.length);let next=0
  const workers=Array.from({length:Math.min(limit,items.length)},async()=>{
    while(true){const index=next++;if(index>=items.length)return;try{output[index]=await mapper(items[index],index)}catch(error){if(error?.cause instanceof TypeError)throw error;output[index]=null}}
  })
  await Promise.all(workers);return output
}
function sourceForPage(source,page) {
  if(source.boardExplicit)return source.board===(page==='影视直播'?'影视直播':page==='短剧'?'短剧':'影视点播')
  return true
}
function renderGuide(message,detail='') {
  return '<p class="vod-empty-inline">'+esc(message)+(detail?' · '+esc(detail):'')+'</p>'
}
function renderSourceCards(items) {
  const normalizedItems=items.map(item=>{const resolved=resolveCmsPoster(item);return {...item,poster:resolved.url||httpUrl(item.poster),posterField:resolved.field||item.posterField||'',posterOriginalSrc:resolved.originalSrc||item.posterOriginalSrc||resolved.url}})
  const posterItems=normalizedItems.map((item,index)=>({item,index})).filter(({item})=>httpUrl(item.poster)&&String(item.title||'').trim())
  window.__velaVodRenderDiagnostics={inputCount:items.length,nonEmptyPosterCount:normalizedItems.filter(item=>httpUrl(item.poster)).length,renderedCount:posterItems.length,filteredCount:items.length-posterItems.length,rawPosterFields:[...new Set(normalizedItems.map(item=>item.posterField).filter(Boolean))],pagePosterField:'item.poster'}
  if(!posterItems.length)return '<p class="vod-empty-inline">暂时没有读取到真实海报片单。</p>'
  return '<div class="vod-grid">'+posterItems.map(({item,index})=>'<button type="button" class="vod-card" data-vod-item="'+index+'" aria-label="查看 '+esc(item.title)+' 详情"><span class="vod-poster"><img loading="lazy" data-vela-original-src="'+esc(item.posterOriginalSrc||item.poster)+'" src="'+esc(item.poster)+'" alt=""></span><b class="vod-card-title" title="'+esc(item.title)+'">'+esc(item.title)+'</b>'+(item.versions?.length?'<small class="vod-card-version-tags">'+item.versions.map(version=>esc(version)).join(' · ')+'</small>':'')+'</button>').join('')+'</div>'
}

export function mergeDuplicateVodItems(items=[]){
  const merged=[]
  const episodeKey=value=>String(value||'').normalize('NFKC').toLocaleLowerCase().replace(/第\s*0*(\d+)\s*[集话]?/g,'第$1集').replace(/[^a-z0-9\u4e00-\u9fff]/g,'')
  const versionOrder=['4K','2160P','1080P','720P','HD','TC','TS','枪版','尝鲜']
  for(const item of items){
    const title=String(item.title||'').trim(),titleKey=normalizeVodTitle(title)
    if(!title||!titleKey)continue
    const year=String(item.year||'').match(/\d{4}/)?.[0]||String(title).match(/(?:19|20)\d{2}/)?.[0]||''
    const region=String(item.region||item.area||item.vod_area||'').trim()
    const versions=extractVodVersions(item)
    const sourceNames=String(item.source||'').split(' / ').map(name=>name.trim()).filter(Boolean)
    const normalizedEpisodes=(item.episodes||[]).filter(ep=>httpUrl(ep.url)).map(ep=>{
      const raw=String(ep.name||'默认线路'),prefix=sourceNames.find(name=>raw.startsWith(name+' · '))
      const label=(prefix?raw.slice(prefix.length+3):raw).split(' · ').at(-1).trim()
      return {...ep,name:label||'默认线路',fallbackUrls:[...new Set([...(ep.fallbackUrls||[]),ep.url])]}
    })
    const filtered=classifyVodRecommendation(item)==='filter'
    const candidates=filtered?[]:merged.map(existing=>({existing,identity:matchVodIdentity(existing,item)}))
    const verified=candidates.find(entry=>entry.identity.status==='verified-match')
    const probable=candidates.find(entry=>entry.identity.status==='probable-match')
    if(!verified){
      const episodeMap=new Map()
      for(const ep of normalizedEpisodes){const key=episodeKey(ep.name);if(!episodeMap.has(key))episodeMap.set(key,{...ep,fallbackUrls:[...ep.fallbackUrls]});else{const current=episodeMap.get(key);current.fallbackUrls=[...new Set([...current.fallbackUrls,...ep.fallbackUrls])]}}
      merged.push({...item,year:year||item.year||'',region,versions,episodes:[...episodeMap.values()],sourceCount:Math.max(1,sourceNames.length),matchStatus:probable?'probable-match':(item.matchStatus||'unmatched'),matchReason:probable?.identity.reason||item.matchReason||'no-verified-cross-source-match',recommendationTier:filtered?'filter':(probable?'downrank':'keep'),_sourceNames:[...sourceNames],_titleKey:titleKey})
      continue
    }
    const current=verified.existing
    for(const name of sourceNames)if(!current._sourceNames.includes(name))current._sourceNames.push(name)
    const episodeMap=new Map(current.episodes.map(ep=>[episodeKey(ep.name),ep]))
    for(const ep of normalizedEpisodes){const key=episodeKey(ep.name),existing=episodeMap.get(key);if(existing)existing.fallbackUrls=[...new Set([...(existing.fallbackUrls||[existing.url]),...ep.fallbackUrls])];else{current.episodes.push(ep);episodeMap.set(key,ep)}}
    current.versions=[...new Set([...(current.versions||[]),...versions])].sort((a,b)=>versionOrder.indexOf(a)-versionOrder.indexOf(b))
    for(const field of ['poster','backdrop','description','synopsis','director','actors','cast','year','region','rating','season','sequelNumber','totalEpisodes'])if(!current[field]&&item[field])current[field]=item[field]
    current.fallbackUrls=[...new Set([...(current.fallbackUrls||[]),...(item.fallbackUrls||[])])]
    current.sourceCount=current._sourceNames.length;current.matchStatus='verified-match';current.recommendationTier='keep'
  }
  return merged.map(item=>{const {_sourceNames,_titleKey,...result}=item;return {...result,sourceCount:Math.max(Number(result.sourceCount)||0,_sourceNames?.length||0),episodesHaveSourcePrefix:false}})
}
function configuredVodSourcePools(){
  return splitVodSourcePool(combineSourceOptions([...BUILTIN_DEFAULT_SOURCES,...BUILTIN_BROWSE_SOURCES],readSources()))
}
async function loadDetailBackupCandidates(item){
  const sources=configuredVodSourcePools().b.filter(source=>source.type==='cms')
  if(!sources.length||!item?.title)return []
  const results=await Promise.allSettled(sources.map(source=>searchCmsSource(source,item.title)))
  return results.flatMap((result,index)=>result.status==='fulfilled'?result.value.map(candidate=>({...candidate,source:sources[index].name||candidate.source})):[])
    .filter(candidate=>matchVodIdentity(item,candidate).status==='verified-match')
}
function openEpisodePicker(root,item) {
  const old=root.querySelector('.vod-detail-overlay');old?.remove()
  window.velaLastVodDetail=item
  const bindClose=overlay=>overlay?.addEventListener('click',event=>{if(event.target.closest('[data-episode-close]')){overlay.remove();window.velaRestoreVodDetailOrigin?.()}})
  let episodes=Array.isArray(item.episodes)?item.episodes.filter(ep=>httpUrl(ep.url)):[]
  if(!episodes.length){
    const loading=root.querySelector('.vod-detail-overlay');loading?.remove()
    if(!item.sourceApi||!item.vodId)return
    const token=String(item.vodId)
    root.insertAdjacentHTML('beforeend','<div class="vod-detail-overlay"><section class="vod-detail-panel"><div class="vod-detail-copy"><h2>'+esc(item.title)+'</h2><p>正在读取影片详情与选集…</p></div></section></div>')
    const overlay=root.querySelector('.vod-detail-overlay')
    bindClose(overlay)
    fetchJson(cmsApiUrl(item.sourceApi,{ac:'detail',ids:token})).then(payload=>{
      const detail=rowsOf(payload)[0]||payload?.data?.vod||payload?.data||payload?.vod||payload
      const next={...item,description:String(detail?.vod_content??detail?.vod_blurb??detail?.description??item.description??''),director:String(detail?.vod_director??detail?.director??item.director??''),actors:String(detail?.vod_actor??detail?.actors??item.actors??''),episodes:extractCmsEpisodes(payload)}
      overlay.remove()
      if(next.episodes.length)openEpisodePicker(root,next)
      else{root.insertAdjacentHTML('beforeend','<div class="vod-detail-overlay"><section class="vod-detail-panel"><div class="vod-detail-copy"><h2>'+esc(item.title)+'</h2><p>该影片暂未取得有效播放选集。</p><button type="button" data-episode-close>返回</button></div></section></div>');bindClose(root.querySelector('.vod-detail-overlay'))}
    }).catch(error=>{overlay.querySelector('.vod-detail-copy').innerHTML='<h2>'+esc(item.title)+'</h2><p>暂时无法读取影片选集：'+esc(error.message)+'</p><button type="button" data-episode-close>返回</button>'})
    return
  }
  const routes=new Map()
  episodes.forEach((episode,index)=>{const raw=String(episode.name||('第 '+(index+1)+' 集'));const split=raw.indexOf(' · ');const route=split>0?raw.slice(0,split):'默认线路';const label=split>0?raw.slice(split+3):raw;if(!routes.has(route))routes.set(route,[]);routes.get(route).push({episode,index,label})})
  const first=episodes[0]
  const resumeIndex=item.resumeUrl?Math.max(0,episodes.findIndex(ep=>ep.url===item.resumeUrl)):0
  const sections=[...routes].map(([route,rows])=>'<section class="vod-detail-route"><header><b>'+esc(route)+'</b><small>'+rows.length+' 个可播放选集</small></header><div class="vod-detail-episodes">'+rows.map(({episode,index,label})=>'<button type="button" data-episode="'+index+'"><span>'+esc(label)+'</span><small>播放</small></button>').join('')+'</div></section>').join('')
  const detailBackdrop=item.backdrop||item.poster
  const poster=detailBackdrop?'<img class="vod-detail-backdrop-image" src="'+esc(detailBackdrop)+'" alt="">':''
  const description=String(item.description||item.synopsis||'').replace(/<[^>]*>/g,' ').trim()
  const castNames=[...(item.director?[{name:'导演 '+item.director}]:[]),...(Array.isArray(item.cast)?item.cast.map(value=>typeof value==='string'?{name:value}:value).filter(value=>value?.name):String(item.actors||'').split(/[,，、/]/).map(name=>({name:name.trim()})).filter(value=>value.name))].slice(0,8)
  const castMarkup=castNames.length?'<div class="vod-detail-cast">'+castNames.map(person=>'<span>'+(person.avatar?'<img src="'+esc(person.avatar)+'" alt="">':'<i>'+esc(String(person.name).slice(0,1))+'</i>')+esc(person.name)+'</span>').join('')+'</div>':'<div class="vod-detail-cast"><span><i>·</i>演职员资料暂缺</span></div>'
  const versionMarkup=(item.versions||extractVodVersions(item)).length?'<div class="vod-detail-version-tags">版本：'+(item.versions||extractVodVersions(item)).map(version=>'<span>'+esc(version)+'</span>').join('')+'</div>':''
  root.insertAdjacentHTML('beforeend','<div class="vod-detail-overlay"><button type="button" class="vod-detail-dismiss" data-episode-close aria-label="关闭详情"></button><section class="vod-detail-panel"><div class="vod-detail-backdrop">'+poster+'<div class="vod-detail-backdrop-shade"></div></div><div class="vod-detail-topline"><span>VELA ORIGINAL EXPERIENCE</span><button type="button" data-episode-close aria-label="关闭详情">×</button></div><div class="vod-detail-copy"><small>影片详情</small><h2>'+esc(item.title||'未命名内容')+'</h2><p>'+esc(item.year||'')+(item.group?' · '+esc(item.group):'')+(item.rating?' · '+esc(item.rating)+'分':'')+'</p>'+versionMarkup+'<button type="button" class="vod-detail-play" data-episode="'+resumeIndex+'">▶ '+(item.resumeUrl?'继续观看':'播放')+'</button></div><p class="vod-detail-description">'+esc(description||'暂无简介资料，以下内容仅展示当前来源实际提供的信息。')+'</p>'+castMarkup+'<div class="vod-detail-rail"><div class="vod-detail-rail-heading"><b>选集</b><span>选择后直接播放</span></div><div class="vod-detail-route-track">'+sections+'</div></div></section></div>')
  const overlay=root.querySelector('.vod-detail-overlay')
  overlay.addEventListener('click',event=>{
    if(event.target.closest('[data-episode-close]')){overlay.remove();window.velaRestoreVodDetailOrigin?.();return}
    const button=event.target.closest('[data-episode]');if(!button)return
    const episode=episodes[Number(button.dataset.episode)];if(!episode?.url)return
    const episodeLabel=String(episode.name||'').split(' · ').at(-1).trim()
    const routes=episodes.filter(candidate=>String(candidate.name||'').split(' · ').at(-1).trim()===episodeLabel).flatMap(candidate=>candidate.fallbackUrls||[candidate.url]);const orderedRoutes=[...new Set([...(episode.fallbackUrls||[]),...routes].filter(Boolean))]
    window.dispatchEvent(new CustomEvent('vela:play-vod',{detail:{url:episode.url,routes:orderedRoutes,title:item.title+' · '+episode.name,itemTitle:item.title,year:item.year,poster:item.poster,episode:episode.name,episodes,source:'',resumePosition:episode.url===item.resumeUrl?Number(item.resumePosition)||0:0}}))
    overlay.remove()
  })
  if(!item._velaBLayerLoaded){
    void loadDetailBackupCandidates(item).then(candidates=>{
      if(!overlay.isConnected||!candidates.length)return
      const known=new Set(episodes.map(episode=>episode.url));let added=0
      for(const candidate of candidates){
        for(const episode of candidate.episodes||[]){
          if(!httpUrl(episode.url)||known.has(episode.url))continue
          known.add(episode.url);added++
          episodes.push({...episode,name:(candidate.source||'备用来源')+' · '+String(episode.name||'默认线路'),fallbackUrls:[episode.url]})
        }
        item.versions=[...new Set([...(item.versions||[]),...(candidate.versions||[])])]
      }
      if(!added)return
      item.episodes=episodes;item._velaBLayerLoaded=true;window.velaLastVodDetail=item
      const track=overlay.querySelector('.vod-detail-route-track')
      if(track){
        const byRoute=new Map()
        episodes.forEach((episode,index)=>{const raw=String(episode.name||('第 '+(index+1)+' 集'));const split=raw.indexOf(' · ');const route=split>0?raw.slice(0,split):'默认线路';const label=split>0?raw.slice(split+3):raw;if(!byRoute.has(route))byRoute.set(route,[]);byRoute.get(route).push({index,label})})
        track.innerHTML=[...byRoute].map(([route,rows])=>'<section class="vod-detail-route"><header><b>'+esc(route)+'</b><small>'+rows.length+' 个可播放选集</small></header><div class="vod-detail-episodes">'+rows.map(({index,label})=>'<button type="button" data-episode="'+index+'"><span>'+esc(label)+'</span><small>播放</small></button>').join('')+'</div></section>').join('')
        const note=overlay.querySelector('.vod-detail-rail-heading span');if(note)note.textContent='已按需补充核验备线'
      }
    }).catch(()=>{})
  }
}
function sourceFormMarkup() {
  return '<section class="vod-import-panel" hidden><header><b>添加本机影视源</b><button type="button" data-vod-close-import>×</button></header><div class="vod-import-fields"><label>源格式<select id="vod-source-type"><option value="auto">自动识别</option><option value="cms">苹果 CMS V10 JSON</option><option value="m3u">M3U / M3U8</option><option value="xtream">Xtream</option><option value="uz">TVBox / UZ JSON（仅纯数据）</option></select></label><label>内容板块<select id="vod-source-board"><option value="auto">自动归类</option><option value="影视直播">影视直播</option><option value="影视点播">影视点播</option><option value="短剧">短剧</option></select></label><label>源名称<input id="vod-source-name" placeholder="自动识别"></label><label class="vod-source-url-field">源地址<input id="vod-source-url" type="url" placeholder="https://..."></label><label class="vod-source-user-field" hidden>Xtream 用户名<input id="vod-source-user"></label><label class="vod-source-pass-field" hidden>Xtream 密码<input id="vod-source-pass" type="password"></label><button type="button" data-vod-open-file aria-label="从本机选择源文件">选择文件</button></div><input id="vod-source-file" type="file" accept=".json,.m3u,.m3u8,.txt" hidden><p class="vod-import-status" aria-live="polite"></p><footer><button type="button" data-vod-open-qr>手机扫码传源</button><button type="button" data-vod-save-source>保存并读取分类</button></footer></section>'
}
function qrDialogMarkup() {
  return '<div class="vod-qr-overlay" hidden><button class="vod-qr-backdrop" data-vod-close-qr></button><section class="vod-qr-panel"><header><b>手机扫码传源</b><button type="button" data-vod-close-qr>×</button></header><img class="vod-qr-image" alt="本机局域网传源二维码"><p class="vod-qr-address"></p><small>仅本机局域网可访问 · 一次性令牌 · 5 分钟失效 · 不经过公网或私人云</small></section></div>'
}
async function parseAndSaveImport({url='',content='',filename='',name='',forcedType='auto',forcedBoard='auto'}) {
  let body=String(content||'').trim()
  let sourceUrl=httpUrl(url)
  if(sourceUrl&&/\.(?:js|jar)(?:$|[?#])/i.test(sourceUrl))throw new Error('客户端只接受标准 JSON/M3U，拒绝读取远程 JS/JAR。')
  const label=String(name||filename||'').replace(/\.[^.]+$/,'').trim()
  const hint=(filename+' '+sourceUrl).toLowerCase()
  let type=forcedType
  if(type==='auto'){
    const parsedUrl=sourceUrl?new URL(sourceUrl):null
    if(isStrictExtM3u(body)||/\.m3u8?(?:$|\?)/.test(hint)||parsedUrl?.searchParams.get('type')?.includes('m3u'))type='m3u'
    else if(/\.js(?:$|\?)/.test(hint))throw new Error('客户端只接受标准 JSON/M3U，拒绝导入远程 JS。')
    else if(parsedUrl?.pathname.toLowerCase().endsWith('/player_api.php'))type='xtream'
    else if(sourceUrl&&!/\.json(?:$|\?)/.test(hint))type='cms'
    else type=safeJson(body)?'uz':'cms'
  }
  if(sourceUrl&&type==='cms'&&!body&&!/\.json(?:$|[?#])/.test(hint)){
    const board=forcedBoard==='auto'?classifyBoard(label,'',hint):forcedBoard
    saveSource({id:'cms-'+sourceUrl,type:'cms',name:label||new URL(sourceUrl).hostname,api:sourceUrl,board,boardExplicit:forcedBoard!=='auto'})
    return {count:1,name:label||new URL(sourceUrl).hostname,board,items:0}
  }
  if(!body&&sourceUrl){
    if(/\.(?:js|jar)(?:$|[?#])/i.test(sourceUrl))throw new Error('为保持客户端纯数据导入，拒绝读取远程 JS/JAR 文件。请提供标准 JSON 或 M3U。')
    const response=await fetch(sourceUrl,{headers:{Accept:'application/json,text/plain,audio/x-mpegurl,*/*'}})
    if(!response.ok)throw new Error('读取源失败 HTTP '+response.status)
    body=await response.text()
  }
  let board=forcedBoard==='auto'?classifyBoard(label,'',hint):forcedBoard
  if(type==='m3u'){
    diagnoseM3uSources([{sourceId:'imported-m3u',text:body}])
    if(!isStrictExtM3u(body))throw new Error('不是有效 M3U 播放列表')
    const rows=parseM3u(body,label||'M3U')
    if(!rows.length)throw new Error('M3U 中没有可解析的 HTTP(S) 播放地址')
    const contentId=await storeText(filename||label||'本地 M3U',body)
    const id='m3u-'+contentId
    saveSource({id,type:'m3u',name:label||filename||'本机 M3U',contentId,board:forcedBoard==='auto'?classifyBoard(label):board,boardExplicit:forcedBoard!=='auto',itemCount:rows.length})
    return {count:1,name:label||filename||'本机 M3U',board,items:rows.length}
  }
  if(type==='xtream'){
    const parsed=sourceUrl?new URL(sourceUrl):null
    const username=parsed?.searchParams.get('username')||''
    const password=parsed?.searchParams.get('password')||''
    if(!parsed||!username||!password)throw new Error('Xtream 请填写服务地址、用户名和密码后保存')
    const baseUrl=parsed.origin+(parsed.pathname.toLowerCase().endsWith('/player_api.php')?parsed.pathname.slice(0,-'player_api.php'.length):'/')
    const source={id:'xtream-'+baseUrl+'-'+username,type:'xtream',name:label||parsed.hostname,baseUrl,username,password,board,boardExplicit:forcedBoard!=='auto'}
    const api=new URL('player_api.php',baseUrl.endsWith('/')?baseUrl:baseUrl+'/')
    api.search=new URLSearchParams({username,password,action:'get_vod_categories'}).toString()
    await fetchJson(api.href);saveSource(source)
    return {count:1,name:source.name,board,items:0}
  }
  if(type==='uz'&&/\.js(?:$|\?)/.test(hint))throw new Error('客户端不读取或执行远程 JS；请导入标准 JSON 配置。')
  const payload=safeJson(body)
  if(!payload)throw new Error('未识别到 CMS V10 / UZ JSON 内容')
  const sites=payload.sites||payload.providers||payload.data?.sites
  if(Array.isArray(sites)||payload.lives||payload.live||payload.data?.lives||payload.data?.live){
    const extracted=extractTvBoxDataConfig(payload,sourceUrl||'')
    const imported=[]
    extracted.jsonSites.forEach(site=>{
      const api=site.api
      saveSource({id:'cms-'+api,type:'cms',name:site.name||label||site.domain,api,board:forcedBoard==='auto'?classifyBoard(site.name||label):board,boardExplicit:forcedBoard!=='auto',tvboxType:1})
      imported.push(site)
    })
    if(extracted.xmlCandidates.length){
      const key='vela-tvbox-xml-candidates'
      let previous=[];try{previous=JSON.parse(localStorage.getItem(key)||'[]')}catch{}
      const byDomain=new Map((Array.isArray(previous)?previous:[]).map(row=>[row.domain,row]))
      for(const site of extracted.xmlCandidates)byDomain.set(site.domain,{name:site.name,api:site.api,domain:site.domain,type:0,format:'xml',normalizationPending:true,importedAtMs:Date.now()})
      localStorage.setItem(key,JSON.stringify([...byDomain.values()]))
    }
    extracted.liveFeeds.forEach(feed=>{
      saveSource({id:'m3u-'+feed.url,type:'m3u',name:feed.name||label||feed.domain,url:feed.url,board:'影视直播',boardExplicit:true,tvboxLive:true})
      imported.push(feed)
    })
    if(!imported.length&&!extracted.xmlCandidates.length)throw new Error('配置中没有可安全提取的 type=0 XML、type=1 JSON 站点或直播源；插件/JAR/JS/凭据项已跳过。')
    return {count:imported.length+extracted.xmlCandidates.length,name:label||'TVBox 纯数据配置',board,items:imported.length,xmlPending:extracted.xmlCandidates.length,liveFeeds:extracted.liveFeeds.length,skipped:extracted.skipped}
  }
  const rows=rowsOf(payload)
  if(rows.some(row=>extractCmsEpisodes(row).length)){
    const contentId=await storeText(filename||label||'CMS JSON',body)
    saveSource({id:'cms-file-'+contentId,type:'cms-file',name:label||filename||'本地 CMS JSON',contentId,board,boardExplicit:forcedBoard!=='auto',itemCount:rows.length})
    return {count:1,name:label||filename||'本地 CMS JSON',board,items:rows.length}
  }
  if(sourceUrl&&type==='cms'){
    saveSource({id:'cms-'+sourceUrl,type:'cms',name:label||new URL(sourceUrl).hostname,api:sourceUrl,board,boardExplicit:forcedBoard!=='auto'})
    return {count:1,name:label||new URL(sourceUrl).hostname,board,items:0}
  }
  throw new Error('JSON 中没有可识别的 CMS API、UZ 站点或含真实播放地址的片单')
}
export function renderSourceHealthPanel(catalog=sourceCatalog) {
  const providers=Array.isArray(catalog?.providers)?catalog.providers:[]
  const publicApis=Array.isArray(catalog?.publicCmsApis)?catalog.publicCmsApis:[]
  const gradeLabel=grade=>({A:'A级实测出画',B:'B级备用候选',C:'C级异常隐藏',D:'D级失效剔除'}[grade]||'C级异常隐藏')
  const gradeRecords=[
    ...publicApis,
    ...providers.flatMap(provider=>(provider.candidatePool||[])),
    ...providers.filter(provider=>!(provider.candidatePool||[]).length)
  ]
  const sampleChecks=gradeRecords.flatMap(record=>record.samplePlaybackChecks||[])
  const deadSampleCount=sampleChecks.filter(check=>gradeVodSource(check)==='D').length
  const rank={A:4,B:3,C:2,D:1}
  const unique=new Map()
  gradeRecords.forEach((record,index)=>{
    const key=String(record.api||record.configUrl||record.name||('candidate-'+index)).trim().toLowerCase()
    const previous=unique.get(key)
    if(!previous||rank[gradeVodSource(record)]>rank[gradeVodSource(previous)])unique.set(key,record)
  })
  const counts={A:0,B:0,C:0,D:0}
  for(const record of unique.values())counts[gradeVodSource(record)]++
  const stageLabel=provider=>gradeLabel(gradeVodSource(provider))
  const candidateLabel=site=>gradeLabel(gradeVodSource(site))
  const providerRows=providers.map(provider=>{
    const pool=Array.isArray(provider.candidatePool)?provider.candidatePool:[]
    const candidates=pool.map(site=>'<li><b>'+esc(site.name||'未命名来源')+'</b><span>'+esc(candidateLabel(site))+'</span></li>').join('')
    return '<li class="vod-health-provider"><div><b>'+esc(provider.name||'未命名来源')+'</b><span>'+esc(stageLabel(provider))+'</span></div>'+(candidates?'<ul class="vod-health-candidates">'+candidates+'</ul>':'')+'</li>'
  }).join('')
  const publicRows=publicApis.map(api=>'<li><b>'+esc(api.name||'公开候选来源')+'</b><span>'+esc(gradeLabel(gradeVodSource(api)))+'</span></li>').join('')
  return '<details class="vod-source-health"><summary><span>播放来源分级</span><small>A '+counts.A+' · B '+counts.B+' · C '+counts.C+' · D '+counts.D+' · 死链样本 '+deadSampleCount+'</small></summary><div class="vod-source-health-body"><p>A 级只在真实首帧验证后上墙；B 级只作为备用候选；C 级隐藏；D 级失效剔除。HTTP 200、接口非空或媒体字节可读都不能代替真实首帧。</p><ul class="vod-health-providers">'+(providerRows||'<li>暂无来源记录。</li>')+'</ul>'+(publicRows?'<h4>公开 CMS 候选来源</h4><ul class="vod-health-public">'+publicRows+'</ul>':'')+'</div></details>'
}

export function mountVodCatalog(category,root) {
  syncExternalProxyAllowlist()
  if(root.dataset.vodMounted===category){root._velaRefreshVodCatalog?.();if(window.velaPendingVodDetail&&typeof window.velaOpenVodDetail==='function'){const pending=window.velaPendingVodDetail;window.velaPendingVodDetail=null;window.velaOpenVodDetail(pending)}return}
  root._velaAbortController?.abort();root._velaQrUnsubscribe?.();root.dataset.qrListener='';window.velaWindow?.stopLanSourceTransfer?.();root.dataset.vodMounted=category
  const abortController=new AbortController();root._velaAbortController=abortController
  root.innerHTML='<div class="vod-source-toolbar"><div class="vod-source-discovery"><label class="vod-search-box"><span aria-hidden="true">⌕</span><input type="search" data-vod-search placeholder="搜索片名 / 演员 / 年份" aria-label="搜索当前片单"></label><label class="vod-source-switch-wrap"><span>来源</span><select data-vod-source-switch aria-label="选择影视来源"><option value="all">全部内容</option></select></label></div><div class="vod-source-actions"><button type="button" data-vod-open-import>＋ 添加来源</button></div></div><p class="vod-compat-notice" data-vod-compat-notice hidden></p><div class="vod-category-menu" role="tablist" aria-label="当前生效源的真实分类"></div><p class="vod-status" aria-live="polite">正在读取本机已绑定源…</p><div class="vod-content-list"></div>'+sourceFormMarkup()+qrDialogMarkup()
  root.parentElement?.classList.add('vod-experience-ready');root.classList.remove('vela-vod-light')
  window.velaOpenVodDetail=item=>{window.velaVodDetailOriginPage=window.velaCurrentPage||'精选';window.velaVodDetailReturnFocus=document.activeElement;openEpisodePicker(root,item)}
  if(window.velaPendingVodDetail){const pending=window.velaPendingVodDetail;window.velaPendingVodDetail=null;Promise.resolve().then(()=>openEpisodePicker(root,pending))}
  const menu=root.querySelector('.vod-category-menu'),status=root.querySelector('.vod-status'),content=root.querySelector('.vod-content-list')
  const toolbar=root.querySelector('.vod-source-toolbar')
  root.querySelector('.vod-sort-tabs')?.addEventListener('click',event=>{const button=event.target.closest('[data-vod-sort]');if(!button)return;sortMode=button.dataset.vodSort;renderFilteredItems()})
  const form=root.querySelector('.vod-import-panel'),qr=root.querySelector('.vod-qr-overlay')
  const showCatalogChrome=visible=>{toolbar.hidden=false;menu.hidden=!visible;status.hidden=false}
  let groups=[],selected=null,activeItems=[],sortMode='latest',qrStop=null,selectedSourceId=localStorage.getItem('vela-vod-active-source-'+category)||(BUILTIN_DEFAULT_SOURCES.find(source=>sourceForPage(source,category))?.id||'all')
  const sourceSelect=root.querySelector('[data-vod-source-switch]'),searchInput=root.querySelector('[data-vod-search]')
  const allScopedSources=()=>readSources().filter(source=>sourceForPage(source,category))
  const availableSources=()=>{const pools=splitVodSourcePool(combineSourceOptions([...BUILTIN_DEFAULT_SOURCES,...BUILTIN_BROWSE_SOURCES],allScopedSources()));return [...pools.a,...pools.custom].filter(source=>sourceForPage(source,category))}
   const scopedSources=()=>{const ordered=availableSources();if(selectedSourceId==='backup')selectedSourceId='all';if(selectedSourceId==='all')return ordered;return ordered.filter(source=>source.id===selectedSourceId)}
   function syncSourceSwitch(){const sources=availableSources();if(selectedSourceId==='backup')selectedSourceId='all';selectedSourceId='all';if(sourceSelect){sourceSelect.innerHTML='<option value="all">全部内容</option>';sourceSelect.value='all';sourceSelect.disabled=true}}
  function setStatus(message){status.textContent=message}
  function showForm(){form.hidden=false;form.querySelector('#vod-source-url')?.focus({preventScroll:true})}
  function hideForm(){form.hidden=true}
  async function closeQr(){qr.hidden=true;await window.velaWindow?.stopLanSourceTransfer?.();qrStop?.();qrStop=null}
  async function openQr(){
    if(!window.velaWindow?.startLanSourceTransfer){setStatus('当前运行环境不支持本机局域网接收；请使用 VELA Windows / Android 客户端扫码传源，或导入本地文件。');return}
    try{
      const session=await window.velaWindow.startLanSourceTransfer()
      qr.querySelector('.vod-qr-image').src=session.qrDataUrl
      qr.querySelector('.vod-qr-address').textContent=session.address
      qr.hidden=false
    }catch(error){setStatus('无法开启本机扫码接收：'+error.message)}
  }
  function renderGroups(){
    menu.innerHTML=groups.map((group,index)=>'<button type="button" role="tab" aria-selected="'+(selected?.key===group.key)+'" class="'+(selected?.key===group.key?'active':'')+'" data-vod-group="'+index+'">'+esc(group.name)+'</button>').join('')
    menu.querySelectorAll('[data-vod-group]').forEach(button=>button.addEventListener('click',()=>selectGroup(groups[Number(button.dataset.vodGroup)])))
  }
  let globalSearchToken=0
  function renderFilteredItems(){
    const query=searchInput.value.trim().toLocaleLowerCase()
    const filtered=(query?activeItems.filter(item=>(String(item.title)+' '+String(item.year)+' '+String(item.group)).toLocaleLowerCase().includes(query)):activeItems).filter(item=>category!=='精选'||classifyVodRecommendation(item)!=='filter').slice().sort((a,b)=>({keep:0,downrank:1,filter:2}[a.recommendationTier||classifyVodRecommendation(a)]??0)-({keep:0,downrank:1,filter:2}[b.recommendationTier||classifyVodRecommendation(b)]??0))
    const metric=item=>sortMode==='popular'?Number(item.popularity)||0:(Date.parse(item.publishedAt)||0)
    const hasMetric=filtered.some(item=>metric(item)>0)
    if(hasMetric)filtered.sort((a,b)=>({keep:0,downrank:1,filter:2}[a.recommendationTier||classifyVodRecommendation(a)]??0)-({keep:0,downrank:1,filter:2}[b.recommendationTier||classifyVodRecommendation(b)]??0)||metric(b)-metric(a))
    const sortTabs=root.querySelector('.vod-sort-tabs')
    if(sortTabs){sortTabs.querySelectorAll('[data-vod-sort]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.vodSort===sortMode)));sortTabs.hidden=filtered.length===0}
    content.innerHTML=(filtered.length&&!hasMetric?'<p class="vod-sort-note">来源未提供可核验的'+(sortMode==='popular'?'热度':'上线时间')+'数据，不生成虚假榜单。</p>':'')+renderSourceCards(filtered)
    content.dataset.filteredCount=String(filtered.length)
  }
  async function searchAcrossEnabledSources(){
    const query=searchInput.value.trim().toLocaleLowerCase(),token=++globalSearchToken
    if(!query){if(selected)await selectGroup(selected);return}
     const sources=scopedSources()
     setStatus('正在搜索 '+sources.length+' 个来源的全部分类…')
    content.innerHTML='<p class="vod-loading">正在检索全部启用来源与分类…</p>'
    const loaded=await Promise.allSettled(sources.map(groupsForSource))
    if(token!==globalSearchToken)return
    const allGroups=loaded.flatMap(result=>result.status==='fulfilled'?result.value:[])
    const rows=await Promise.allSettled(allGroups.map(group=>group.loader()))
    if(token!==globalSearchToken)return
    const matches=[]
    rows.forEach((result,index)=>{if(result.status!=='fulfilled')return;for(const item of result.value){
      if(!httpUrl(item.poster)||!String(item.title||'').trim())continue
       if([item.title,item.year,item.group,item.source,allGroups[index].name].join(' ').toLocaleLowerCase().includes(query)){
         const sourceName=item.source||allGroups[index].sourceName||'备用来源'
         matches.push({...item,source:sourceName})
       }
     }})
     activeItems=mergeDuplicateVodItems(matches);content.innerHTML=renderSourceCards(activeItems);content.dataset.filteredCount=String(activeItems.length)
     setStatus('搜索完成：'+activeItems.length+' 部真实海报影片')
  }
  async function selectGroup(group){
    selected=group;sourceAccessNotice='';renderGroups();content.innerHTML='<p class="vod-loading">正在读取真实影片海报与片名…</p>';setStatus('正在加载分类：'+group.name)
    try{
      const items=await group.loader()
      activeItems=mergeDuplicateVodItems(items.filter(item=>httpUrl(item.poster)&&String(item.title||'').trim()))
      renderFilteredItems()
      if(sourceAccessNotice)content.insertAdjacentHTML('afterbegin','<p class="vod-source-access-notice">'+esc(sourceAccessNotice)+' 原生端直连能力需在目标设备单独验证。</p>')
      setStatus((activeItems.length?'已读取 '+activeItems.length+' 部真实影片 · '+group.sourceName:'该分类暂未返回真实海报影片')+(sourceAccessNotice?' · 当前使用缓存，浏览器访问受限':''))
    }catch(error){activeItems=[];const reason=error?.cause?describeBrowserFetchFailure(error.cause,group.sourceUrl,location.origin):String(error?.message||'读取失败');content.innerHTML='<div class="vod-empty-inline vod-source-error"><b>当前来源暂时无法读取</b><p>'+esc(error?.message||reason)+'</p><small>浏览器跨域限制不代表媒体地址失效；原生端直连能力需在目标设备单独验证。</small></div>';setStatus('来源读取受限：'+reason)}
  }
  async function refreshSourceMenu(){
    syncSourceSwitch()
    const sources=scopedSources()
    groups=[]
    if(!sources.length){
      showCatalogChrome(false)
      menu.innerHTML=''
       content.innerHTML=renderGuide('片单来源暂时不可用','正在保留真实片单与播放地址，不展示虚构海报。')
       setStatus('正在等待可用来源；请稍后重试。')
      return
    }
    showCatalogChrome(true)
    setStatus('正在读取 '+sources.length+' 个本机来源的真实分类…')
    const pageBoard=category==='影视直播'?'影视直播':category==='短剧'?'短剧':'影视点播'
    const filterPageGroups=rows=>{
      let visible=rows.filter(group=>group.board===pageBoard)
      if(category==='戏曲')visible=visible.filter(group=>/戏曲|戏剧|京剧|豫剧|昆曲|越剧|黄梅戏|粤剧|评剧/.test(group.name))
      const pattern=({电影:/电影/,电视剧:/电视剧|剧集|连续剧/,综艺:/综艺/,动漫:/动漫|动画/,短剧:/短剧|微短剧/})[category]
      if(pattern)visible=visible.filter(group=>pattern.test(group.name))
      return visible
    }
    const sourceLoads=sources.map(source=>groupsForSource(source))
    try{
      const first=await Promise.any(sourceLoads.map(async promise=>{const rows=filterPageGroups(await promise);if(!rows.length)throw new Error('no matching source categories');return rows}))
      groups=first;showCatalogChrome(true);renderGroups();selected=groups[0];await selectGroup(selected)
    }catch{}
    const loaded=await Promise.allSettled(sourceLoads)
    const sourceFailures=loaded.map((result,index)=>result.status==='rejected'?{source:sources[index],error:result.reason}:null).filter(Boolean)
    const browserAccessNotice=[...new Set(sourceFailures.filter(item=>item.error?.cause instanceof TypeError).map(item=>describeBrowserFetchFailure(item.error.cause,item.source.api||item.source.url||'',location.origin)))].join('；')
    groups=[]
    loaded.forEach((result,index)=>{if(result.status==='fulfilled')groups.push(...result.value);else setStatus(sources[index].name+' 分类读取失败：'+result.reason.message)})
    groups=filterPageGroups(groups)
    const compatibilityNotices=sources.map(source=>source.compatibilityNotice).filter(Boolean)
    const notice=root.querySelector('[data-vod-compat-notice]')
    if(notice&&compatibilityNotices.length){notice.textContent=[...new Set(compatibilityNotices)].join('；');notice.hidden=false}
    else if(notice){notice.textContent='';notice.hidden=true}
    const merged=new Map()
    groups.forEach(group=>{
      const key=String(group.name||'').toLowerCase().replace(/[\s·•_-]/g,'')
      if(!merged.has(key))merged.set(key,{...group,loaders:[group.loader],sourceNames:[group.sourceName],sourceUrls:[group.sourceUrl]})
      else{
        const current=merged.get(key)
        current.loaders.push(group.loader)
        current.sourceUrls.push(group.sourceUrl)
        if(!current.sourceNames.includes(group.sourceName))current.sourceNames.push(group.sourceName)
      }
    })
    groups=[...merged.values()].map(group=>({...group,sourceName:group.sourceNames.join(' / '),loader:async()=>{
        const results=await Promise.allSettled(group.loaders.map(load=>load()))
        const failed=results.map((result,index)=>result.status==='rejected'?{error:result.reason,url:group.sourceUrls[index]}:null).filter(Boolean)
        if(failed.length){const notices=failed.map(item=>describeBrowserFetchFailure(item.error?.cause||item.error,item.url,location.origin));sourceAccessNotice=[...new Set([sourceAccessNotice,...notices].filter(Boolean))].join('；')}
         const all=results.flatMap((result,index)=>{
           if(result.status!=='fulfilled')return []
           const sourceName=group.sourceNames[index]||group.sourceName||'备用来源'
           return result.value.map(item=>({...item,source:sourceName,episodes:(item.episodes||[]).map(ep=>({...ep,name:sourceName+' · '+String(ep.name||'默认线路')})),episodesHaveSourcePrefix:true}))
         })
         if(!all.length&&failed.length)throw failed[0].error
         return mergeDuplicateVodItems(all)
      }}))
      .sort((a,b)=>categorySort(a.name)-categorySort(b.name)||a.name.localeCompare(b.name,'zh-CN'))
    if(!groups.length){
      showCatalogChrome(false)
      menu.innerHTML=''
      content.innerHTML=renderGuide('暂时没有读取到影片','稍后可重试。')
      setStatus(browserAccessNotice?'部分内容暂时无法读取，其他来源仍会继续尝试。':'暂时没有读取到影片。')
      return
    }
    selected=groups[0];renderGroups();await selectGroup(selected)
    if(browserAccessNotice){content.insertAdjacentHTML('afterbegin','<p class="vod-source-access-notice">部分来源无法由浏览器读取（可能是跨域或网络限制），不代表媒体源失效；原生端直连能力需在目标设备单独验证。 '+esc(browserAccessNotice)+'</p>');setStatus('已加载可用来源；另有来源受浏览器访问限制。')}
  }
  async function saveXtream(){
    let baseUrl=httpUrl(root.querySelector('#vod-source-url').value)
    if(baseUrl){const parsed=new URL(baseUrl);if(parsed.pathname.toLowerCase().endsWith('/player_api.php'))parsed.pathname=parsed.pathname.slice(0,-'player_api.php'.length);parsed.search='';baseUrl=parsed.href}
    const username=root.querySelector('#vod-source-user').value.trim()
    const password=root.querySelector('#vod-source-pass').value
    const name=root.querySelector('#vod-source-name').value.trim()||'Xtream'
    const selectedBoard=root.querySelector('#vod-source-board').value
    if(!baseUrl||!username||!password)throw new Error('请填写有效 Xtream 地址、用户名和密码')
    const board=selectedBoard==='auto'?classifyBoard(name):selectedBoard
    const source={id:'xtream-'+baseUrl+'-'+username,type:'xtream',name,baseUrl,username,password,board,boardExplicit:selectedBoard!=='auto'}
    await fetchJson((()=>{const u=new URL('player_api.php',baseUrl.replace(/\/+$/,'')+'/');u.search=new URLSearchParams({username,password,action:'get_vod_categories'}).toString();return u.href})())
    saveSource(source);return {count:1,name,board:source.board,items:0}
  }
  async function saveForm(){
    const file=root.querySelector('#vod-source-file').files?.[0]
    const forcedType=root.querySelector('#vod-source-type').value,forcedBoard=root.querySelector('#vod-source-board').value
    const name=root.querySelector('#vod-source-name').value.trim()
    const url=root.querySelector('#vod-source-url').value.trim()
    if(forcedType==='xtream')return saveXtream()
    const content=file?await file.text():''
    return parseAndSaveImport({url,content,filename:file?.name||'',name,forcedType,forcedBoard})
  }
  sourceSelect?.addEventListener('change',()=>{selectedSourceId=sourceSelect.value;localStorage.setItem('vela-vod-active-source-'+category,selectedSourceId);void refreshSourceMenu()})
  let searchDebounceTimer
  searchInput.addEventListener('input',()=>{clearTimeout(searchDebounceTimer);searchDebounceTimer=setTimeout(()=>{if(searchInput.value.trim())void searchAcrossEnabledSources();else if(selected)void selectGroup(selected)},180)})
  root._velaRefreshVodCatalog=refreshSourceMenu
  root.addEventListener('click',async event=>{
    if(event.target.closest('[data-vod-open-import]')){showForm();return}
    if(event.target.closest('[data-vod-open-qr]')){openQr();return}
    if(event.target.closest('[data-vod-open-file]')){root.querySelector('#vod-source-file')?.click();return}
    if(event.target.closest('[data-vod-close-import]')){hideForm();return}
    if(event.target.closest('[data-vod-close-qr]')){closeQr();return}
    const card=event.target.closest('[data-vod-item]')
    if(card){const item=activeItems[Number(card.dataset.vodItem)];if(item){window.velaVodDetailOriginPage=window.velaCurrentPage||'精选';window.velaVodDetailReturnFocus=card;openEpisodePicker(root,item)}return}
    if(event.target.closest('[data-vod-save-source]')){
      const button=event.target.closest('[data-vod-save-source]'),label=form.querySelector('.vod-import-status')
      button.disabled=true;label.textContent='正在读取并识别源…'
      try{const result=await saveForm();label.textContent='已保存 '+result.count+' 个来源；归类：'+result.board+'。正在更新真实分类…';hideForm();await refreshSourceMenu()}
      catch(error){label.textContent='添加失败：'+error.message}
      finally{button.disabled=false}
    }
  },{signal:abortController.signal})
  root.querySelector('#vod-source-type').addEventListener('change',event=>{
    const xtream=event.target.value==='xtream'
    root.querySelectorAll('.vod-source-user-field,.vod-source-pass-field').forEach(el=>el.hidden=!xtream)
  })
  root.querySelector('#vod-source-file').addEventListener('change',event=>{
    const file=event.target.files?.[0];if(!file)return
    showForm()
    if(!root.querySelector('#vod-source-name').value)root.querySelector('#vod-source-name').value=file.name.replace(/\.[^.]+$/,'')
    root.querySelector('#vod-source-type').value=/\.m3u8?$/i.test(file.name)?'m3u':/\.js$/i.test(file.name)?'uz':'auto'
  })
  if(window.velaWindow?.onLanSourceImported&&!root.dataset.qrListener){
    root.dataset.qrListener='1'
    root._velaQrUnsubscribe=window.velaWindow.onLanSourceImported(async payload=>{
      await closeQr()
      form.hidden=false
      const urlInput=root.querySelector('#vod-source-url')
      const nameInput=root.querySelector('#vod-source-name')
      const typeInput=root.querySelector('#vod-source-type')
      const fileInput=root.querySelector('#vod-source-file')
      urlInput.value=payload.url||''
      fileInput.value=''
      nameInput.value=payload.name||payload.filename?.replace(/\.[^.]+$/,'')||''
      const detected=String(payload.filename||payload.url||'').toLowerCase()
      typeInput.value=isStrictExtM3u(payload.content||'')||/\.m3u8?(?:$|\?)/.test(detected)?'m3u':payload.url&&/player_api\.php/i.test(payload.url)?'xtream':'auto'
      if(typeInput.value==='xtream'&&payload.url){
        const parsed=new URL(payload.url)
        root.querySelector('#vod-source-user').value=parsed.searchParams.get('username')||''
        root.querySelector('#vod-source-pass').value=parsed.searchParams.get('password')||''
        if(parsed.pathname.toLowerCase().endsWith('/player_api.php'))parsed.pathname=parsed.pathname.slice(0,-'player_api.php'.length)
        parsed.search='';urlInput.value=parsed.href
      }
      typeInput.dispatchEvent(new Event('change',{bubbles:true}))
      if(payload.content){
        try{
          const file=new File([payload.content],payload.filename||'lan-source.json',{type:'text/plain'})
          const transfer=new DataTransfer();transfer.items.add(file);fileInput.files=transfer.files
        }catch(error){form.querySelector('.vod-import-status').textContent='接收成功，但当前环境无法将文件写入导入表单：'+error.message;showForm();return}
      }
      form.querySelector('.vod-import-status').textContent='手机内容已接收并自动识别格式。检查源名称与板块后，点击「保存并读取分类」即可写入本机。'
      showForm()
    })
  }
  root.addEventListener('keydown',event=>{
    if(event.key==='Escape'){if(!qr.hidden)closeQr();else if(!form.hidden)hideForm()}
    if(event.target.matches('[role=tab]')&&['ArrowRight','ArrowLeft'].includes(event.key)){
      event.preventDefault();const index=Number(event.target.dataset.vodGroup),next=(index+(event.key==='ArrowRight'?1:-1)+groups.length)%groups.length;menu.querySelector('[data-vod-group="'+next+'"]')?.focus()
    }
  },{signal:abortController.signal})
  refreshSourceMenu()
}
