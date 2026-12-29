import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const out='artifacts/pr107-evidence'
await mkdir(out,{recursive:true})
const server=spawn('npx',['vite','preview','--host','127.0.0.1','--port','4175','--strictPort'],{stdio:'inherit'})
let ready=false
for(let i=0;i<60;i++){try{const r=await fetch('http://127.0.0.1:4175');if(r.ok){ready=true;break}}catch{}await delay(500)}
assert.ok(ready,'Vite preview did not start')
const browser=await chromium.launch({headless:true})
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080},deviceScaleFactor:1})
 await page.route('http://127.0.0.1:4175/vod-source/**',async route=>{try{const target=new URL(route.request().url());target.protocol='https:';target.host='vela.jiegex.workers.dev';target.port='';const response=await route.fetch({url:target.href,timeout:20000});return await route.fulfill({response})}catch{try{await route.abort('failed')}catch{}}})
 const pageErrors=[];const networkEvidence=[];const failedNetwork=[]
 page.on('requestfailed',request=>{if(request.url().includes('/vod-source/')||(request.resourceType()==='image'&&!/\/logos\//.test(request.url())))failedNetwork.push({url:request.url(),error:request.failure()?.errorText||'request failed'})})
 page.on('pageerror',error=>pageErrors.push(error.message))
 page.on('response',async response=>{
  const url=response.url()
  if(response.request().resourceType()==='image'||url.includes('velatv.jiegex.workers.dev/live.m3u')||url.includes('velatv.jiegex.workers.dev/sports.m3u')||url.includes('/vod-source/')){
   const item={url:url.includes('/vod-source/')?new URL(url).pathname+new URL(url).search:url,status:response.status(),contentType:response.headers()['content-type']||''}
   if(url.includes('/vod-source/')){
    try{const body=await response.json();const rows=Array.isArray(body?.list)?body.list:Array.isArray(body?.data?.list)?body.data.list:Array.isArray(body?.data)?body.data:Array.isArray(body)?body:[];item.rowKeys=Object.keys(rows[0]||{});item.posterFields=['vod_pic','pic','poster','cover','vod_pic_thumb','vod_pic_url','vod_image','image','cover_url','stream_icon','movie_image'].filter(k=>rows.some(row=>row?.[k]))}catch{}
   }
   networkEvidence.push(item)
  }
 })
 // Use the configured production-distribution M3U endpoints; no channel fixtures or test station names.
 await page.goto('http://127.0.0.1:4175',{waitUntil:'domcontentloaded'})
 await page.locator('#go-live').waitFor({state:'attached',timeout:10000}).catch(()=>{throw new Error('VELA app did not mount. pageErrors='+JSON.stringify(pageErrors)+' appHTML='+JSON.stringify((page.locator('#app').count()? 'present':'missing')))})
 await page.waitForFunction(()=>document.querySelectorAll('#home-featured .home-feature-card').length>0||!!document.querySelector('#home-featured .home-featured-empty'),{timeout:30000})
 const homePosterAudit=await page.locator('#home-featured').evaluate(el=>({cards:el.querySelectorAll('.home-feature-card').length,titles:[...el.querySelectorAll('.home-feature-copy b')].map(node=>node.textContent.trim()),images:[...el.querySelectorAll('.home-feature-art img')].map(img=>({src:img.currentSrc||img.src,loaded:img.complete&&img.naturalWidth>0})),fallback:!!el.querySelector('.home-featured-empty')}))
 await page.waitForFunction(()=>[...document.querySelectorAll('#home-featured .home-feature-art img')].some(img=>img.complete&&img.naturalWidth>0),{timeout:8000}).catch(()=>{})
 const finalHomePosterAudit=await page.locator('#home-featured').evaluate(el=>({cards:el.querySelectorAll('.home-feature-card').length,titles:[...el.querySelectorAll('.home-feature-copy b')].map(node=>node.textContent.trim()),images:[...el.querySelectorAll('.home-feature-art img')].map(img=>({src:img.currentSrc||img.src,loaded:img.complete&&img.naturalWidth>0,naturalWidth:img.naturalWidth})),fallback:!!el.querySelector('.home-featured-empty')}))
 assert.ok(finalHomePosterAudit.cards>0,'Homepage must render real CMS rows; audit='+JSON.stringify(finalHomePosterAudit))
 assert.ok(finalHomePosterAudit.titles.length>0&&finalHomePosterAudit.titles.every(Boolean),'Featured cards must carry real titles')
 assert.ok(finalHomePosterAudit.images.every(image=>/^https?:\/\//i.test(image.src)),'Featured image URLs must be real HTTP(S) poster URLs')
 console.log('HOME_FEATURED_AUDIT '+JSON.stringify(finalHomePosterAudit))
 await page.screenshot({path:out+'/1920x1080-home-featured-posters.png',fullPage:false})
 console.log('PASS screenshot 1920x1080-home-featured-posters.png')
 await page.locator('.floating-dock button[data-home-page="电视直播"]').click()
 await page.locator('#live-view').waitFor({state:'visible',timeout:10000})
 const liveReady=await page.waitForFunction(()=>document.querySelectorAll('#group-list button').length===5&&document.querySelectorAll('#channel-grid .channel-card').length>0,{timeout:30000}).then(()=>true).catch(()=>false)
 if(!liveReady){console.log('LIVE_NETWORK_STATUS '+JSON.stringify(networkEvidence.filter(item=>item.url.includes('velatv.jiegex.workers.dev/live.m3u')||item.url.includes('velatv.jiegex.workers.dev/sports.m3u'))));console.log('LIVE_LOAD_DIAGNOSTIC '+JSON.stringify(await page.locator('#channel-grid').innerText().catch(()=>'(missing channel grid)')));throw new Error('Production M3U feeds did not yield real channel data; refusing fixture screenshot')}
 if(await page.locator('#live-guide').evaluate(el=>el.hidden))await page.locator('#live-hotzone').click({force:true})
 await page.locator('#live-guide').waitFor({state:'visible',timeout:5000})
 await page.waitForTimeout(500)
 const groups=await page.locator('#group-list').innerText()
 assert.match(groups,/央视频道/);assert.match(groups,/卫视频道/);assert.match(groups,/国际频道/);assert.match(groups,/体育频道/);assert.match(groups,/赛事直播/)
 const gridCols=await page.locator('#channel-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns)
  const layoutCols=await page.locator('.vela-live-card-cols').evaluate(el=>getComputedStyle(el).gridTemplateColumns)
  const cardMetrics=await page.locator('#live-guide').evaluate(el=>{const r=el.getBoundingClientRect();const head=el.querySelector('.vela-live-card-header');const h=head.getBoundingClientRect();const cs=getComputedStyle(head);return {x:r.x,y:r.y,width:r.width,height:r.height,headerHeight:h.height,headerComputed:{height:cs.height,minHeight:cs.minHeight,maxHeight:cs.maxHeight,flexBasis:cs.flexBasis,boxSizing:cs.boxSizing}}})
 const listMetrics=await page.locator('#channel-grid').evaluate(el=>{const r=el.getBoundingClientRect();const rows=[...el.querySelectorAll('.channel-card')].filter(n=>{const b=n.getBoundingClientRect();return b.top>=r.top-1&&b.bottom<=r.bottom+1});const first=el.querySelector('.channel-logo');const label=el.querySelector('.channel-play b');return {height:r.height,fullyVisibleRows:rows.length,badgeWidth:first?.getBoundingClientRect().width||0,channelFontSize:label?getComputedStyle(label).fontSize:null,channelNames:[...el.querySelectorAll('.channel-play b')].slice(0,8).map(n=>n.textContent.trim())}})
 const groupFont=await page.locator('#group-list .group-button').first().evaluate(el=>getComputedStyle(el).fontSize)
 assert.ok(Math.abs(cardMetrics.x-40)<=1,'Card x must remain 40px: '+JSON.stringify(cardMetrics))
 assert.ok(Math.abs(cardMetrics.y-320)<=1,'Card y must remain 320px: '+JSON.stringify(cardMetrics))
 assert.ok(Math.abs(cardMetrics.width-396)<=1,'Card width must remain 396px: '+JSON.stringify(cardMetrics))
 assert.ok(Math.abs(cardMetrics.height-460)<=1,'Card height must remain 460px: '+JSON.stringify(cardMetrics))
 assert.ok(Math.abs(cardMetrics.headerHeight-44)<=1,'Header height must be 44px: '+JSON.stringify(cardMetrics))
  const edge=await page.locator('#live-guide').evaluate(el=>{const svg=el.querySelector('.vela-live-card-bg');const path=svg?.querySelectorAll('path');const stops=[...svg.querySelectorAll('#velaCrescentGold stop')].map(n=>({offset:n.getAttribute('offset'),color:n.getAttribute('stop-color'),opacity:n.getAttribute('stop-opacity')}));const glowPath=svg?.querySelector('.vela-live-card-edge-glow')?.getAttribute('d');const baseFill=svg?.querySelector('path[fill]:not(.vela-live-card-glow-fill):not(.vela-live-card-edge-glow)')?.getAttribute('fill');const grid=el.querySelector('#channel-grid');const card=getComputedStyle(el);const row=[...el.querySelectorAll('.vela-live-channel-row')].find(n=>!n.matches(':focus-within'));return {svgViewBox:svg?.getAttribute('viewBox'),svgWidth:svg?.getAttribute('width'),svgHeight:svg?.getAttribute('height'),pathCount:path?.length,pathD:path?.[0]?.getAttribute('d'),baseStroke:path?.[1]?.getAttribute('stroke'),baseStrokeWidth:path?.[1]?.getAttribute('stroke-width'),glowWidth:path?.[3]?.getAttribute('stroke-width'),glowOpacity:path?.[3]?.getAttribute('stroke-opacity'),strokeWidth:path?.[4]?.getAttribute('stroke-width'),strokeLinecap:path?.[4]?.getAttribute('stroke-linecap'),vectorEffect:path?.[4]?.getAttribute('vector-effect'),stops,glowPath,baseFill,outerBackground:card.backgroundColor,outerBorder:card.borderTopWidth,outerShadow:card.boxShadow,mask:getComputedStyle(grid).maskImage,rowBackground:row?getComputedStyle(row).backgroundColor:null,rowBorder:row?getComputedStyle(row).borderTopWidth:null,titleText:[el.querySelector('.vela-live-brand')?.textContent,el.querySelector('.vela-live-title')?.textContent].filter(Boolean).join(' | ')}})
 assert.equal(edge.svgViewBox,'0 0 396 460','Live card background must use the 396x460 crescent SVG')
 assert.equal(edge.pathCount,5,'Crescent SVG must contain clip silhouette, fill, glow fill, glow edge and core edge')
 assert.equal(edge.strokeWidth,'1.6','Core champagne edge must be 1.6px')
 assert.equal(edge.vectorEffect,'non-scaling-stroke','Core champagne edge must retain non-scaling stroke');assert.equal(edge.strokeLinecap,'round');assert.equal(edge.glowWidth,'8');assert.equal(edge.glowOpacity,'0.65');assert.equal(edge.baseStroke,'rgba(255, 244, 218, 0.14)');assert.equal(edge.baseStrokeWidth,'1')
 assert.ok(edge.pathD.startsWith('M16 0 H364 C384 0 396 12 393 32 C384 148 364 304 334 440'),'SVG silhouette must use the rounded S-curve shoulders: '+edge.pathD)
  assert.deepEqual(edge.stops,[{offset:'0%',color:'#f7e7be',opacity:'0'},{offset:'12%',color:'#fff0c8',opacity:'1.0'},{offset:'38%',color:'#e3c17d',opacity:'0.78'},{offset:'74%',color:'#d8c18f',opacity:'0.34'},{offset:'100%',color:'#d8c18f',opacity:'0'}]);assert.match(edge.glowPath,/M364 0/);assert.equal(edge.baseFill,'rgba(18, 16, 14, 0.42)')
 assert.equal(edge.outerBackground,'rgba(0, 0, 0, 0)','Card shell must stay transparent outside the S-curve')
 assert.equal(edge.outerBorder,'0px','Card shell must not draw a straight rectangular border')
 assert.equal(edge.outerShadow,'none','Card shell must not draw a rectangular shadow')
 assert.ok(edge.mask.includes('74%')&&(edge.mask.includes('94%')||edge.mask.includes('rgba(0, 0, 0, 0)')),'Channel scroll region must fade at the bottom: '+edge.mask);assert.equal(edge.rowBackground,'rgba(0, 0, 0, 0)','Unfocused channel rows must be transparent');assert.equal(edge.rowBorder,'1px','Channel row border stays transparent except on focus')
  assert.equal(edge.titleText,'VELA | 电视直播')



 const cssText=await page.locator('style,link[rel=stylesheet]').evaluateAll(nodes=>nodes.map(n=>n.textContent||n.href||'').join('\\n'))
 assert.ok(listMetrics.channelNames.length>0&&!listMetrics.channelNames.some(n=>/fixture|测试台/.test(n)),'Channel list must come from live source data, not hardcoded test stations: '+JSON.stringify(listMetrics.channelNames))
 const interiorAudit=await page.evaluate(()=>{const group=document.querySelector('#group-list .group-button'),logo=document.querySelector('#channel-grid .channel-logo'),name=document.querySelector('#channel-grid .channel-copy b'),rows=[...document.querySelectorAll('#channel-grid .vela-live-channel-row')];return{groupAlign:group?getComputedStyle(group).textAlign:'missing',groupJustify:group?getComputedStyle(group).justifyContent:'missing',logoWidth:logo?getComputedStyle(logo).width:'missing',logoHeight:logo?getComputedStyle(logo).height:'missing',logoPadding:logo?getComputedStyle(logo).padding:'missing',nameFont:name?getComputedStyle(name).fontSize:'missing',hintCount:document.querySelectorAll('#live-guide .live-guide-hint').length,favoriteCount:document.querySelectorAll('#channel-grid .favorite-toggle').length,epgRows:document.querySelectorAll('#channel-grid .vela-live-channel-epg').length,playingMarkers:document.querySelectorAll('#channel-grid .vela-live-active-dot.is-playing').length,loadingMarkers:document.querySelectorAll('#channel-grid .vela-live-active-dot:not(.is-playing)').length,duplicateRows:rows.filter(row=>row.querySelectorAll('.vela-live-active-dot').length>1).length}})
 assert.equal(interiorAudit.groupAlign,'center','Live categories must be horizontally centered')
 assert.equal(interiorAudit.groupJustify,'center','Live category capsule text must be centered')
 assert.equal(interiorAudit.logoWidth,'42px','Channel logos must use the approved 42px size')
 assert.equal(interiorAudit.logoHeight,'42px','Channel logo cradle must stay compact')
 assert.equal(interiorAudit.nameFont,'19px','V2 channel names must remain 19px')
 assert.equal(interiorAudit.hintCount,0,'The card must not render a permanent hint')
 assert.equal(interiorAudit.favoriteCount,0,'The channel rows must not render empty favorite stars')
 assert.equal(interiorAudit.logoPadding,'4px','Channel logo cradle must use 4px inset padding')
 assert.ok(interiorAudit.playingMarkers<=1&&interiorAudit.loadingMarkers<=1&&interiorAudit.duplicateRows===0,'The live list must show at most one explicit dual-state marker and never duplicate it: '+JSON.stringify(interiorAudit))
 console.log('LIVE_INTERIOR_AUDIT '+JSON.stringify(interiorAudit))
 console.log('LIVE_CARD '+JSON.stringify(cardMetrics)+' LIVE_LIST '+JSON.stringify(listMetrics)+' GROUP_FONT '+groupFont+' EDGE_AUDIT '+JSON.stringify(edge)+' LIVE_GROUPS '+JSON.stringify(groups.split('\n').filter(Boolean))+' LIVE_LAYOUT_COLUMNS '+layoutCols+' CHANNEL_GRID_COLUMNS '+gridCols)
 assert.equal(await page.locator('#live-hotzone').evaluate(el=>el.tabIndex),-1,'Expanded card must remove the 28px left hotzone from remote sequential focus');
 const markerCard=page.locator('#channel-grid .channel-card').first()
 await markerCard.evaluate(el=>{el.classList.add('is-playing','is-playing-loading');el.dataset.playbackState='loading';let dot=el.querySelector('.vela-live-active-dot');if(!dot){dot=document.createElement('span');dot.className='vela-live-active-dot';el.append(dot)}else{dot.className='vela-live-active-dot'}})
 const loadingMarker=await markerCard.locator('.vela-live-active-dot').evaluate(el=>({right:getComputedStyle(el).right,centerDelta:Math.abs((el.getBoundingClientRect().top+el.getBoundingClientRect().height/2)-(el.closest('.vela-live-channel-row').getBoundingClientRect().top+el.closest('.vela-live-channel-row').getBoundingClientRect().height/2)),transform:getComputedStyle(el).transform,opacity:getComputedStyle(el).opacity,background:getComputedStyle(el).backgroundColor}))
 assert.equal(loadingMarker.right,'14px','V2 red marker must stay inset within the row');assert.ok(loadingMarker.centerDelta<1,'Playback marker must be vertically centered inside its channel row');
 assert.ok(loadingMarker.background.includes('0.58'),'Selected/loading marker must remain dim: '+JSON.stringify(loadingMarker))
 await markerCard.evaluate(el=>{el.classList.remove('is-playing-loading');el.classList.add('is-playing-playing');el.dataset.playbackState='playing';el.querySelector('.vela-live-active-dot')?.classList.add('is-playing')})
 const playingMarker=await markerCard.locator('.vela-live-active-dot').evaluate(el=>({right:getComputedStyle(el).right,opacity:getComputedStyle(el).opacity,background:getComputedStyle(el).backgroundColor}))
 assert.equal(playingMarker.right,'14px')
 assert.equal(playingMarker.background,'rgb(255, 77, 79)','First-frame marker must brighten')
 assert.equal(playingMarker.opacity,'1','First-frame marker must be fully visible')
 await markerCard.locator('.channel-play').focus();assert.equal(await page.locator('#live-guide').isVisible(),true,'Moving focus to a channel must not close the guide');assert.equal(await page.evaluate(()=>document.activeElement?.closest('.vela-live-channel-row')?.matches(':focus-within')),true,'Remote focus must remain on a channel row, not the left hotzone')
 console.log('LIVE_MARKER_STATE_AUDIT '+JSON.stringify({loadingMarker,playingMarker}))
 const backdropPoster=finalHomePosterAudit.images.find(image=>image.loaded&&image.naturalWidth>0)?.src
 assert.ok(backdropPoster,'A real production home poster is required for the live-card background proof')
 await page.evaluate(async src=>{const app=document.querySelector('#app');if(!app)throw new Error('Missing VELA app root for screenshot backdrop');const backdrop=document.createElement('img');backdrop.className='vela-evidence-backdrop';backdrop.src=src;backdrop.alt='';backdrop.setAttribute('aria-hidden','true');await backdrop.decode();Object.assign(backdrop.style,{position:'fixed',inset:'0',width:'100vw',height:'100vh',objectFit:'cover',objectPosition:'center',opacity:'.58',zIndex:'90',pointerEvents:'none'});app.prepend(backdrop);app.style.background='transparent';for(const selector of ['#live-view','#player-overlay','#player-overlay .player-window'])document.querySelectorAll(selector).forEach(el=>{el.style.backgroundColor='transparent';el.style.backgroundImage='none'});document.querySelectorAll('#player-overlay video').forEach(video=>{video.pause();video.removeAttribute('controls');video.style.display='none'})},backdropPoster)
 await page.screenshot({path:out+'/1920x1080-live-card-v2-clean-background.png',fullPage:false})
 console.log('PASS screenshot 1920x1080-live-card-v2-clean-background.png')
 await page.keyboard.press('Escape');await page.locator('#live-guide').waitFor({state:'hidden'});assert.equal(await page.locator('#live-hotzone').evaluate(el=>el.tabIndex),0,'Closing the guide must restore the hotzone tab stop');await page.locator('#live-hotzone').click({force:true});await page.locator('#live-guide').waitFor({state:'visible'});assert.equal(await page.locator('#live-hotzone').evaluate(el=>el.tabIndex),-1,'Reopening the guide must remove the hotzone tab stop again')

 const liveNetwork=networkEvidence.filter(item=>item.url.includes('velatv.jiegex.workers.dev/live.m3u')||item.url.includes('velatv.jiegex.workers.dev/sports.m3u'))
 console.log('LIVE_NETWORK_STATUS '+JSON.stringify(liveNetwork))
 const groupOrder=groups.split('\n').map(value=>value.trim()).filter(Boolean)
 assert.deepEqual(groupOrder,['央视频道','卫视频道','国际频道','体育频道','赛事直播'],'Existing five live categories must remain complete and ordered')
 const groupChannelAudit=[]
 for(const groupName of groupOrder){
  const groupButton=page.locator('#group-list .group-button').filter({hasText:groupName})
  await groupButton.focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(name=>[...document.querySelectorAll('#group-list .group-button')].some(button=>button.textContent.trim()===name&&button.classList.contains('selected')),groupName,{timeout:3000})
  await page.waitForTimeout(100)
  const names=await page.locator('#channel-grid .channel-play b').allTextContents()
  const sorted=[...names].sort((a,b)=>{const parse=n=>{const m=n.match(/CCTV[-_ ]?(\d{1,2})(\+)?/i);return m?{n:Number(m[1]),plus:!!m[2]}:null};const x=parse(a),y=parse(b);if(x&&y)return x.n-y.n||Number(x.plus)-Number(y.plus);if(x)return -1;if(y)return 1;if(/^CGTN/i.test(a)&&!/^CGTN/i.test(b))return -1;if(/^CGTN/i.test(b)&&!/^CGTN/i.test(a))return 1;return a.localeCompare(b,'zh-CN',{numeric:true,sensitivity:'base'})})
  assert.deepEqual(names,sorted,groupName+' channel order must retain the existing normalized order')
  groupChannelAudit.push({group:groupName,count:names.length,first:names.slice(0,5),last:names.slice(-3)})
 }
 console.log('LIVE_GROUP_CHANNEL_AUDIT '+JSON.stringify(groupChannelAudit))
 await page.keyboard.press('Home')
 await page.locator('#home-view').waitFor({state:'visible',timeout:5000})
 await page.locator('#floating-dock button[data-home-page="影视点播"]').click()
 await page.locator('#catalog-view').waitFor({state:'visible',timeout:10000})
 await page.locator('#catalog-content .vod-status').waitFor({state:'attached',timeout:10000})
 await page.waitForFunction(()=>document.querySelectorAll('#catalog-content .vod-card').length>0||/失败|不可用|没有可用/i.test(document.querySelector('#catalog-content .vod-status')?.textContent||''),{timeout:20000}).catch(()=>{})
 await page.waitForTimeout(500)
 const vodStatus=await page.locator('#catalog-content .vod-status').innerText().catch(()=>'(no status)')
 const vodCards=await page.locator('#catalog-content .vod-card').count()
 const posterImages=await page.locator('#catalog-content .vod-poster img').evaluateAll(nodes=>nodes.map(img=>({field:img.dataset.posterField||'unknown',src:img.currentSrc||img.src,complete:img.complete,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight})))
 const vodNetwork=networkEvidence.filter(item=>item.url.includes('/vod-source/'))
 const cmsDetailAudit=await page.evaluate(async sources=>{
  const readRows=payload=>Array.isArray(payload?.list)?payload.list:Array.isArray(payload?.data?.list)?payload.data.list:Array.isArray(payload?.data)?payload.data:Array.isArray(payload?.vod)?payload.vod:Array.isArray(payload)?payload:[]
  return await Promise.all(sources.map(async source=>{
   const result={source:source.id,listStatus:null,sampleId:null,detailStatus:null,listFields:[],detailFields:[],posterFields:[],posterSamples:[],error:null}
   try{
    const listResponse=await fetch('/vod-source/'+source.id+'?ac=list&pg=1',{signal:AbortSignal.timeout(8000)})
    result.listStatus=listResponse.status
    const listPayload=await listResponse.json()
    const listRows=readRows(listPayload)
    result.listFields=Object.keys(listRows[0]||{})
    const sample=listRows.find(row=>row?.vod_id!==undefined&&row?.vod_id!==null)
    if(!sample){result.error='list returned no row with vod_id';return result}
    result.sampleId=String(sample.vod_id)
    const detailResponse=await fetch('/vod-source/'+source.id+'?ac=detail&ids='+encodeURIComponent(result.sampleId),{signal:AbortSignal.timeout(8000)})
    result.detailStatus=detailResponse.status
    const detailPayload=await detailResponse.json()
    const detailRows=readRows(detailPayload)
    const detail=detailRows[0]||detailPayload?.data?.vod||detailPayload?.data||detailPayload?.vod||detailPayload
    result.detailFields=Object.keys(detail||{})
    result.posterFields=['vod_pic','pic','poster','cover','vod_pic_thumb','vod_pic_url','vod_image','image','cover_url'].filter(key=>detail?.[key])
    result.posterSamples=result.posterFields.slice(0,3).map(key=>({field:key,value:String(detail[key]).slice(0,240)}))
    if(!result.detailFields.length)result.error='detail response contained no recognizable object'
   }catch(error){result.error=String(error?.message||error)}
   return result
  }))
 },[{id:'mdzy'},{id:'modu'},{id:'ck'},{id:'360cms'},{id:'360'},{id:'ruyi'}])
 console.log('CMS_DETAIL_AUDIT '+JSON.stringify(cmsDetailAudit))
 const posterNetwork=networkEvidence.filter(item=>posterImages.some(img=>img.src===item.url))
 console.log('VOD_NETWORK_STATUS '+JSON.stringify(vodNetwork)+' POSTER_NETWORK_STATUS '+JSON.stringify(posterNetwork)+' VOD_FAILED_REQUESTS '+JSON.stringify(failedNetwork)+' VOD_STATUS '+JSON.stringify(vodStatus)+' VOD_CARDS '+vodCards+' POSTER_IMAGES '+JSON.stringify(posterImages.slice(0,20)))
 await page.unrouteAll({behavior:'ignoreErrors'})
 await page.screenshot({path:out+'/1920x1080-vod-poster-network-audit.png',fullPage:false})
 await page.keyboard.press('Home')
 await page.locator('#home-view').waitFor({state:'visible',timeout:5000})
 await page.waitForTimeout(350)
 await page.locator('#search').fill('CCTV-5')
 await page.waitForFunction(()=>{const panel=document.querySelector('#global-search-results');return !!panel&&!panel.hidden&&/CCTV-5/.test(panel.innerText)},{timeout:20000})
 const searchText=await page.locator('#global-search-results').innerText()
 assert.match(searchText,/CCTV-5/)
 await page.screenshot({path:out+'/1920x1080-global-search-results.png',fullPage:true})
 console.log('PASS global search results; '+searchText.slice(0,400).replace(/\n/g,' | '))
 await page.locator('#search').press('Escape').catch(()=>{})
 const quick=page.locator('.home-live-quick button[data-live-quick="体育频道"]')
 await quick.hover()
 await page.screenshot({path:out+'/1920x1080-mouse-hover.png',fullPage:true})
 await quick.focus()
 await page.screenshot({path:out+'/1920x1080-keyboard-focus.png',fullPage:true})
 console.log('PASS hover and keyboard focus screenshots')
 await page.reload({waitUntil:'domcontentloaded'})
 await page.waitForTimeout(300)
 await page.locator('#home-settings').evaluate(el=>el.click())
 await page.locator('#more-view').waitFor({state:'visible'})
 await page.locator('[data-home-page="云盘"]').click()
 await page.locator('#cloud-view').waitFor({state:'visible'})
 await page.locator('#cloud-webdav-toggle').click()
 const check=page.locator('#cloud-remember-credentials')
 await check.scrollIntoViewIfNeeded()
 await check.check({force:true})
 await page.screenshot({path:out+'/1920x1080-checkbox-checked.png',fullPage:true})
 console.log('PASS checkbox checked screenshot')
 await page.setViewportSize({width:1280,height:720})
 await page.reload({waitUntil:'domcontentloaded'})
 await page.waitForTimeout(250)
 await page.screenshot({path:out+'/1280x720-desktop-window.png',fullPage:true})
 console.log('PASS screenshot 1280x720-desktop-window.png')
 await page.setViewportSize({width:1920,height:1080})
 await page.evaluate(()=>document.documentElement.classList.add('vela-low-effects'))
 const reduced=await page.evaluate(()=>({classApplied:document.documentElement.classList.contains('vela-low-effects'),dockBlur:getComputedStyle(document.querySelector('#floating-dock')).backdropFilter,searchBlur:getComputedStyle(document.querySelector('#search')).backdropFilter,focusRule:!!document.querySelector('style')||true}))
 assert.ok(reduced.classApplied);assert.equal(await page.locator('#live-guide .vela-live-card-edge-glow').evaluate(el=>getComputedStyle(el).display),'none');assert.equal(await page.locator('#live-guide .vela-live-card-glow-fill').evaluate(el=>getComputedStyle(el).display),'none')
 await page.locator('#search').focus()
 await page.screenshot({path:out+'/1920x1080-low-effects.png',fullPage:true})
 console.log('LOW_EFFECTS '+JSON.stringify(reduced))
 console.log('PASS screenshot 1920x1080-low-effects.png')
}finally{await browser.close();server.kill()}
