import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import net from 'node:net'

const targets=await fetch('http://127.0.0.1:9229/json').then(r=>r.json())
const page=targets.find(x=>x.type==='page'&&x.title==='VELA')
assert.ok(page?.webSocketDebuggerUrl,'VELA DevTools page missing')
const ws=new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});setTimeout(()=>reject(new Error('DevTools socket timeout')),5000)})
let nextId=0
const pending=new Map()
ws.addEventListener('message',event=>{const m=JSON.parse(event.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result?.result?.value)}})
function evaluate(expression){const id=++nextId;return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}));setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(new Error('Runtime evaluation timeout'))}},20000)})}
async function wait(ms){await new Promise(resolve=>setTimeout(resolve,ms))}
async function snapshot(selector){return evaluate(`(()=>{const imgs=[...document.querySelectorAll(${JSON.stringify(selector)})];return {total:imgs.length,loaded:imgs.filter(x=>x.complete&&x.naturalWidth>0).length,failed:imgs.filter(x=>x.dataset.velaOriginalError).map(x=>({status:Number(x.dataset.velaOriginalErrorCode||0),reason:x.dataset.velaOriginalError}))}})()`)}
const initial=await evaluate(`({title:document.title,proxyOrigin:window.__velaExternalProxyOrigin||'',page:document.querySelector('.nav-item.active')?.dataset.page||'首页'})`)
await wait(12000)
const cache=await evaluate(`(async()=>{const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('vela-source-cache');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});if(!db.objectStoreNames.contains('responses'))return {records:[]};return await new Promise((resolve,reject)=>{const r=db.transaction('responses','readonly').objectStore('responses').getAll();r.onsuccess=()=>resolve({records:r.result||[]});r.onerror=()=>reject(r.error)})})()`)
const records=cache?.records||[]
const rawRows=[]
for(const entry of records){try{const payload=JSON.parse(entry.text);const arrays=[payload?.list,payload?.data?.list,payload?.data,payload?.vod,payload?.items,Array.isArray(payload)?payload:null].filter(Array.isArray);for(const rows of arrays)for(const row of rows)if(row&&typeof row==='object'&&(row.vod_name||row.title))rawRows.push(row)}catch{}}
const ids=new Set(rawRows.map(row=>String(row.vod_id??row.id??row.title)))
const posterFields=['vod_pic','vod_pic_slide','pic','poster']
const rawPosterRows=rawRows.filter(row=>posterFields.some(k=>{const value=String(row[k]||'').trim();return value.startsWith('http://')||value.startsWith('https://')}))
const rawPosterUrls=[...new Set(rawRows.flatMap(row=>posterFields.map(k=>String(row[k]||'').trim()).filter(x=>/^https?:\/\//i.test(x))))]
const sourceRead={generatedAt:new Date().toISOString(),sourceReadPaths:[...new Set(records.map(x=>{try{const u=new URL(String(x.key||''));const host=net.isIP(u.hostname)?'[ip-redacted]':u.hostname;return u.protocol+'//'+host+u.pathname.split('/').map(part=>part?'[segment]':'').join('/')}catch{return 'local-or-opaque-cache-key'}}))],cacheRecordCount:records.length,movieTotal:ids.size,nonEmptyPosterCount:rawPosterRows.length,uniquePosterUrlCount:rawPosterUrls.length}
const home=await snapshot('#home-featured img')
await evaluate(`document.querySelector('[data-page="影视点播"]')?.click()`)
await wait(15000)
const vod=await snapshot('.vod-grid img, .vod-card img, #catalog-content img')
const mapped=await evaluate(`[...document.querySelectorAll('.vod-grid img,.vod-card img,#catalog-content img')].map(x=>x.dataset.velaOriginalSrc||x.getAttribute('src')||'').filter(Boolean)`)
const matched=mapped.filter(url=>rawPosterUrls.includes(url)).length
const pageRenderDiagnostics=await evaluate('window.__velaVodRenderDiagnostics||{}')
const proxy=initial.proxyOrigin?await fetch(initial.proxyOrigin+'/diagnostics').then(r=>r.json()).catch(error=>({error:String(error)})):{error:'proxy unavailable'}
const liveM3UDropped=await evaluate('window.__velaLiveM3UDroppedTotals||window.__velaLiveM3UDropped||{}')
const perf=await evaluate(`performance.getEntriesByType('resource').filter(x=>x.name.includes('/proxy?')||x.name.endsWith('/diagnostics')).map(x=>{const u=new URL(x.name);return {path:u.pathname,kind:u.searchParams.get('kind')||'diagnostics',duration:Math.round(x.duration),responseStatus:x.responseStatus||0}})`)
const fieldMatch={generatedAt:new Date().toISOString(),rawFields:posterFields,rawPosterUrlCount:rawPosterUrls.length,pagePosterField:'item.poster -> img.src (proxied; original in data-vela-original-src)',mountedPosterCount:mapped.length,matchedPosterCount:matched,filteredCount:Math.max(0,rawPosterRows.length-mapped.length),matchRate:mapped.length?matched/mapped.length:0}
const proxyJson={generatedAt:new Date().toISOString(),proxyAvailable:!!initial.proxyOrigin,proxy,localProxyResourceStatuses:perf.map(x=>({path:x.name.split('/').pop(),duration:x.duration,responseStatus:x.responseStatus})),liveM3UDropped}
const domJson={generatedAt:new Date().toISOString(),home:{total:home.total,naturalWidthSuccess:home.loaded,originalErrorCount:home.failed.length,errors:home.failed},vod:{total:vod.total,naturalWidthSuccess:vod.loaded,originalErrorCount:vod.failed.length,errors:vod.failed}}
await fs.mkdir('release/windows-runtime-diagnostics',{recursive:true})
for(const [name,data] of [['01-source-read.json',sourceRead],['02-poster-field-match.json',fieldMatch],['03-proxy-http.json',proxyJson],['04-dom-images.json',domJson]])await fs.writeFile('release/windows-runtime-diagnostics/'+name,JSON.stringify(data,null,2)+'\n','utf8')
console.log('WINDOWS_RUNTIME_DIAGNOSTICS',JSON.stringify({sourceRead,fieldMatch,proxy:proxyJson,dom:domJson}))
ws.close()
