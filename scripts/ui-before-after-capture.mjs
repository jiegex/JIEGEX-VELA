import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir, writeFile } from 'node:fs/promises'

const baselineUrl=process.env.VELA_BASELINE_URL||'https://vela.jiegex.workers.dev'
const candidateUrl='http://127.0.0.1:4174'
const output='artifacts/ui-comparison'
await mkdir(output,{recursive:true})
const server=spawn('npx',['vite','preview','--host','127.0.0.1','--port','4174','--strictPort'],{stdio:'inherit',shell:process.platform==='win32'})
let ready=false
for(let i=0;i<45;i++){try{const r=await fetch(candidateUrl);if(r.ok){ready=true;break}}catch{}await delay(1000)}
if(!ready){server.kill();throw new Error('Candidate preview server did not become ready')}
const browser=await chromium.launch({headless:true})
const viewports=[{name:'1920x1080',width:1920,height:1080},{name:'1280x720',width:1280,height:720},{name:'1440x900',width:1440,height:900},{name:'390x844',width:390,height:844}]
const cmsFixture={class:[{type_id:'1',type_name:'电影'}],list:[{vod_id:'vela-compare-1',vod_name:'VELA 对比验收影片',vod_year:'2026',vod_pic:'https://poster.fixture.test/poster.svg',vod_pic_slide:'https://poster.fixture.test/backdrop.svg',vod_actor_pic:'https://poster.fixture.test/actor.svg',vod_content:'同一份确定性测试简介，用于新旧版本逐页对比。',vod_director:'验收导演',vod_actor:'验收演员',vod_play_url:'第一集$https://media.fixture.test/demo.m3u8'}]}
async function fetchRealM3u(url,label){
 let lastError
 for(let attempt=0;attempt<3;attempt++){
  try{
   const response=await fetch(url,{headers:{'user-agent':'VELA-UI-Comparison-Real-Feed/1.0'},signal:AbortSignal.timeout(20000)})
   if(!response.ok)throw new Error(label+' HTTP '+response.status)
   const body=await response.text()
   if(!body.trimStart().startsWith('#EXTM3U'))throw new Error(label+' did not return M3U')
   return body
  }catch(error){lastError=error;if(attempt<2)await delay(1200)}
 }
 throw lastError||new Error(label+' fetch failed')
}
const [liveFixture,sportsBase]=await Promise.all([
 fetchRealM3u('https://velatv.jiegex.workers.dev/live.m3u','live.m3u'),
 fetchRealM3u('https://velatv.jiegex.workers.dev/sports.m3u','sports.m3u')
])
const liveEntries=liveFixture.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:'))
const sportsEntries=sportsBase.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:'))
if(liveEntries.length<17||!liveEntries.some(line=>/CCTV[-_ ]?17/i.test(line)))throw new Error('Comparison capture requires the full real CCTV-17 live feed')
const realMergedPlaylist=liveFixture.trimEnd()+'\n'+sportsBase.split(/\r?\n/).slice(1).join('\n')+'\n'
const sportsQaRows='\n#EXTINF:-1 group-title="赛事",英超赛事直播\nhttps://media.fixture.test/qa-football.m3u8\n#EXTINF:-1 group-title="体育频道",NBA赛事直播\nhttps://media.fixture.test/qa-basketball.m3u8\n'
const sportsFixture=sportsBase.trimEnd()+sportsQaRows
console.log('REAL_COMPARISON_FEEDS '+JSON.stringify({liveEntries:liveEntries.length,sportsEntries:sportsEntries.length,combinedEntries:realMergedPlaylist.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:')).length}))
const posterSvg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#183247"/><text x="150" y="220" fill="#fff" text-anchor="middle" font-size="22">VELA QA</text></svg>'
const captures=[]
async function capture(side,base,viewport,pageName){
 const page=await browser.newPage({viewport:{width:viewport.width,height:viewport.height},deviceScaleFactor:1})
 const origin=new URL(base).origin
 await page.addInitScript(()=>localStorage.setItem('vela-playback-history',JSON.stringify([{kind:'live',title:'CCTV-1',url:'https://history.fixture.test/live.m3u',updatedAt:Date.now()}])))
 await page.route('https://**/*',route=>{try{if(new URL(route.request().url()).origin===origin)return route.continue()}catch{}return route.abort()})
 await page.route('http://**/*',route=>{try{if(new URL(route.request().url()).origin===origin)return route.continue()}catch{}return route.abort()})
 await page.route('https://media.fixture.test/*.m3u8',route=>route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:'#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:60\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:60.0,\nsegment.ts\n'}))
 await page.route('https://media.fixture.test/*.ts',route=>new Promise(()=>{}))
 await page.route(origin+'/vod-source/360**',route=>{const payload=JSON.parse(JSON.stringify(cmsFixture));payload.list[0].vod_play_url='第一集$https://media.fixture.test/360.m3u8';return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)})})
 await page.route(origin+'/vod-source/quantum**',route=>{const payload=JSON.parse(JSON.stringify(cmsFixture));payload.list[0].vod_play_url='第一集$https://media.fixture.test/quantum.m3u8';return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)})})
 await page.route('https://velatv.jiegex.workers.dev/live.m3u*',route=>route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:realMergedPlaylist}))
 await page.route('https://velatv.jiegex.workers.dev/sports.m3u*',route=>route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:sportsFixture}))
 await page.route('https://poster.fixture.test/**',route=>route.fulfill({status:200,contentType:'image/svg+xml',body:posterSvg}))
 await page.goto(base,{waitUntil:'domcontentloaded'})
 await page.waitForTimeout(500)
 if(pageName==='settings'){
  await page.locator('#home-settings').click()
  await page.locator('#more-view').waitFor({state:'visible',timeout:3000})
  if(side==='after')await page.locator('#lan-live-source-reservation').waitFor({state:'visible',timeout:3000})
 }else if(pageName==='live'){
  await page.locator('.floating-dock [data-home-page="电视直播"]').click()
  await page.locator('#live-guide').waitFor({state:'visible',timeout:7000})
  await page.waitForFunction(()=>{
   const player=document.querySelector('#player-overlay')
   const cards=[...document.querySelectorAll('.channel-card')]
   return (player&&!player.hidden)||cards.some(card=>card.getClientRects().length>0&&getComputedStyle(card).visibility!=='hidden')
  },null,{timeout:10000})
  await page.waitForTimeout(1200)
  if(!(await page.locator('#player-overlay').evaluate(el=>el.hidden))){
   for(let back=0;back<4&&!(await page.locator('#player-overlay').evaluate(el=>el.hidden));back++){
    await page.keyboard.press('Escape')
    await page.waitForTimeout(100)
   }
   await page.locator('#player-overlay').waitFor({state:'hidden',timeout:5000})
  }
  await page.locator('#live-guide').waitFor({state:'visible',timeout:5000})
  if(side==='after')await page.locator('#floating-dock').waitFor({state:'visible',timeout:3000})
  await page.locator('.channel-card').first().waitFor({state:'visible',timeout:7000})
  if(side==='after')await page.waitForFunction(()=>{const names=[...document.querySelectorAll('#channel-grid .channel-card .channel-play b')].map(el=>el.textContent.trim());return names.length>=19&&names.includes('CCTV-1')&&names.includes('CCTV-3')&&names.includes('CCTV-5')&&names.includes('CCTV-5+')&&names.includes('CCTV-17')&&names.filter(name=>/^CCTV-1$/i.test(name)).length===1},null,{timeout:15000})
 }else if(pageName==='sports'){
   await page.locator('.nav-item[data-page="体育赛事"]').evaluate(el=>el.click())
  await page.locator('#live-guide').waitFor({state:'visible',timeout:7000})
  await page.locator('.channel-card').first().waitFor({state:'visible',timeout:7000})
 }else if(['vod','vod-detail','vod-playback','vod-playback-failure'].includes(pageName)){
  await page.locator('.floating-dock [data-home-page="影视点播"]').click()
   if(await page.locator('[data-vod-source-switch]').count()){
    const backupOptionCount=await page.locator('[data-vod-source-switch] option[value="backup"]').count()
    if(backupOptionCount){
     await page.locator('[data-vod-source-switch]').selectOption('backup')
     await page.locator('.vod-category-menu [data-vod-group]').first().waitFor({state:'visible',timeout:7000})
     await page.locator('.vod-category-menu [data-vod-group]').first().click()
    }
   }
   const firstVodCard=page.locator('.vod-card').first()
   const hasVodCard=await firstVodCard.waitFor({state:'visible',timeout:8000}).then(()=>true).catch(()=>false)
   if(!hasVodCard){
    await page.locator('.vod-empty-guide, .vod-empty-state, .daily-catalog-wall').first().waitFor({state:'visible',timeout:3000}).catch(()=>{})
    console.log('VOD_CAPTURE_EMPTY '+JSON.stringify({side,viewport:viewport.name,page:pageName}))
   }
   if(hasVodCard&&['vod-detail','vod-playback','vod-playback-failure'].includes(pageName)){
    await firstVodCard.click()
    await page.locator('.vod-detail-overlay').waitFor({state:'visible',timeout:5000})
   }
   if(hasVodCard&&(pageName==='vod-playback'||pageName==='vod-playback-failure')){
   await page.locator('.vod-detail-play').click()
   await page.locator('#player-overlay').waitFor({state:'visible',timeout:5000})
   if(pageName==='vod-playback-failure'){
    const dispatchError=()=>{const video=document.querySelector('#video');Object.defineProperty(video,'error',{configurable:true,value:{code:2,message:'Network access blocked'}});if(typeof video.onerror==='function')video.onerror()}
    await page.waitForFunction(()=>typeof document.querySelector('#video')?.onerror==='function',null,{timeout:5000})
    await page.evaluate(()=>{window.__velaFirstVideoErrorHandler=document.querySelector('#video').onerror})
    await page.evaluate(dispatchError)
     if(side==='after'){
      const recovery=await page.evaluate(()=>window.__velaRouteFailureDebug)
      if(recovery?.result?.advance===true&&(recovery.currentRoutes?.length||0)>1){
       await page.waitForFunction(()=>window.__velaPlaybackDebug?.url&&window.__velaPlaybackDebug.url!==window.__velaRouteFailureDebug?.failedRoute,null,{timeout:5000})
       await page.waitForFunction(()=>document.querySelector('#video')?.onerror&&document.querySelector('#video').onerror!==window.__velaFirstVideoErrorHandler,null,{timeout:5000})
       await page.evaluate(dispatchError)
       await page.locator('#player-message.is-error').waitFor({state:'visible',timeout:3000})
      }else await page.waitForTimeout(300)
     }else await page.waitForTimeout(250)
   }
  }
 }
 const file=viewport.name+'-'+pageName+'-'+side+'.png'
 await page.screenshot({path:output+'/'+file,fullPage:true})
 const metrics=await page.evaluate(()=>({
  floatingDockVisible:!!document.querySelector('#floating-dock')&&getComputedStyle(document.querySelector('#floating-dock')).visibility==='visible'&&getComputedStyle(document.querySelector('#floating-dock')).display!=='none',
  liveGuideWidth:document.querySelector('#live-guide')?.getBoundingClientRect().width||0,
  liveSidebarWidth:document.querySelector('#live-sidebar')?.getBoundingClientRect().width||0,
  sportsSidebarDisplay:getComputedStyle(document.querySelector('#live-sidebar')||document.body).display,
  sportsCardHeight:document.querySelector('.channel-card')?.getBoundingClientRect().height||0,
  staticPosterWallPresent:!!document.querySelector('.daily-catalog-wall'),vodCardCount:document.querySelectorAll('.vod-card').length,
  playbackMessageVisible:!!document.querySelector('#player-message')&&getComputedStyle(document.querySelector('#player-message')).display!=='none'&&document.querySelector('#player-message').getBoundingClientRect().width>0,
  playbackMessage:document.querySelector('#player-message')?.textContent||'',
  playbackStatus:document.querySelector('#live-playback-dock .live-status')?.textContent||'',
  routeSummary:document.querySelector('#route-summary')?.textContent||'',
  lanLiveSourceSlotVisible:!!document.querySelector('#lan-live-source-reservation')&&getComputedStyle(document.querySelector('#lan-live-source-reservation')).display!=='none',
  lanLiveSourceSlotState:document.querySelector('#lan-live-source-reservation')?.dataset.enabled+' / '+document.querySelector('#lan-live-source-reservation')?.dataset.sourceCount
 }))
 await page.close()
 return {file,metrics}
}
try{
 for(const viewport of viewports){
  for(const pageName of ['home','settings','live','sports','vod','vod-detail','vod-playback','vod-playback-failure']){
   const before=await capture('before',baselineUrl,viewport,pageName)
   const after=await capture('after',candidateUrl,viewport,pageName)
   captures.push({viewport:viewport.name,page:pageName,before,after})
  }
 }
}finally{await browser.close();server.kill()}
const cards=captures.map(item=>'<section><h2>'+item.viewport+' · '+item.page+'</h2><div class="pair"><figure><figcaption>正式站当前版本 · 修改前</figcaption><img src="'+item.before.file+'"></figure><figure><figcaption>PR 候选 · 修改后</figcaption><img src="'+item.after.file+'"></figure></div><pre>'+JSON.stringify({before:item.before.metrics,after:item.after.metrics},null,2)+'</pre></section>').join('')
const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>VELA Version 83 前后逐页对比</title><style>body{margin:0;padding:28px;background:#0b1927;color:#edf4f5;font:14px/1.5 system-ui}h1{font-size:24px}h2{font-size:17px;margin:28px 0 12px}.pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}figure{margin:0;min-width:0}figcaption{padding:8px;color:#e9d4ad}img{display:block;width:100%;height:auto;border:1px solid #476171;border-radius:10px}pre{white-space:pre-wrap;background:#142b3c;padding:12px;border-radius:8px;color:#c8d7dc}@media(max-width:700px){body{padding:12px}.pair{grid-template-columns:1fr}}</style><h1>VELA 正式站与 PR 候选逐页对比</h1><p>同一浏览器、同一视口、同一组固定频道与片单数据；逐页并排截图，附页面几何数据。</p>'+cards+'</html>'
await writeFile(output+'/index.html',html)
console.log('Version 83 before/after comparison captured: '+captures.length+' page pairs')
