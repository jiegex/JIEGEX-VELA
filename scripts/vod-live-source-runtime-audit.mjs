import fs from 'node:fs/promises'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import sourceCatalog from '../sources/vod.json' with { type: 'json' }
import { LIVE_PLAYLIST_BASELINE } from '../worker/live-playlist-baseline.js'
import { classifyLiveM3uDiscard } from '../src/live-channel-order.mjs'

const timeoutMs=8000, staleHosts=['ckzyjpg.top','jpzy01.com']
const publicIp=value=>{
 if(isIP(value)===4){const [a,b]=value.split('.').map(Number);return !(a===0||a===10||a===127||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&b===168)||(a===100&&b>=64&&b<=127)||a>=224)}
 if(isIP(value)===6){const v=value.toLowerCase();if(v.startsWith('::ffff:'))return publicIp(v.slice(7));return !(v==='::'||v==='::1'||v.startsWith('fc')||v.startsWith('fd')||v.startsWith('fe80')||v.startsWith('ff'))}
 return false
}
async function checkedUrl(raw){
 try{const url=new URL(String(raw||''));if(!['http:','https:'].includes(url.protocol)||url.username||url.password||[...url.searchParams.keys()].some(key=>/token|key|auth|password|passwd|username|cookie|secret/i.test(key)))return null;const host=url.hostname.replace(/^\[|\]$/g,'');const addresses=isIP(host)?[{address:host}]:await lookup(host,{all:true});return addresses.length&&addresses.every(x=>publicIp(x.address))?url:null}catch{return null}
}
async function probe(raw,range,maxBytes=65536){
 const started=Date.now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs)
 try{
  let url=await checkedUrl(raw);if(!url)return {ok:false,status:null,ms:Date.now()-started,error:'unsafe_or_invalid_url',text:'',mime:''}
  let response
  for(let hop=0;hop<3;hop++){
   response=await fetch(url,{headers:range?{Range:range}:{},redirect:'manual',signal:controller.signal})
   if(![301,302,303,307,308].includes(response.status))break
   const next=response.headers.get('location');if(!next)return {ok:false,status:response.status,ms:Date.now()-started,error:'redirect_without_location',text:'',mime:''}
   const checked=await checkedUrl(new URL(next,url).href);if(!checked||checked.protocol!==url.protocol)return {ok:false,status:response.status,ms:Date.now()-started,error:'unsafe_redirect',text:'',mime:''};url=checked
  }
  const reader=response.body?.getReader(),parts=[];let size=0
  while(reader&&size<maxBytes){const part=await reader.read();if(part.done)break;const chunk=part.value.subarray(0,maxBytes-size);parts.push(chunk);size+=chunk.length;if(chunk.length<part.value.length)break}
  try{await reader?.cancel()}catch{}
  const text=new TextDecoder().decode(Buffer.concat(parts))
  return {ok:response.status>=200&&response.status<300,status:response.status,ms:Date.now()-started,error:response.status>=200&&response.status<300?'':('http_'+response.status),text,mime:response.headers.get('content-type')||''}
 }catch(error){return {ok:false,status:null,ms:Date.now()-started,error:error?.name==='AbortError'?'timeout':'network_error',text:'',mime:''}}
 finally{clearTimeout(timer)}
}
const rowsOf=p=>[p?.list,p?.data?.list,p?.data,p?.vod,p?.items,Array.isArray(p)?p:null].find(Array.isArray)||[]
const titleOf=r=>String(r?.vod_name??r?.title??r?.name??'').trim()
const posterOf=r=>String(r?.vod_pic??r?.vod_pic_slide??r?.pic??r?.poster??'').trim()
const playOf=r=>String(r?.vod_play_url??r?.play_url??r?.url??'').trim()
const yearOf=r=>String(r?.vod_year??r?.year??'').match(/(?:19|20)\d{2}/)?.[0]||''
const norm=s=>String(s||'').toLowerCase().replace(/(?:4k|2160p|1080p|720p|fhd|hdr|hd|高清|超清|国语|中字|完整版)/gi,'').replace(/[^\p{L}\p{N}]/gu,'')
const missing=(rows,field)=>rows.length?rows.filter(row=>!String(row?.[field]||'').trim()).length/rows.length:Number.NaN
function firstM3u8(value){for(const group of String(value||'').split('$$$'))for(const entry of group.split('#')){const pair=entry.split('$'),raw=(pair.length>1?pair.slice(1).join('$'):entry).trim();try{const u=new URL(raw);if(/^https?:$/.test(u.protocol)&&/\.m3u8(?:$|[?#])/i.test(u.href)&&!u.username&&!u.password)return u.href}catch{}}return ''}
function stale(rows){const hits=Object.fromEntries(staleHosts.map(x=>[x,0]));for(const row of rows)for(const field of ['vod_pic','vod_pic_slide','pic','poster','vod_play_url','play_url','url'])for(const raw of (String(row?.[field]||'').match(/https?:\/\/[^\s$#|]+/gi)||[]))try{const host=new URL(raw).hostname.toLowerCase();for(const old of staleHosts)if(host===old||host.endsWith('.'+old))hits[old]++}catch{}return hits}
const candidates=[...(sourceCatalog.publicCmsApis||[]).map(x=>({...x,sourceName:x.name})),...(sourceCatalog.providers||[]).flatMap(p=>(p.sites||[]).map(x=>({...x,sourceName:(x.name||'CMS')+' · '+(p.name||'Provider')})))]
const sourceMap=new Map()
for(const row of candidates){if(!row.api||row.cookieFree!==true||row.requires_spider_jar||row.disabled_by_default&&row.type==='3')continue;const url=await checkedUrl(row.api);if(url&&!sourceMap.has(url.href))sourceMap.set(url.href,{name:String(row.sourceName||'内置源').replace(/[|\r\n]/g,' ').slice(0,70),api:url.href})}
const sources=[...sourceMap.values()],reports=[],movies=[]
for(const source of sources){
 const listUrl=new URL(source.api);listUrl.searchParams.set('ac','list');listUrl.searchParams.set('pg','1');listUrl.searchParams.set('limit','20')
 const list=await probe(listUrl.href,'',1024*1024);let listRows=[]
 if(list.ok)try{listRows=rowsOf(JSON.parse(list.text))}catch{}
 const ids=[...new Set(listRows.map(x=>String(x?.vod_id??x?.id??'')).filter(Boolean))].slice(0,5)
 let detail={ok:false,status:null,ms:0,error:ids.length?'not_tested':'no_ids',text:'',mime:''},detailRows=[]
 if(ids.length){const u=new URL(source.api);u.searchParams.set('ac','detail');u.searchParams.set('ids',ids.join(','));detail=await probe(u.href,'',1024*1024);if(detail.ok)try{detailRows=rowsOf(JSON.parse(detail.text))}catch{}}
 const detailById=new Map(detailRows.map(x=>[String(x?.vod_id??x?.id??''),x]))
 for(const row of listRows){const id=String(row?.vod_id??row?.id??'');const item={...row,...(detailById.get(id)||{})};if(titleOf(item))movies.push({title:titleOf(item),year:yearOf(item),poster:posterOf(item),play:playOf(item),source:source.name,m3u8:firstM3u8(playOf(item))})}
 const both=[...listRows,...detailRows]
 reports.push({source:source.name,list:{status:list.status,ms:list.ms,rows:listRows.length,missingPoster:missing(listRows,'vod_pic'),missingPlayUrl:missing(listRows,'vod_play_url'),error:list.error},detail:{status:detail.status,ms:detail.ms,rows:detailRows.length,missingPoster:missing(detailRows,'vod_pic'),missingPlayUrl:missing(detailRows,'vod_play_url'),error:detail.error},staleDomainHits:stale(both)})
}
const unique=new Map()
for(const row of movies){const key=norm(row.title);if(!key)continue;const duplicate=[...unique.values()].some(item=>norm(item.title)===key&&(!item.year||!row.year||item.year===row.year));if(duplicate)continue;unique.set(key+'|'+row.year,row);if(unique.size===5)break}
const samples=[]
for(const row of unique.values()){
 const poster=row.poster?await probe(row.poster,'bytes=0-0',4096):{ok:false,status:null,ms:0,error:'missing_poster',mime:''}
 const manifest=row.m3u8?await probe(row.m3u8,'bytes=0-16383',16384):{ok:false,status:null,ms:0,error:'missing_m3u8',mime:'',text:''}
 const manifestValid=manifest.ok&&(/^#EXTM3U/m.test(manifest.text)||/mpegurl|vnd.apple.mpegurl/i.test(manifest.mime))
 let segment={ok:false,status:null,ms:0,error:'manifest_unavailable',mime:''}
 if(manifestValid){const line=manifest.text.split(/\r?\n/).map(x=>x.trim()).find(x=>x&&!x.startsWith('#'));if(line)try{segment=await probe(new URL(line,row.m3u8).href,'bytes=0-1023',2048)}catch{segment.error='invalid_segment_url'}else segment.error='manifest_has_no_segment'}
 samples.push({title:row.title,source:row.source,playlistReadable:manifestValid,posterReadable:poster.ok&&/^image\//i.test(poster.mime),startPreflightReadable:manifestValid&&segment.ok,manifest:{status:manifest.status,ms:manifest.ms,error:manifest.error},poster:{status:poster.status,ms:poster.ms,error:poster.error},firstSegment:{status:segment.status,ms:segment.ms,error:segment.error}})
}
const live={updated_group:0,private_path:0,high_risk_dynamic_redirect:0,empty_url:0},lines=LIVE_PLAYLIST_BASELINE.split(/\r?\n/)
for(let i=0;i<lines.length;i++){const line=lines[i].trim();if(!line.startsWith('#EXTINF:'))continue;const url=lines.slice(i+1).map(x=>x.trim()).find(x=>x&&!x.startsWith('#'))||'';if(!url){live.empty_url++;continue}const group=(line.match(/group-title="([^"]*)"/i)||[])[1]||'';const reason=classifyLiveM3uDiscard({groupTitle:group,url});if(reason==='updated_group')live.updated_group++;else if(reason==='private_path')live.private_path++;else if(reason==='dynamic_php'||reason==='dynamic_redirect')live.high_risk_dynamic_redirect++}
const rate=key=>samples.length?samples.filter(x=>x[key]).length/samples.length:0,pct=x=>Number.isFinite(x)?Math.round(x*100)+'%':'N/A'
const md=['## VOD 逐源健康与真实媒体探活','','> 公开、无 Cookie/账号字段的内置 CMS；超时 8 秒，超过 3 秒标记慢源。报告不输出 URL、凭据或 IP。','','| 内置源 | ac=list 状态/耗时/条数 | ac=detail 状态/耗时/条数 | 缺海报比例 list/detail | 缺播放地址比例 list/detail | 旧域名命中 |','|---|---:|---:|---:|---:|---:|']
for(const row of reports){const fmt=x=>String(x.status??x.error)+' / '+x.ms+'ms / '+x.rows+(x.ms>3000?' ⚠慢':'')+(x.error==='timeout'?' ⏱超时':'');md.push('| '+row.source+' | '+fmt(row.list)+' | '+fmt(row.detail)+' | '+pct(row.list.missingPoster)+' / '+pct(row.detail.missingPoster)+' | '+pct(row.list.missingPlayUrl)+' / '+pct(row.detail.missingPlayUrl)+' | '+Object.entries(row.staleDomainHits).map(([k,v])=>k+': '+v).join('<br>')+' |')}
md.push('','### 去重影片抽样（目标 5 部，实际 '+samples.length+' 部）','','| 影片 | 来源 | 能拉 m3u8 清单 | 能出海报 | 起播前置：首段可读 |','|---|---|---:|---:|---:|')
for(const x of samples)md.push('| '+x.title.replace(/[|\r\n]/g,' ')+' | '+x.source+' | '+(x.playlistReadable?'是':'否')+' | '+(x.posterReadable?'是':'否')+' | '+(x.startPreflightReadable?'是':'否')+' |')
md.push('','- 清单可达率：'+pct(rate('playlistReadable'))+'（'+samples.filter(x=>x.playlistReadable).length+'/'+samples.length+'）','- 海报可达率：'+pct(rate('posterReadable'))+'（'+samples.filter(x=>x.posterReadable).length+'/'+samples.length+'）','- 起播前置探活率：'+pct(rate('startPreflightReadable'))+'（'+samples.filter(x=>x.startPreflightReadable).length+'/'+samples.length+'；要求清单与首个分片均可读，不等同播放器真实解码首帧）','','## 直播 M3U 丢弃分桶（仓库内置回退列表静态核对）','','| 更新时间伪条目 | mac=/VIP 私有路径 | 高风险动态跳转 | 空 URL |','|---:|---:|---:|---:|','| '+live.updated_group+' | '+live.private_path+' | '+live.high_risk_dynamic_redirect+' | '+live.empty_url+' |','','> 运行时默认/自定义 M3U 合并计数与断流顺延事件由 Windows Electron 诊断补充。')
const report={generatedAt:new Date().toISOString(),sourceCount:sources.length,sources:reports,sampleCount:samples.length,samples,liveFallbackBuckets:live,successRates:{playlist:rate('playlistReadable'),poster:rate('posterReadable'),startPreflight:rate('startPreflightReadable')}}
await fs.mkdir('release/windows-runtime-diagnostics',{recursive:true})
await fs.writeFile('release/windows-runtime-diagnostics/05-vod-source-runtime-audit.json',JSON.stringify(report,null,2)+'\n','utf8')
if(process.env.GITHUB_STEP_SUMMARY)await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,md.join('\n')+'\n','utf8')
console.log('VOD_SOURCE_RUNTIME_AUDIT',JSON.stringify({sourceCount:sources.length,sampleCount:samples.length,successRates:report.successRates,slowSources:reports.filter(x=>x.list.ms>3000||x.detail.ms>3000).map(x=>x.source),timeouts:reports.filter(x=>x.list.error==='timeout'||x.detail.error==='timeout').map(x=>x.source)}))
