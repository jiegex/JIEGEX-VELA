import fs from 'node:fs/promises'

const identity={
  commitSha:process.env.VELA_DIAGNOSTIC_COMMIT_SHA||process.env.GITHUB_SHA||'',
  run_id:Number(process.env.VELA_DIAGNOSTIC_RUN_ID||process.env.GITHUB_RUN_ID||0),
  run_attempt:Number(process.env.VELA_DIAGNOSTIC_RUN_ATTEMPT||process.env.GITHUB_RUN_ATTEMPT||1)
}
const diagnosticErrors=[]
const devtoolsTargets=await fetch('http://127.0.0.1:9229/json').then(response=>response.json())
const page=devtoolsTargets.find(target=>target.type==='page'&&target.title==='VELA')
if(!page?.webSocketDebuggerUrl)throw new Error('VELA DevTools page missing')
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
  if(message.method==='Runtime.exceptionThrown'&&diagnosticErrors.length<40){
    const details=message.params?.exceptionDetails
    diagnosticErrors.push({step:'renderer exception',error:safeErrorText(details?.exception?.description||details?.text||'Runtime exception')})
  }
  if(message.method==='Runtime.consoleAPICalled'&&message.params?.type==='error'&&diagnosticErrors.length<40){
    const args=(message.params.args||[]).map(item=>item.value||item.description||'').filter(Boolean).join(' ')
    diagnosticErrors.push({step:'renderer console.error',error:safeErrorText(args||'Console error')})
  }
  if(!message.id||!pending.has(message.id))return
  const entry=pending.get(message.id)
  pending.delete(message.id)
  clearTimeout(entry.timer)
  if(message.error)entry.reject(new Error(JSON.stringify(message.error)))
  else if(message.result?.exceptionDetails){
    const details=message.result.exceptionDetails
    const description=details.exception?.description||details.text||'Runtime evaluation failed'
    entry.reject(new Error(entry.label+': '+description))
  }else entry.resolve(message.result?.result?.value)
})
ws.send(JSON.stringify({id:++nextId,method:'Runtime.enable',params:{}}))
function evaluate(expression,label,timeoutMs=8000){
  const id=++nextId
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{if(pending.has(id)){pending.delete(id);reject(new Error(label+': Runtime evaluation timeout'))}},timeoutMs)
    pending.set(id,{resolve,reject,label,timer})
    ws.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}))
  })
}
function safeErrorText(error){
  return String(error?.message||error||'runtime error').replace(/https?:\/\/[^\s"'<>]+/g,'[url-redacted]').replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g,'[ip-redacted]').replace(/\b(?:[0-9a-f]{1,4}:){2,}[0-9a-f:]+\b/gi,'[ip-redacted]').replace(/\b(token|api[_-]?key|password|passwd|authorization|cookie)\s*[:=]\s*[^\s,;]+/gi,'$1=[redacted]').slice(0,240)
}
async function safeEvaluate(expression,label,fallback,timeoutMs=8000){
  try{return await evaluate(expression,label,timeoutMs)}
  catch(error){const message=safeErrorText(error);diagnosticErrors.push({step:label,error:message});console.warn('[VELA DIAGNOSTICS] '+label+' failed: '+message);return fallback}
}
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function snapshot(selector,label){
  const expression="(()=>{const imgs=[...document.querySelectorAll("+JSON.stringify(selector)+")];return {total:imgs.length,naturalWidthSuccess:imgs.filter(image=>image.naturalWidth>0).length,originalErrorCount:imgs.filter(image=>image.dataset.velaOriginalError).length,errors:imgs.filter(image=>image.dataset.velaOriginalError).map(image=>({status:Number(image.dataset.velaOriginalErrorCode||0),reason:image.dataset.velaOriginalError}))}})()"
  return safeEvaluate(expression,label,{total:null,naturalWidthSuccess:null,originalErrorCount:null,errors:[]})
}
const initial=await safeEvaluate("({title:document.title,proxyOrigin:window.__velaExternalProxyOrigin||'',page:document.querySelector('.nav-item.active')?.dataset.page||'首页'})",'initial renderer snapshot',{title:'',proxyOrigin:'',page:'unknown'})
await wait(10000)
const homeLoadTriggered=await safeEvaluate("(()=>{const imgs=[...document.querySelectorAll('#home-view img, #quick-view img')];imgs.forEach(image=>image.loading='eager');return imgs.length})()",'trigger Home image loading',null)
await wait(2500)
const home=await snapshot('#home-view img, #quick-view img','home image snapshot')
const liveClicked=await safeEvaluate("(()=>{const button=document.querySelector('#floating-dock button[data-home-page=\\\"电视直播\\\"]');if(!button)return false;button.click();return true})()",'navigate to live for M3U diagnostics',false)
if(liveClicked){for(let attempt=0;attempt<30;attempt++){await wait(500);const ready=await safeEvaluate('!!window.__velaLiveM3UDroppedBySource','wait for live M3U parsing',false,2000);if(ready)break}}
const clicked=await safeEvaluate("(()=>{const button=document.querySelector('#floating-dock button[data-home-page=\"影视点播\"]');if(!button)return false;button.click();return true})()",'navigate to VOD',false)
if(!clicked)diagnosticErrors.push({step:'navigate to VOD',error:'The VOD Dock button was not found'})
await wait(1500)
let groupCount=0
for(let attempt=0;attempt<12;attempt++){
  const errorsBefore=diagnosticErrors.length
  groupCount=Number(await safeEvaluate("document.querySelectorAll('#catalog-content .vod-category-menu [data-vod-group]').length",'read VOD category count',0,3000)||0)
  if(groupCount>0||diagnosticErrors.length>errorsBefore)break
  await wait(500)
}
const readinessExpression="(()=>{const buttons=[...document.querySelectorAll('#catalog-content .vod-category-menu [data-vod-group]')];const statusNode=document.querySelector('.vod-status');const status=statusNode?.textContent?.trim()||'';return {count:buttons.length,enabledCount:buttons.filter(button=>!button.disabled).length,loading:statusNode?/正在(?:读取|加载)/.test(status):true,status}})()"
let categoryReadiness=await safeEvaluate(readinessExpression,'read initial VOD category readiness',{count:0,enabledCount:0,loading:true,status:''},3000)
for(let attempt=0;attempt<20&&(!categoryReadiness.count||!categoryReadiness.enabledCount||categoryReadiness.loading);attempt++){
 await wait(500)
 categoryReadiness=await safeEvaluate(readinessExpression,'wait for initial VOD category load',{count:0,enabledCount:0,loading:true,status:''},3000)
}
const categoryNames=await safeEvaluate("([...document.querySelectorAll('#catalog-content .vod-category-menu [data-vod-group]')]).map((button,index)=>({index,name:button.textContent.trim(),disabled:button.disabled}))",'read VOD category names',[])
groupCount=categoryNames.length
const categoryAttempts=[]
let selectedCategory=''
if(groupCount>0&&categoryReadiness.enabledCount>0&&!categoryReadiness.loading){
 for(const category of categoryNames.slice(0,6)){
  let clickedCategory={clicked:false,disabled:true}
  for(let waitAttempt=0;waitAttempt<10;waitAttempt++){
   clickedCategory=await safeEvaluate("(()=>{const button=document.querySelectorAll('#catalog-content .vod-category-menu [data-vod-group]')["+category.index+"];if(!button||button.disabled)return {clicked:false,disabled:!!button?.disabled};window.__velaVodRenderDiagnostics=null;button.click();return {clicked:true,disabled:false}})()",'select VOD category '+category.name,{clicked:false,disabled:true},3000)
   if(clickedCategory.clicked)break
   await wait(500)
  }
  if(!clickedCategory.clicked){categoryAttempts.push({name:category.name,clicked:false,disabled:clickedCategory.disabled});continue}
  let renderState=null
  for(let attempt=0;attempt<30;attempt++){
   const errorsBefore=diagnosticErrors.length
   renderState=await safeEvaluate("(()=>{const statusNode=document.querySelector('.vod-status');const status=statusNode?.textContent?.trim()||'';return {diagnostics:window.__velaVodRenderDiagnostics||null,cardCount:document.querySelectorAll('#catalog-content .vod-card').length,status,statusFound:!!statusNode,loading:statusNode?/正在(?:读取|加载)/.test(status):true,emptyText:[...document.querySelectorAll('#catalog-content .vod-empty-inline')].map(node=>node.textContent.trim()).filter(Boolean).join(' | ')}})()",'read render result for '+category.name,{diagnostics:null,cardCount:0,status:'',statusFound:false,loading:true,emptyText:''},3000)
   if(renderState?.diagnostics||renderState?.statusFound&&!renderState?.loading||diagnosticErrors.length>errorsBefore)break
   await wait(500)
  }
  const metrics=renderState?.diagnostics||{}
  categoryAttempts.push({name:category.name,clicked:true,diagnosticsAvailable:!!renderState?.diagnostics,inputCount:Number(metrics.inputCount||0),nonEmptyPosterCount:Number(metrics.nonEmptyPosterCount||0),renderedCount:Number(metrics.renderedCount||0),filteredCount:Number(metrics.filteredCount||0),cardCount:Number(renderState?.cardCount||0),status:safeErrorText(renderState?.status||''),emptyText:safeErrorText(renderState?.emptyText||''),posterFields:metrics.rawPosterFields||[]})
  if(Number(metrics.renderedCount||0)>0||Number(renderState?.cardCount||0)>0){selectedCategory=category.name;break}
 }
}else diagnosticErrors.push({step:'VOD category discovery',error:groupCount===0?'No VOD category tabs appeared within 20 seconds':'VOD category controls never became enabled'})
await wait(2500)
const vodLoadTriggered=await safeEvaluate("(()=>{const imgs=[...document.querySelectorAll('#catalog-content img')];imgs.slice(0,24).forEach(image=>image.loading='eager');return {total:imgs.length,eagerSample:Math.min(24,imgs.length)}})()",'trigger VOD poster loading',null)
await wait(5000)
const cacheExpression=[
"(async()=>{",
" const db=await new Promise((resolve,reject)=>{",
"  const request=indexedDB.open('vela-source-cache',1)",
"  request.onsuccess=()=>resolve(request.result)",
"  request.onerror=()=>reject(request.error)",
" })",
" if(!db.objectStoreNames.contains('responses')){db.close();return {sourceReadPaths:[],cacheStoreAvailable:false,cacheRecordCount:null,movieTotal:null,uniqueMovieTotal:null,rawMovieCount:null,nonEmptyPosterCount:null,rawPosterRecordCount:null,rawPosterUrlRecordCount:null,uniquePosterUrlCount:null,mountedPosterCount:document.querySelectorAll('#catalog-content img').length,matchedPosterCount:null,filteredCount:null,filteredOutCount:null,pageInputCount:null,pageNonEmptyPosterCount:null,pageRenderedCount:null,pagePosterFields:[],pagePosterField:null,unmatchedPosterUrlCount:null,matchRate:null}}",
" const records=await new Promise((resolve,reject)=>{",
"  const request=db.transaction('responses','readonly').objectStore('responses').getAll()",
"  request.onsuccess=()=>resolve(request.result||[])",
"  request.onerror=()=>reject(request.error)",
" })",
" db.close()",
" const sourceReadPaths=new Set(),ids=new Set(),posterUrls=new Set()",
" let rawMovieCount=0,rawPosterRecordCount=0,rawPosterUrlRecordCount=0",
" const posterFields=['vod_pic','vod_pic_slide','pic','poster']",
" for(const entry of records){",
"  let host='local-or-opaque-cache-key'",
"  try{",
"   const url=new URL(String(entry.key||''))",
"   host=/^(?:\\d{1,3}\\.){3}\\d{1,3}$/.test(url.hostname)||url.hostname.includes(':')?'[ip-redacted]':url.hostname",
"   sourceReadPaths.add(url.protocol+'//'+host+(url.pathname==='/'?'/':'/[path-redacted]'))",
"  }catch{sourceReadPaths.add(host)}",
"  try{",
"   const payload=JSON.parse(entry.text)",
"   const arrays=[payload?.list,payload?.data?.list,payload?.data,payload?.vod,payload?.items,Array.isArray(payload)?payload:null].filter(Array.isArray)",
"   for(const rows of arrays)for(const row of rows){",
"    if(!row||typeof row!=='object'||!(row.vod_name||row.title))continue",
"    rawMovieCount++",
"    ids.add(host+'|'+String(row.vod_id??row.id??row.title))",
"    let hasPoster=false,hasPosterUrl=false",
"    for(const key of posterFields){",
"     const value=String(row[key]||'').trim()",
"     if(value)hasPoster=true",
"     if(/^https?:\\/\\//i.test(value)){hasPosterUrl=true;posterUrls.add(value)}",
"    }",
"    if(hasPoster)rawPosterRecordCount++",
"    if(hasPosterUrl)rawPosterUrlRecordCount++",
"   }",
"  }catch{}",
" }",
" const mapped=[...document.querySelectorAll('#catalog-content img')].map(image=>image.dataset.velaOriginalSrc||image.getAttribute('src')||'').filter(value=>/^https?:\\/\\//i.test(value))",
" const matchedPosterImages=mapped.filter(url=>posterUrls.has(url))",
" const matchedPosterCount=matchedPosterImages.length",
" const matchedUniquePosterUrlCount=new Set(matchedPosterImages).size",
" const renderDiagnostics=window.__velaVodRenderDiagnostics||{}",
" const listNode=document.querySelector('#catalog-content .vod-content-list')",
" const cardCount=document.querySelectorAll('#catalog-content .vod-card').length",
" const filteredCount=Number.isFinite(Number(renderDiagnostics.renderedCount))?Number(renderDiagnostics.renderedCount):(listNode?.dataset.filteredCount!==undefined?Number(listNode.dataset.filteredCount):cardCount)",
" return {sourceReadPaths:[...sourceReadPaths],cacheStoreAvailable:true,cacheRecordCount:records.length,movieTotal:rawMovieCount,uniqueMovieTotal:ids.size,rawMovieCount,nonEmptyPosterCount:rawPosterRecordCount,rawPosterRecordCount,rawPosterUrlRecordCount,uniquePosterUrlCount:posterUrls.size,mountedPosterCount:mapped.length,matchedPosterCount,filteredCount,filteredOutCount:Number.isFinite(Number(renderDiagnostics.filteredCount))?Number(renderDiagnostics.filteredCount):null,pageInputCount:Number.isFinite(Number(renderDiagnostics.inputCount))?Number(renderDiagnostics.inputCount):null,pageNonEmptyPosterCount:Number.isFinite(Number(renderDiagnostics.nonEmptyPosterCount))?Number(renderDiagnostics.nonEmptyPosterCount):null,pageRenderedCount:Number.isFinite(Number(renderDiagnostics.renderedCount))?Number(renderDiagnostics.renderedCount):null,pagePosterFields:Array.isArray(renderDiagnostics.rawPosterFields)?renderDiagnostics.rawPosterFields:[],pagePosterField:renderDiagnostics.pagePosterField||'item.poster',unmatchedPosterUrlCount:Math.max(0,posterUrls.size-matchedUniquePosterUrlCount),matchRate:mapped.length?matchedPosterCount/mapped.length:0}",
"})()"
].join('\n')
const cacheSummary=await safeEvaluate(cacheExpression,'read source cache and match posters',{sourceReadPaths:[],cacheStoreAvailable:null,cacheRecordCount:null,movieTotal:null,uniqueMovieTotal:null,rawMovieCount:null,nonEmptyPosterCount:null,rawPosterRecordCount:null,rawPosterUrlRecordCount:null,uniquePosterUrlCount:null,mountedPosterCount:null,matchedPosterCount:null,filteredCount:null,filteredOutCount:null,pageInputCount:null,pageNonEmptyPosterCount:null,pageRenderedCount:null,pagePosterFields:[],pagePosterField:null,unmatchedPosterUrlCount:null,matchRate:null})
const sourceRead={...identity,generatedAt:new Date().toISOString(),cacheReadAvailable:cacheSummary.cacheStoreAvailable===true,sourceReadPaths:cacheSummary.sourceReadPaths,cacheRecordCount:cacheSummary.cacheRecordCount,movieTotal:cacheSummary.movieTotal,uniqueMovieTotal:cacheSummary.uniqueMovieTotal,rawMovieCount:cacheSummary.rawMovieCount,nonEmptyPosterCount:cacheSummary.nonEmptyPosterCount,rawPosterUrlRecordCount:cacheSummary.rawPosterUrlRecordCount,uniquePosterUrlCount:cacheSummary.uniquePosterUrlCount}
const fieldMatch={...identity,generatedAt:new Date().toISOString(),categoryCount:categoryNames.length,categoryNames:categoryNames.map(item=>item.name),categoryReadiness,categoryAttempts,selectedCategory,cacheReadAvailable:Number.isFinite(cacheSummary.cacheRecordCount),rawFields:['vod_pic','vod_pic_slide','pic','poster'],pagePosterFields:cacheSummary.pagePosterFields,pagePosterField:cacheSummary.pagePosterField||'item.poster -> img.src (proxied; original in data-vela-original-src)',pageInputCount:cacheSummary.pageInputCount,pageNonEmptyPosterCount:cacheSummary.pageNonEmptyPosterCount,pageRenderedCount:cacheSummary.pageRenderedCount,filteredOutCount:cacheSummary.filteredOutCount,rawMovieCount:cacheSummary.rawMovieCount,nonEmptyPosterCount:cacheSummary.nonEmptyPosterCount,rawPosterRecordCount:cacheSummary.rawPosterRecordCount,rawPosterUrlRecordCount:cacheSummary.rawPosterUrlRecordCount,rawPosterUrlCount:cacheSummary.uniquePosterUrlCount,mountedPosterCount:cacheSummary.mountedPosterCount,matchedPosterCount:cacheSummary.matchedPosterCount,filteredCount:cacheSummary.filteredCount,unmatchedPosterUrlCount:cacheSummary.unmatchedPosterUrlCount,matchRate:cacheSummary.matchRate}
const vod=await snapshot('#catalog-content img','VOD image snapshot')
const proxy=initial.proxyOrigin?await fetch(initial.proxyOrigin+'/diagnostics').then(response=>response.json()).catch(error=>({error:safeErrorText(error)})):{error:'proxy unavailable'}
const liveM3UDropped=await safeEvaluate('window.__velaLiveM3UDroppedTotals||window.__velaLiveM3UDropped||{}','read live M3U discard counters',{})
const liveM3UDroppedBySource=await safeEvaluate('window.__velaLiveM3UDroppedBySource||{default:{},custom:{}}','read default and custom M3U discard counters',{default:{},custom:{}})
const perf=await safeEvaluate("performance.getEntriesByType('resource').filter(entry=>entry.name.includes('/proxy?')).map(entry=>{const url=new URL(entry.name);return {kind:url.searchParams.get('kind')||'unknown',duration:Math.round(entry.duration),responseStatus:entry.responseStatus||0}})",'read local proxy resource statuses',[])
const liveRetryCount=await safeEvaluate('Number(window.__velaRouteRetryCount||0)','read live route retry count',null)
const liveFailoverDiagnostics=await safeEvaluate('Array.isArray(window.__velaLiveFailoverDiagnostics)?window.__velaLiveFailoverDiagnostics:[]','read live sequential failover events',[])
const liveFailover10054=liveFailoverDiagnostics.filter(item=>String(item.reasonCode)==='-10054')
const proxyJson={...identity,generatedAt:new Date().toISOString(),proxyAvailable:!!initial.proxyOrigin,proxy,localProxyResourceStatuses:perf,liveM3UDropped,liveM3UDroppedBySource,liveRetryCount,liveFailoverDiagnostics,liveFailover10054,diagnosticErrors}
const domJson={...identity,generatedAt:new Date().toISOString(),homeLoadTriggered,liveClicked,vodLoadTriggered,home,vod,categoryCount:categoryNames.length,categoryNames:categoryNames.map(item=>item.name),categoryReadiness,categoryAttempts,selectedCategory,diagnosticErrors}
await fs.mkdir('release/windows-runtime-diagnostics',{recursive:true})
for(const [name,data] of [['01-source-read.json',sourceRead],['02-poster-field-match.json',fieldMatch],['03-proxy-http.json',proxyJson],['04-dom-images.json',domJson]])await fs.writeFile('release/windows-runtime-diagnostics/'+name,JSON.stringify(data,null,2)+'\n','utf8')
console.log('WINDOWS_RUNTIME_DIAGNOSTICS',JSON.stringify({identity,sourceRead,fieldMatch,proxy:proxyJson,dom:domJson}))
if(process.env.GITHUB_STEP_SUMMARY){const b=liveM3UDroppedBySource||{default:{},custom:{}};const row=x=>'| '+(x.updated_group||0)+' | '+(x.private_path||0)+' | '+((x.dynamic_php||0)+(x.dynamic_redirect||0))+' | '+(x.empty_url||0)+' |';const rows=['## 直播运行时丢弃分桶与线路故障顺延','','| M3U 类型 | 更新时间伪条目 | mac=/VIP 私有路径 | PHP/动态跳转 | 空 URL |','|---|---:|---:|---:|---:|','| 默认源 | '+(b.default.updated_group||0)+' | '+(b.default.private_path||0)+' | '+((b.default.dynamic_php||0)+(b.default.dynamic_redirect||0))+' | '+(b.default.empty_url||0)+' |','| 自定义源 | '+(b.custom.updated_group||0)+' | '+(b.custom.private_path||0)+' | '+((b.custom.dynamic_php||0)+(b.custom.dynamic_redirect||0))+' | '+(b.custom.empty_url||0)+' |','','- 合计：'+(liveM3UDropped.updated_group||0)+' 更新时间伪条目 / '+(liveM3UDropped.private_path||0)+' 私有路径 / '+((liveM3UDropped.dynamic_php||0)+(liveM3UDropped.dynamic_redirect||0))+' 动态跳转 / '+(liveM3UDropped.empty_url||0)+' 空 URL。','','- 运行时顺延事件：'+liveFailoverDiagnostics.length+' 次；其中错误码 -10054：'+liveFailover10054.length+' 次。','- 每次事件仅记录失败线路序号、下一候选序号与 retryCount，不输出线路 URL。'].concat(liveFailover10054.length?[]:['- 本次自动化运行未观察到真实 -10054 断连；顺延算法由单元测试覆盖，不将未发生的断连写成实测通过。'],['']);await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,rows.join(String.fromCharCode(10)),'utf8')}
ws.close()
