import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import net from 'node:net'

const identity={
  commitSha:process.env.VELA_DIAGNOSTIC_COMMIT_SHA||process.env.GITHUB_SHA||'',
  run_id:Number(process.env.VELA_DIAGNOSTIC_RUN_ID||process.env.GITHUB_RUN_ID||0),
  run_attempt:Number(process.env.VELA_DIAGNOSTIC_RUN_ATTEMPT||process.env.GITHUB_RUN_ATTEMPT||1)
}
const targets=await fetch('http://127.0.0.1:9222/json').catch(()=>null)
const devtoolsTargets=targets?await targets.json():await fetch('http://127.0.0.1:9229/json').then(r=>r.json())
const page=devtoolsTargets.find(x=>x.type==='page'&&x.title==='VELA')
assert.ok(page?.webSocketDebuggerUrl,'VELA DevTools page missing')
const ws=new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('DevTools socket timeout')),5000)
  ws.addEventListener('open',()=>{clearTimeout(timer);resolve()},{once:true})
  ws.addEventListener('error',error=>{clearTimeout(timer);reject(error)},{once:true})
})
let nextId=0
const pending=new Map()
ws.addEventListener('message',event=>{
  const message=JSON.parse(event.data)
  if(!message.id||!pending.has(message.id))return
  const entry=pending.get(message.id)
  pending.delete(message.id)
  if(message.error)entry.reject(new Error(JSON.stringify(message.error)))
  else if(message.result?.exceptionDetails)entry.reject(new Error(message.result.exceptionDetails.text||'Runtime evaluation failed'))
  else entry.resolve(message.result?.result?.value)
})
function evaluate(expression){
  const id=++nextId
  return new Promise((resolve,reject)=>{
    pending.set(id,{resolve,reject})
    ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}))
    setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(new Error('Runtime evaluation timeout'))}},25000)
  })
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function snapshot(selector){
  const expression="(()=>{const imgs=[...document.querySelectorAll("+JSON.stringify(selector)+")];return {total:imgs.length,naturalWidthSuccess:imgs.filter(x=>x.naturalWidth>0).length,originalErrorCount:imgs.filter(x=>x.dataset.velaOriginalError).length,errors:imgs.filter(x=>x.dataset.velaOriginalError).map(x=>({status:Number(x.dataset.velaOriginalErrorCode||0),reason:x.dataset.velaOriginalError}))}})()"
  return evaluate(expression)
}
const initial=await evaluate("({title:document.title,proxyOrigin:window.__velaExternalProxyOrigin||'',page:document.querySelector('.nav-item.active')?.dataset.page||'首页'})")
assert.equal(initial.title,'VELA','Unexpected renderer page title')
await wait(10000)
const home=await snapshot('#home-view img, #quick-view img')
const clicked=await evaluate("(()=>{const button=document.querySelector('#floating-dock button[data-home-page=\"影视点播\"]');if(!button)return false;button.click();return true})()")
assert.equal(clicked,true,'Could not enter VOD from the actual floating Dock selector')
await wait(1500)
let groupCount=0
for(let attempt=0;attempt<40;attempt++){
  groupCount=Number(await evaluate("document.querySelectorAll('#catalog-content .vod-category-menu [data-vod-group]').length")||0)
  if(groupCount>0)break
  await wait(500)
}
if(groupCount>0)await evaluate("document.querySelector('#catalog-content .vod-category-menu [data-vod-group]')?.click()")
await wait(12000)
const cache=await evaluate("(async()=>{const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('vela-source-cache',1);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});if(!db.objectStoreNames.contains('responses'))return {records:[]};return await new Promise((resolve,reject)=>{const request=db.transaction('responses','readonly').objectStore('responses').getAll();request.onsuccess=()=>resolve({records:request.result||[]});request.onerror=()=>reject(request.error)})})()")
const records=cache?.records||[]
const rawRows=[]
for(const entry of records){
  try{
    const payload=JSON.parse(entry.text)
    const arrays=[payload?.list,payload?.data?.list,payload?.data,payload?.vod,payload?.items,Array.isArray(payload)?payload:null].filter(Array.isArray)
    for(const rows of arrays)for(const row of rows)if(row&&typeof row==='object'&&(row.vod_name||row.title))rawRows.push(row)
  }catch{}
}
const ids=new Set(rawRows.map(row=>String(row.vod_id??row.id??row.title)))
const posterFields=['vod_pic','vod_pic_slide','pic','poster']
const rawPosterRows=rawRows.filter(row=>posterFields.some(key=>/^https?:\/\//i.test(String(row[key]||'').trim())))
const rawPosterUrls=[...new Set(rawRows.flatMap(row=>posterFields.map(key=>String(row[key]||'').trim()).filter(value=>/^https?:\/\//i.test(value))))]
const sourceReadPaths=[...new Set(records.map(entry=>{
  try{
    const url=new URL(String(entry.key||''))
    const host=net.isIP(url.hostname)?'[ip-redacted]':url.hostname
    const safePath=url.pathname.replace(/\/[^/]{24,}/g,'/[path-segment-redacted]')
    return url.protocol+'//'+host+safePath
  }catch{return 'local-or-opaque-cache-key'}
}))]
const sourceRead={...identity,generatedAt:new Date().toISOString(),sourceReadPaths,cacheRecordCount:records.length,movieTotal:ids.size,nonEmptyPosterCount:rawPosterRows.length,uniquePosterUrlCount:rawPosterUrls.length}
const mapped=await evaluate("[...document.querySelectorAll('#catalog-content img')].map(image=>image.dataset.velaOriginalSrc||image.getAttribute('src')||'').filter(value=>/^https?:\/\//i.test(value))")
const matched=mapped.filter(url=>rawPosterUrls.includes(url)).length
const pageCounts=await evaluate("(()=>({filteredCount:Number(document.querySelector('#catalog-content .vod-content-list')?.dataset.filteredCount||0),cardCount:document.querySelectorAll('#catalog-content .vod-card').length}))()")
const fieldMatch={...identity,generatedAt:new Date().toISOString(),rawFields:posterFields,rawMovieCount:rawRows.length,rawPosterRecordCount:rawPosterRows.length,rawPosterUrlCount:rawPosterUrls.length,pagePosterField:'item.poster -> img.src (proxied; original in data-vela-original-src)',mountedPosterCount:mapped.length,matchedPosterCount:matched,filteredCount:pageCounts.filteredCount||pageCounts.cardCount,filteredPosterCount:Math.max(0,rawPosterRows.length-matched),matchRate:mapped.length?matched/mapped.length:0}
const vod=await snapshot('#catalog-content img')
const proxy=initial.proxyOrigin?await fetch(initial.proxyOrigin+'/diagnostics').then(response=>response.json()).catch(error=>({error:String(error)})):{error:'proxy unavailable'}
const liveM3UDropped=await evaluate('window.__velaLiveM3UDroppedTotals||window.__velaLiveM3UDropped||{}')
const perf=await evaluate("performance.getEntriesByType('resource').filter(entry=>entry.name.includes('/proxy?')).map(entry=>{const url=new URL(entry.name);return {kind:url.searchParams.get('kind')||'unknown',duration:Math.round(entry.duration),responseStatus:entry.responseStatus||0}})")
const proxyJson={...identity,generatedAt:new Date().toISOString(),proxyAvailable:!!initial.proxyOrigin,proxy,localProxyResourceStatuses:perf,liveM3UDropped}
const domJson={...identity,generatedAt:new Date().toISOString(),home,vod}
await fs.mkdir('release/windows-runtime-diagnostics',{recursive:true})
for(const [name,data] of [['01-source-read.json',sourceRead],['02-poster-field-match.json',fieldMatch],['03-proxy-http.json',proxyJson],['04-dom-images.json',domJson]])await fs.writeFile('release/windows-runtime-diagnostics/'+name,JSON.stringify(data,null,2)+'\n','utf8')
console.log('WINDOWS_RUNTIME_DIAGNOSTICS',JSON.stringify({identity,sourceRead,fieldMatch,proxy:proxyJson,dom:domJson}))
ws.close()
