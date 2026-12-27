import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import sourceCatalog from '../sources/vod.json' with { type: 'json' }

const baseURL = process.env.VELA_PREVIEW_URL || 'http://127.0.0.1:4173'
const output = process.env.VELA_SCREENSHOT_DIR || 'artifacts/ui-screenshots'
await mkdir(output, { recursive: true })
let server
if (!process.env.VELA_PREVIEW_URL) {
  server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: 'inherit', shell: process.platform === 'win32' })
  let ready = false
  for (let i = 0; i < 60; i++) {
    try { const response = await fetch(baseURL); if (response.ok) { ready = true; break } } catch {}
    await delay(1000)
  }
  assert.ok(ready, 'Vite preview server did not become ready')
}
const viewports = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '390x844', width: 390, height: 844 },
]
const pages = [
  { name: 'home', nav: null },
  { name: 'live', nav: '电视直播' },
  { name: 'sports', nav: '体育赛事' },
  { name: 'vod', nav: '影视点播' },
  { name: 'shortdrama', nav: '短剧' },
  { name: 'youtube', nav: 'YouTube' },
  { name: 'cloud', nav: '家庭云港' },
  { name: 'ktv', nav: 'KTV' },
]
const failures = []
const liveSourceUrl=process.env.VELA_LIVE_SOURCE_URL||'https://velatv.jiegex.workers.dev/live.m3u'
let liveFixture='',liveFetchError=null
for(let attempt=0;attempt<3&&!liveFixture;attempt++){
 try{
  const response=await fetch(liveSourceUrl,{headers:{'user-agent':'VELA-Playwright-Real-Live-Feed-Audit/1.0'},signal:AbortSignal.timeout(20000)})
  assert.ok(response.ok,'Real VELA live M3U returned HTTP '+response.status)
  const body=await response.text()
  assert.ok(body.trimStart().startsWith('#EXTM3U'),'Real VELA live endpoint did not return an M3U playlist')
  const entries=body.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:'))
  const hasCctv17=entries.some(line=>/CCTV[-_ ]?17/i.test(line))
  assert.ok(entries.length>=17,'Real live M3U must contain the full central-channel feed, not a six-row test fixture; received '+entries.length+' entries')
  assert.ok(hasCctv17,'Real live M3U must include CCTV-17 so the full-list scroll path is exercised')
  liveFixture=body
  console.log('REAL_LIVE_SOURCE_METRICS '+JSON.stringify({url:liveSourceUrl,entries:entries.length,hasCctv17,cctv5Entries:entries.filter(line=>/CCTV[-_ ]?5(?![0-9])/i.test(line)).slice(0,12)}))
 }catch(error){liveFetchError=error;if(attempt<2)await delay(1200)}
}
assert.ok(liveFixture,'Unable to retrieve the real full VELA live M3U after three attempts: '+(liveFetchError?.message||'unknown error'))
const sportsSourceUrl=process.env.VELA_SPORTS_SOURCE_URL||'https://velatv.jiegex.workers.dev/sports.m3u'
let sportsFixture='',sportsFetchError=null
for(let attempt=0;attempt<3&&!sportsFixture;attempt++){
 try{
  const response=await fetch(sportsSourceUrl,{headers:{'user-agent':'VELA-Playwright-Real-Live-Feed-Audit/1.0'},signal:AbortSignal.timeout(20000)})
  assert.ok(response.ok,'Real VELA sports M3U returned HTTP '+response.status)
  const body=await response.text()
  assert.ok(body.trimStart().startsWith('#EXTM3U'),'Real VELA sports endpoint did not return an M3U playlist')
  const entries=body.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:'))
  assert.ok(entries.length>0,'Real VELA sports M3U must contain actual source entries')
  sportsFixture=body
  console.log('REAL_SPORTS_SOURCE_METRICS '+JSON.stringify({url:sportsSourceUrl,entries:entries.length,cctv5Entries:entries.filter(line=>/CCTV[-_ ]?5(?![0-9])/i.test(line)).slice(0,12)}))
 }catch(error){sportsFetchError=error;if(attempt<2)await delay(1200)}
}
assert.ok(sportsFixture,'Unable to retrieve the real VELA sports M3U after three attempts: '+(sportsFetchError?.message||'unknown error'))
const realMergedPlaylist=liveFixture.trimEnd()+'\n'+sportsFixture.split(/\r?\n/).slice(1).join('\n')+'\n'
const realMergedEntries=realMergedPlaylist.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:')).length
assert.ok(realMergedEntries>=liveFixture.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:')).length,'The deterministic browser playlist must retain all real live and sports source entries')
console.log('REAL_MERGED_PLAYLIST_METRICS '+JSON.stringify({liveEntries:liveFixture.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:')).length,sportsEntries:sportsFixture.split(/\r?\n/).filter(line=>line.trim().startsWith('#EXTINF:')).length,combinedEntries:realMergedEntries}))
// Keep every TV channel real; add only two isolated event fixtures, never a synthetic CCTV row.
const sportsQaRows='\n#EXTINF:-1 group-title="赛事",英超赛事直播\nhttps://media.fixture.test/qa-football.m3u8\n#EXTINF:-1 group-title="体育频道",NBA赛事直播\nhttps://media.fixture.test/qa-basketball.m3u8\n'
sportsFixture+=sportsQaRows
const deterministicBrowserPlaylist=realMergedPlaylist.trimEnd()+sportsQaRows
const browser = await chromium.launch({ headless: true })
try {
  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 })
    const consoleErrors = []
    page.on('pageerror', error => consoleErrors.push(error.stack || error.message))
    
    await page.addInitScript(() => {localStorage.setItem('vela-playback-history', JSON.stringify([{kind:'live',title:'CCTV-1',url:'https://history.fixture.test/live.m3u',updatedAt:Date.now()}]));window.addEventListener('vela:play-vod',event=>{window.__velaPlayVodEvent=event.detail})})
    await page.route('https://**/*', route => route.abort())
    await page.route('https://media.fixture.test/*.m3u8',route=>route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:'#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:60\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:60.0,\nsegment.ts\n'}))
    await page.route('https://media.fixture.test/*.ts',route=>new Promise(()=>{}))
    await page.route(/^http:\/\/(?!127\.0\.0\.1(?::4173)?(?:\/|$)).*/, route => route.abort())
    const cmsFixture={class:[{type_id:'1',type_name:'电影'}],list:[{vod_id:'vela-fixture-1',vod_name:'VELA 自动化验收影片',vod_year:'2026',vod_pic:'https://poster.fixture.test/poster.svg',vod_pic_slide:'https://poster.fixture.test/backdrop.svg',vod_actor_pic:'https://poster.fixture.test/actor.svg',vod_content:'这是一段自动化验收简介。',vod_director:'验收导演',vod_actor:'验收演员',vod_play_url:'第一集$https://media.fixture.test/demo.m3u8'}]}
    await page.route('http://127.0.0.1:4173/vod-source/**',route=>{const id=new URL(route.request().url()).pathname.split('/').pop();const payload=JSON.parse(JSON.stringify(cmsFixture));payload.list[0].vod_play_url='第一集$https://media.fixture.test/'+id+'.m3u8';return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)})})
    // The live route is fulfilled with the real full production M3U fetched above.
    // Both live and sports routes below use their real production M3U responses.
    await page.route('https://velatv.jiegex.workers.dev/live.m3u*',route=>{console.log('PLAYWRIGHT_REAL_LIVE_ROUTE '+route.request().url());return route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:deterministicBrowserPlaylist})})
    await page.route('https://velatv.jiegex.workers.dev/sports.m3u*',route=>{console.log('PLAYWRIGHT_REAL_SPORTS_ROUTE '+route.request().url());return route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:sportsFixture})})
    await page.route('https://poster.fixture.test/**',route=>route.fulfill({status:200,contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#183247"/><text x="150" y="220" fill="#fff" text-anchor="middle" font-size="22">VELA QA</text></svg>'}))
    await page.goto(baseURL, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(900)
    const homePlaybackDock=await page.locator('#live-playback-dock').evaluate(el=>({hidden:el.hidden,display:getComputedStyle(el).display}))
    assert.ok(homePlaybackDock.hidden&&homePlaybackDock.display==='none',`Live playback Dock must stay hidden on the home page: ${JSON.stringify(homePlaybackDock)}`)
    const brandBox = await page.locator('.topbar .brand').boundingBox()
    const toolsBox = await page.locator('.home-tools').boundingBox()
    assert.ok(brandBox && toolsBox, 'Home brand and utility controls must be present')
    assert.ok(brandBox.x + brandBox.width <= toolsBox.x + 1, 'Home brand must not overlap search/settings controls')
    if (viewport.width <= 620) assert.ok(brandBox.width <= 150, 'Mobile wordmark must stay within its compact header lane')
    assert.ok(await page.locator('#home-resume-shelf').isVisible(), 'Home-only recent viewing shelf should appear when local history exists')
    if(viewport.width<=620){const shelfCard=await page.locator('#home-resume-shelf .home-resume-card').first().boundingBox();const homeDock=await page.locator('#floating-dock').boundingBox();assert.ok(shelfCard&&homeDock&&shelfCard.y+shelfCard.height<=homeDock.y+1,`Mobile home Dock must not cover the recent-viewing card: ${JSON.stringify({shelfCard,homeDock})}`)}
    const dockLabels=await page.locator('.floating-dock button b').allTextContents()
    assert.deepEqual(dockLabels,['电视直播','体育赛事','影视点播','家庭云港'],'Primary Dock must match the permanent four-item order')
    await page.screenshot({ path: `${output}/${viewport.name}-home.png`, fullPage: true })
    await page.locator('#home-settings').click()
    assert.ok(await page.locator('#more-view').isVisible(), 'Settings icon must open the settings hub')
    const lanSourceSlot=page.locator('#lan-live-source-reservation')
    assert.ok(await lanSourceSlot.isVisible(), 'Settings must expose the reserved LAN NAS live-source slot')
    assert.equal(await lanSourceSlot.getAttribute('data-enabled'),'false','LAN NAS live-source config must remain disabled by default')
    assert.equal(await lanSourceSlot.getAttribute('data-source-count'),'0','LAN NAS live-source config must remain empty by default')
    assert.ok((await lanSourceSlot.innerText()).includes('不会扫描设备、连接 NAS 或读取播放列表'),'The reserved slot must not connect to or scan a NAS')
    await page.screenshot({path:`${output}/${viewport.name}-settings-lan-source.png`,fullPage:true})
    await page.reload({waitUntil:'domcontentloaded'})
    await page.waitForTimeout(300)
    await page.locator('#home-search').click()
    await page.locator('#search').fill('VELA')
    await page.locator('#search').press('Enter')
    await page.waitForTimeout(450)
    assert.ok(await page.locator('#catalog-view').isVisible(), 'Global search must open VOD search')
    assert.equal(await page.locator('#catalog-content [data-vod-search]').inputValue(), 'VELA', 'Global search query must transfer to VOD search')
    await page.reload({waitUntil:'domcontentloaded'})
    await page.waitForTimeout(300)
    for (const target of pages.slice(1)) {
      if(target.name==='sports')await page.locator('.floating-dock [data-home-page="体育赛事"]').click()
      else if(target.name==='shortdrama'){
        await page.locator('.floating-dock [data-home-page="影视点播"]').click()
        await page.locator('[data-catalog-subcategory="短剧"]').click()
      }
      else if(target.name==='youtube'||target.name==='ktv'){
        await page.locator('#home-settings').evaluate(el=>el.click())
        await page.locator(`[data-extension-page="${target.nav}"]`).evaluate(el=>el.click())
      }
      else await page.locator(`.floating-dock [data-home-page="${target.nav}"]`).click()
      await page.waitForTimeout(350)
      assert.equal(await page.locator('#home-resume-shelf:visible').count(), 0, 'Recent viewing shelf must not leak onto secondary pages')
      const unnamedButtons=await page.locator('button:visible').evaluateAll(nodes=>nodes.filter(el=>!(el.getAttribute('aria-label')||el.getAttribute('title')||el.innerText||'').trim()).map(el=>el.outerHTML.slice(0,180)))
      assert.deepEqual(unnamedButtons, [], `Visible buttons must have text or an accessible name: ${unnamedButtons.join(' | ')}`)
      const visibleHidden=await page.locator('#app [hidden]').evaluateAll(nodes=>nodes.filter(el=>getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden').map(el=>el.outerHTML.slice(0,180)))
      assert.deepEqual(visibleHidden,[],'Elements carrying the hidden attribute must not remain visible')
      if (target.name === 'live') {
        await page.locator('#player-overlay').waitFor({state:'visible',timeout:8000})
        assert.equal(await page.locator('#live-dock-channel').innerText(),'CCTV-1','Remembered live channel should auto-resume')
        assert.equal(await page.locator('#live-guide').isVisible(),false,'Auto-start must settle into immersive playback with the guide tucked away')
        const playerBox=await page.locator('#player-overlay .player-window').boundingBox()
        assert.ok(playerBox&&playerBox.width>=viewport.width-1&&playerBox.height>=viewport.height-1,'Live player must cover the full viewport')
        if(await page.locator('#live-guide').isVisible()){
          await page.locator('#choose-other-channel').click()
          await page.locator('#live-guide').waitFor({state:'hidden',timeout:2000})
        }
        await page.mouse.move(0,Math.floor(viewport.height/2))
        await page.waitForTimeout(120)
        assert.ok(await page.locator('#live-guide').isVisible(),'Moving to the left edge must reveal the live guide over playback')
        assert.ok(await page.locator('html').evaluate(el=>el.classList.contains('live-guide-over-player')),'Live guide must enter the playback overlay layer')
        await page.mouse.move(viewport.width-12,viewport.height-12)
        await page.waitForTimeout(120)
        const dockState=await page.locator('#live-playback-dock').evaluate(el=>({hidden:el.hidden,parent:el.parentElement.id,zIndex:getComputedStyle(el).zIndex,display:getComputedStyle(el).display,opacity:getComputedStyle(el).opacity,rect:(()=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()}))
        const sail=await page.locator('#live-view .live-guide-edge').evaluate(el=>{const r=el.getBoundingClientRect(),panel=el.parentElement.getBoundingClientRect(),fill=el.querySelector('.sail-fill'),edge=el.querySelector('.sail-edge');return {display:getComputedStyle(el).display,width:r.width,height:r.height,panelWidth:panel.width,panelHeight:panel.height,stroke:getComputedStyle(edge).strokeWidth,fillPath:fill.getAttribute('d'),edgePath:edge.getAttribute('d'),highlightPath:el.querySelector('.sail-shoulder-highlight')?.getAttribute('d'),filter:getComputedStyle(edge).filter,fillRightTop:fill.isPointInFill(new DOMPoint(99.5,.5)),fillRightBottom:fill.isPointInFill(new DOMPoint(99.5,99.5)),background:getComputedStyle(el).backgroundColor,shadow:getComputedStyle(el).boxShadow}})
        console.log('LIVE_SAIL_AUDIT '+JSON.stringify(sail));assert.ok(sail.display!=='none'&&sail.width>=sail.panelWidth*.98&&sail.height>=sail.panelHeight*.98&&parseFloat(sail.stroke)===1.5&&sail.fillPath.startsWith('M0 0')&&sail.edgePath.startsWith('M90 0')&&sail.highlightPath&&!sail.fillRightTop&&!sail.fillRightBottom&&sail.background==='rgba(0, 0, 0, 0)'&&sail.shadow==='none','The full-size sail must have a 1.5px edge, highlighted shoulder, transparent outer corners and no filter/shadow: '+JSON.stringify(sail))
        const selectedStyle=await page.locator('#group-list .group-button.selected').evaluate(el=>({border:getComputedStyle(el).borderTopWidth,background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color,shadow:getComputedStyle(el).boxShadow}))
        assert.ok(selectedStyle.border==='1px'&&selectedStyle.shadow!=='none'&&selectedStyle.color!=='rgba(220, 228, 235, 0.78)','The selected TV category must use the warm-gold capsule state')
        assert.deepEqual((await page.locator('#group-list .group-button').allTextContents()).map(value=>value.replace(/\s+\d+$/,'').trim()),['央视频道','卫视频道','国际频道','体育频道','赛事直播'],'The TV live drawer must show all five approved categories')
        await page.waitForFunction(()=>{const names=[...document.querySelectorAll('#channel-grid .channel-card .channel-play b')].map(el=>el.textContent.trim());return names.length>=19&&names.includes('CCTV-5')&&names.includes('CCTV-5+')&&names.includes('CCTV-17')&&names.filter(name=>/^CCTV-1$/i.test(name)).length===1},null,{timeout:12000})
        console.log('REAL_CHANNEL_FEED_MERGED '+JSON.stringify({viewport:viewport.width,rows:await page.locator('#channel-grid .channel-card').count()}))
        assert.equal(await page.locator('.live-guide-brand img').count(),0,'The live drawer must not repeat the VELA wordmark beside the channel list')
        assert.equal(await page.locator('#live-updated').evaluate(el=>getComputedStyle(el).display),'none','The TV live guide must hide update metadata while preserving the sports page')
        const livePanel=await page.locator('#live-guide').boundingBox(),liveSide=await page.locator('#live-sidebar').boundingBox()
        if(viewport.width>=900){const ratio=(livePanel?.height||0)/viewport.height;console.log('TV_COMPACT_GUIDE_GEOMETRY '+JSON.stringify({viewport,panel:livePanel,sidebar:liveSide,heightRatio:ratio}));assert.ok(livePanel&&ratio>=.58&&ratio<=.66&&livePanel.x>=viewport.width*.02&&livePanel.x<=viewport.width*.04&&livePanel.y>=viewport.height*.14&&livePanel.y<=viewport.height*.18,'The live guide must remain a compact inset panel, not a half-screen board');assert.ok(livePanel.width>=viewport.width*.45&&livePanel.width<=viewport.width*.53&&liveSide&&liveSide.width>=120,'Desktop guide must balance its category rail and one-column channel area')}
        assert.equal(await page.locator('.channel-card .route-count').count(),0,'TV channel cards must not expose engineering source-count badges')
        assert.equal(await page.locator('#floating-dock button').count(),4,'Primary Dock must remain exactly four items')
        assert.equal(await page.locator('#live-view.sports-view').count(),0,'TV-only sail styles must not activate on sports page')
        const gridStyle=await page.locator('#channel-grid').evaluate(el=>{const s=getComputedStyle(el),cards=[...el.querySelectorAll('.channel-card')],names=cards.map(card=>card.querySelector('.channel-play b')?.textContent.trim()||''),bounds=el.getBoundingClientRect(),visibleRows=cards.filter(card=>{const r=card.getBoundingClientRect();return r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1}).length;return {columns:s.gridTemplateColumns.split(' ').length,templateRows:s.gridTemplateRows.split(' ').length,clientHeight:el.clientHeight,scrollHeight:el.scrollHeight,rowCount:cards.length,visibleRows,firstSix:names.slice(0,6),cctv1Count:names.filter(name=>/^CCTV-1$/i.test(name)).length,cctv17Present:names.includes('CCTV-17'),includesCctv3:names.includes('CCTV-3'),includesCctv5:names.includes('CCTV-5'),includesCctv5Plus:names.includes('CCTV-5+'),overflow:s.overflowY,scrollbar:s.scrollbarWidth}})
        console.log('TV_REAL_CHANNEL_GRID '+JSON.stringify(gridStyle))
        assert.ok(gridStyle.columns===1&&gridStyle.visibleRows>=5&&gridStyle.visibleRows<=6&&gridStyle.rowCount>=19&&gridStyle.scrollHeight>gridStyle.clientHeight&&gridStyle.overflow==='auto'&&gridStyle.scrollbar==='none'&&JSON.stringify(gridStyle.firstSix)===JSON.stringify(['CCTV-1','CCTV-2','CCTV-3','CCTV-4','CCTV-5','CCTV-5+'])&&gridStyle.cctv1Count===1&&gridStyle.cctv17Present&&gridStyle.includesCctv3&&gridStyle.includesCctv5&&gridStyle.includesCctv5Plus,'Real feed must use one column, show five to six rows and scroll the remaining channels internally')
        const channelSailClearance=await page.locator('#live-guide').evaluate(el=>{const svg=el.querySelector('.live-guide-edge'),path=svg.querySelector('.sail-edge'),rect=svg.getBoundingClientRect(),length=path.getTotalLength();let minX=Infinity;for(let i=0;i<=200;i++)minX=Math.min(minX,path.getPointAtLength(length*i/200).x);const cards=[...el.querySelectorAll('#channel-grid .channel-card')],buttonRight=Math.max(...cards.map(card=>card.getBoundingClientRect().right));return {arcInnerX:rect.left+minX/100*rect.width,buttonRight,clearance:rect.left+minX/100*rect.width-buttonRight,guideHeight:el.getBoundingClientRect().height,cardCount:cards.length}})
        console.log('TV_SAIL_CLEARANCE '+JSON.stringify(channelSailClearance))
        assert.ok(channelSailClearance.clearance>=8&&channelSailClearance.guideHeight/viewport.height>=.58&&channelSailClearance.guideHeight/viewport.height<=.66&&channelSailClearance.cardCount===gridStyle.rowCount,'Channel labels must clear the sail and the guide must remain a compact 58–66% viewport height')
        await page.screenshot({path:`${output}/${viewport.name}-live-full-source-guide.png`,fullPage:true})
        const dockStyle=await page.locator('#live-playback-dock').evaluate(el=>({border:getComputedStyle(el).borderTopWidth,font:getComputedStyle(el).fontFamily}))
        assert.equal(dockStyle.border,'0px','The floating playback dock must not have an extra hard border')
        assert.ok(dockStyle.font.includes('Noto Sans SC')&&dockStyle.font.includes('Microsoft YaHei UI'),'The playback dock must share the approved font stack')
        const channelNameStyle=await page.locator('.channel-play b').first().evaluate(el=>({writingMode:getComputedStyle(el).writingMode,whiteSpace:getComputedStyle(el).whiteSpace,overflow:getComputedStyle(el).overflow,textOverflow:getComputedStyle(el).textOverflow,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,maxWidth:el.getBoundingClientRect().width}))
        assert.ok(channelNameStyle.writingMode==='horizontal-tb'&&channelNameStyle.whiteSpace==='normal'&&channelNameStyle.overflow==='visible'&&channelNameStyle.textOverflow==='clip'&&channelNameStyle.scrollWidth<=channelNameStyle.clientWidth+1&&channelNameStyle.maxWidth>80,'TV channel names must wrap naturally without clipping or ellipsis: '+JSON.stringify(channelNameStyle))
        const logoStyle=await page.locator('.channel-logo img').first().evaluate(el=>({fit:getComputedStyle(el).objectFit,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height,naturalWidth:el.naturalWidth,naturalHeight:el.naturalHeight}));assert.ok(logoStyle.fit==='contain'&&logoStyle.width>0&&logoStyle.height>0,'Channel logos must remain fully visible without stretching')
        if(viewport.width<=760){const mobileGuide=await page.locator('#live-guide').boundingBox();assert.ok(mobileGuide&&mobileGuide.width>=viewport.width*.92&&mobileGuide.width<=viewport.width*.96,'Mobile guide must retain approximately 94vw width: '+JSON.stringify(mobileGuide))}
        const guideSurface=await page.locator('#live-guide').evaluate(el=>{const layers=[document.querySelector('#live-view'),el,el.querySelector('.live-guide-edge')];return layers.map(node=>{const s=getComputedStyle(node),before=getComputedStyle(node,'::before'),after=getComputedStyle(node,'::after');return {node:node.id||node.tagName,background:s.backgroundColor,backgroundImage:s.backgroundImage,shadow:s.boxShadow,filter:s.filter,blur:s.backdropFilter,before:{content:before.content,background:before.backgroundColor,backgroundImage:before.backgroundImage},after:{content:after.content,background:after.backgroundColor,backgroundImage:after.backgroundImage}}})})
        console.log('TV_GUIDE_LAYER_AUDIT '+JSON.stringify(guideSurface))
        assert.ok(guideSurface.every(layer=>layer.background==='rgba(0, 0, 0, 0)'&&layer.backgroundImage==='none'&&layer.shadow==='none'&&layer.filter==='none'&&layer.blur==='none'&&[layer.before,layer.after].every(p=>p.content==='none'||p.content==='normal')&&[layer.before,layer.after].every(p=>p.background==='rgba(0, 0, 0, 0)'&&p.backgroundImage==='none')),'Browse/playback guide layers and pseudo-elements must not paint an opaque rectangle, shadow or filter')
        const sailTransparency=await page.locator('#live-guide .live-guide-edge').evaluate(svg=>{const fill=svg.querySelector('.sail-fill'),edge=svg.querySelector('.sail-edge'),r=svg.getBoundingClientRect();return {width:r.width,height:r.height,stroke:getComputedStyle(edge).strokeWidth,topRight:fill.isPointInFill(new DOMPoint(99.5,.5)),bottomRight:fill.isPointInFill(new DOMPoint(99.5,99.5)),background:getComputedStyle(svg).backgroundColor,shadow:getComputedStyle(svg).boxShadow}})
        assert.ok(sailTransparency.width>=livePanel.width*.98&&sailTransparency.height>=livePanel.height*.98&&parseFloat(sailTransparency.stroke)===1.5&&!sailTransparency.topRight&&!sailTransparency.bottomRight&&sailTransparency.background==='rgba(0, 0, 0, 0)'&&sailTransparency.shadow==='none','Full-size sail must retain 1.5px champagne edge and transparent upper/lower outer corners')
        const playbackSurface=await page.locator('#live-guide').evaluate(el=>[el,el.querySelector('.live-guide-edge')].map(node=>{const s=getComputedStyle(node);return {background:s.backgroundColor,image:s.backgroundImage,shadow:s.boxShadow,filter:s.filter,blur:s.backdropFilter}}))
        assert.ok(playbackSurface.every(layer=>layer.background==='rgba(0, 0, 0, 0)'&&layer.image==='none'&&layer.shadow==='none'&&layer.filter==='none'&&layer.blur==='none'),'Playback-state guide and SVG must remain transparent without inherited glass or shadow')
        const routeBeforeMenu=await page.evaluate(()=>window.__velaPlaybackDebug?.url||'')
        await page.locator('#route-summary').click()
        assert.equal(await page.evaluate(()=>window.__velaPlaybackDebug?.url||''),routeBeforeMenu,'Opening the route menu must not interrupt or reload the current stream')
        const routeMenu=await page.locator('#route-options').boundingBox()
        assert.ok(routeMenu&&routeMenu.y>=0&&routeMenu.y+routeMenu.height<=viewport.height,'The route menu must open outside the playback Dock without being clipped')
         const routeSummaryBox=await page.locator('#route-summary').boundingBox()
         assert.ok(routeSummaryBox,'The compact playback row must retain a clear route-menu trigger')
         assert.equal(await page.locator('#route-mode').evaluate(el=>getComputedStyle(el).display),'none','The live playback row must not expose a second engineering mode control')
         const menuSurface=await page.locator('#route-options').evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}))
         assert.ok(menuSurface.background.includes('5, 15, 26')&&menuSurface.color.includes('244, 245, 243'),'The route menu must use a distinct high-contrast dark panel')
        assert.equal(await page.locator('[data-route-feedback-toggle]').count(),0,'The compact route menu must not expose feedback controls')
        assert.equal(await page.locator('[data-route-report]').count(),0,'The viewer route menu must not expose engineering report categories')
        const realRouteCount=await page.locator('#route-options .route-chip').count()
        assert.ok(realRouteCount>=1,'The route menu must expose at least one route from the real production playlist')
        const alternateRoute=await page.evaluate(()=>{const debug=window.__velaPlaybackDebug||{},routes=debug.routes||[],index=routes.findIndex(route=>route!==debug.url);return {index,url:routes[index]}})
        if(alternateRoute.index>=0){
          await page.locator('#route-options .route-chip').nth(alternateRoute.index).click()
          await page.locator('#route-options').waitFor({state:'visible',timeout:4000})
          await page.waitForFunction(target=>window.__velaPlaybackDebug?.url===target,alternateRoute.url,{timeout:4000})
          await page.waitForFunction(()=>typeof document.querySelector('#video')?.onerror==='function',null,{timeout:4000})
          await page.locator('#video').evaluate(el=>el.dispatchEvent(new Event('error')))
          await page.waitForFunction(()=>{const menu=document.querySelector('#route-options');return menu&&!menu.hidden&&document.querySelector('#player-message')?.textContent.includes('手动选择的线路暂不可用')},null,{timeout:4000})
          assert.ok(await page.locator('#route-options').isVisible(),'A failed manual line selection must leave the route menu open with feedback')
          const failedRouteStatus=await page.locator('#live-playback-dock .live-status').evaluate(el=>({display:getComputedStyle(el).display,text:el.textContent}))
          assert.ok(failedRouteStatus.display!=='none'&&failedRouteStatus.text.includes('线路切换失败'),'A failed manual line selection must show an explicit status in the playback row')
          await page.keyboard.press('Escape')
        }else{
          console.log('REAL_SOURCE_SINGLE_ROUTE '+JSON.stringify({channel:await page.locator('#live-dock-channel').innerText(),routes:realRouteCount}))
          await page.keyboard.press('Escape')
        }
        assert.equal(await page.locator('#route-options').evaluate(el=>el.hidden),true,'Back must close the route menu before leaving playback')
        assert.equal(await page.evaluate(()=>document.activeElement?.id),'route-summary','Back must restore focus to the route-menu trigger')
        assert.ok(dockState.parent==='app'&&Number(dockState.zIndex)>=10002&&await page.locator('#live-playback-dock').isVisible()&&dockState.opacity!=='0'&&dockState.rect.width>0&&dockState.rect.height>0,`Live playback Dock must be visible above the guide: ${JSON.stringify(dockState)}`)
        const hiddenPrimaryDock=await page.locator('#floating-dock').evaluate(el=>({display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility}))
        assert.ok(hiddenPrimaryDock.display==='none'||hiddenPrimaryDock.visibility==='hidden','The four-item primary Dock must be hidden by default during playback')
        if(await page.locator('#live-guide').isVisible())await page.locator('#choose-other-channel').click()
        await page.keyboard.press('ArrowDown')
        await page.waitForTimeout(100)
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('ArrowDown')
        await page.keyboard.press('ArrowDown')
        await page.waitForTimeout(520)
        assert.equal(await page.locator('#live-dock-channel').innerText(),'CCTV-5+','Rapid channel navigation must commit only the final bottom-row target after the 480ms debounce')
        assert.ok(await page.locator('html').evaluate(el=>el.classList.contains('player-chrome-hidden')),'Blind channel zapping must keep the playback controls tucked away')
        await page.keyboard.press('Escape')
        assert.ok(await page.locator('#live-playback-dock').isVisible(),'Back must reveal playback controls without exposing the primary Dock')
        const dockAfterBack=await page.locator('#floating-dock').evaluate(el=>({display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility}))
        assert.ok(dockAfterBack.display==='none'||dockAfterBack.visibility==='hidden','The primary Dock must remain hidden after Back during playback')
        if(viewport.width>=1000)assert.ok(dockState.rect.height<=110,`Desktop playback Dock must remain compact: ${JSON.stringify(dockState.rect)}`)
        if(viewport.width<=620){
          const mobileDock=await page.locator('#live-playback-dock').evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})
          assert.ok(mobileDock.height<=54&&mobileDock.width<=viewport.width-16,`Mobile playback Dock must remain a compact single row: ${JSON.stringify(mobileDock)}`)
          assert.ok(await page.locator('#live-dock-channel').isVisible()&&await page.locator('#route-summary').isVisible()&&await page.locator('#choose-other-channel').isVisible()&&await page.locator('#live-home-button').isVisible(),'Mobile playback Dock must retain channel, source, guide and home controls')
          assert.equal(await page.locator('#playback-module-dock').count(),0,'Playback controls must not contain a duplicate module Dock')
        }
        await page.screenshot({path:`${output}/${viewport.name}-live-fullscreen.png`,fullPage:true})
        await page.keyboard.press('Escape')
        await page.locator('#player-overlay').waitFor({state:'hidden',timeout:3000})
        const assertPlayerExited=async label=>{await page.waitForFunction(()=>document.querySelector('#player-overlay')?.hidden===true,null,{timeout:4000});const state=await page.evaluate(()=>({dockHidden:document.querySelector('#live-playback-dock').hidden,channel:document.querySelector('#live-dock-channel').textContent,routeCount:document.querySelector('#route-bar').children.length,videoSrc:document.querySelector('#video').getAttribute('src'),liveClass:document.documentElement.classList.contains('live-playback'),overlay:document.querySelector('#player-overlay').hidden}));assert.ok(state.overlay&&state.dockHidden&&!state.channel&&!state.routeCount&&state.videoSrc===null&&!state.liveClass,`${label} must fully clear the player, old channel, route menu and video source: ${JSON.stringify(state)}`)}
        await page.locator('.nav-item[data-page="体育赛事"]').evaluate(el=>el.click())
        await assertPlayerExited('Switching to sports')
        await page.locator('.floating-dock [data-home-page="电视直播"]').click()
        await page.locator('#player-overlay').waitFor({state:'visible',timeout:8000})
        if(await page.locator('#live-guide').isVisible())await page.locator('#choose-other-channel').click()
        await page.locator('#live-home-button').click()
        await page.locator('#player-overlay').waitFor({state:'hidden',timeout:3000})
        await page.locator('#floating-dock').waitFor({state:'visible',timeout:2000})
        await page.locator('.floating-dock [data-home-page="影视点播"]').click()
        await assertPlayerExited('Switching to VOD')
        await page.locator('.floating-dock [data-home-page="家庭云港"]').click()
        await assertPlayerExited('Switching to cloud')
        await page.locator('.floating-dock [data-home-page="电视直播"]').click()
        await page.locator('#player-overlay').waitFor({state:'visible',timeout:8000})
        await page.locator('#live-home-button').click()
        await page.locator('#player-overlay').waitFor({state:'hidden',timeout:3000})
        const returnedDock=await page.locator('#live-playback-dock').evaluate(el=>({hidden:el.hidden,display:getComputedStyle(el).display}))
        assert.ok(returnedDock.hidden&&returnedDock.display==='none',`Live playback Dock must hide after returning home: ${JSON.stringify(returnedDock)}`)
        await page.locator(`[data-home-page="电视直播"]`).click()
        await page.locator('#player-overlay').waitFor({state:'visible',timeout:8000})
        await page.mouse.move(viewport.width-12,viewport.height-12)
        await page.waitForTimeout(120)
        assert.ok(await page.locator('#live-playback-dock').isVisible(),'Live playback Dock must return after re-entry')
        for(let back=0;back<6&&!(await page.locator('#player-overlay').evaluate(el=>el.hidden));back++){await page.keyboard.press('Escape');await page.waitForTimeout(100)}
        await page.locator('#player-overlay').waitFor({state:'hidden',timeout:3000})
        await page.locator('#floating-dock').waitFor({state:'visible',timeout:1000})
        const browseDock=await page.locator('#floating-dock').boundingBox()
        const browseDockState=await page.locator('#floating-dock').evaluate(el=>({hidden:el.hidden,display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility,opacity:getComputedStyle(el).opacity,htmlClasses:[...document.documentElement.classList],parentId:el.parentElement?.id,parentDisplay:getComputedStyle(el.parentElement).display}))
        assert.ok(browseDock&&await page.locator('#floating-dock').isVisible()&&browseDock.width<=Math.min(600,viewport.width-16),`The compact four-item Dock must stay visible while browsing live channels: ${JSON.stringify({browseDock,visible:await page.locator('#floating-dock').isVisible(),browseDockState,viewport})}`)
        const browseDockOverflow=await page.locator('#floating-dock').evaluate(el=>el.scrollWidth>el.clientWidth)
        assert.equal(browseDockOverflow,false,'The live browsing Dock must not scroll horizontally')
        await page.screenshot({path:`${output}/${viewport.name}-live-browse.png`,fullPage:true})
      }
      if (target.name === 'sports') {
        await page.mouse.move(0,viewport.height/2)
        await page.waitForTimeout(150)
        await page.locator('#live-guide').waitFor({state:'visible',timeout:3000})
        await page.locator('.channel-card').first().waitFor({state:'visible',timeout:5000})
        assert.ok((await page.locator('#group-title').innerText()).includes('足球'),'Sports page must default to the football category when football channels exist')
        assert.deepEqual((await page.locator('#group-list .group-button').allTextContents()).map(value=>value.replace(/\s+\d+$/,'').trim()),['⚽ 足球','🏀 篮球','🏅 其他赛事'],'Sports page must expose three independent audience categories')
        assert.equal(await page.locator('#live-sidebar').evaluate(el=>getComputedStyle(el).display),'contents','Sports must use a full-width shelf without a left sidebar')
        assert.equal(await page.locator('.live-guide-brand img').count(),0,'Sports must not repeat the VELA wordmark beside the content rail')
        assert.equal(await page.locator('.channel-card .favorite-toggle').count(),0,'Sports cards must not show orphan favorite stars')
        assert.ok((await page.locator('#channel-grid').innerText()).includes('英超赛事直播'),'Sports must include a real football channel')
        await page.locator('#group-list [data-group="篮球"]').click()
        assert.ok((await page.locator('#channel-grid').innerText()).includes('NBA赛事直播'),'Sports must include a real basketball channel')
        await page.locator('#group-list [data-group="其他赛事"]').click()
        assert.ok((await page.locator('#channel-grid').innerText()).includes('CCTV-5'),'Sports must aggregate CCTV-5 from the live feed')
        await page.locator('#group-list [data-group="足球"]').click()
        const sportsCard=await page.locator('.channel-card').first().boundingBox()
        assert.ok(sportsCard&&sportsCard.height<110,'Sports cards must fit channel content instead of stretching tall')
        sportsFixture='#EXTM3U\n'
        const emptySportsPage=await browser.newPage({viewport:{width:viewport.width,height:viewport.height},deviceScaleFactor:1})
        await emptySportsPage.route('https://**/*',route=>route.abort())
        await emptySportsPage.route(/^http:\/\/(?!127\.0\.0\.1(?::4173)?(?:\/|$)).*/,route=>route.abort())
        await emptySportsPage.route('https://velatv.jiegex.workers.dev/sports.m3u',route=>route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:sportsFixture}))
        await emptySportsPage.goto(baseURL,{waitUntil:'domcontentloaded'})
        await emptySportsPage.locator('.nav-item[data-page="体育赛事"]').evaluate(el=>el.click())
        await emptySportsPage.mouse.move(0,viewport.height/2)
        await emptySportsPage.locator('#live-guide').waitFor({state:'visible',timeout:3000})
        await emptySportsPage.locator('#channel-grid .channel-empty-state').waitFor({state:'visible',timeout:5000})
        assert.ok((await emptySportsPage.locator('#channel-grid').innerText()).includes('暂时没有可用赛事频道'),'Sports page must show an honest empty state when no sports feed is available')
        assert.equal(await emptySportsPage.locator('#channel-grid .favorite-toggle').count(),0,'Empty sports state must not leave orphan favorite stars')
        await emptySportsPage.close()
      }
      if (target.name === 'shortdrama') {
        await page.locator('#catalog-view').waitFor({state:'visible',timeout:5000})
        assert.equal(await page.locator('#catalog-title').innerText(),'短剧','Short-drama Dock entry must open the short-drama catalog')
        await page.screenshot({path:`${output}/${viewport.name}-shortdrama.png`,fullPage:true})
      }
      if (target.name === 'youtube') {
        assert.ok(await page.locator('#youtube-view').isVisible(),'YouTube Dock entry must open its search page')
        assert.ok(await page.locator('#youtube-keyword').isVisible()&&await page.locator('#youtube-search-button').isVisible(),'YouTube page must expose its search controls')
        await page.screenshot({path:`${output}/${viewport.name}-youtube.png`,fullPage:true})
      }
      if (target.name === 'ktv') {
        assert.ok(await page.locator('#ktv-view').isVisible(),'KTV Dock entry must open the KTV module')
        assert.ok((await page.locator('#ktv-view').innerText()).includes('KTV 曲库'),'KTV page must show an honest module status')
        await page.screenshot({path:`${output}/${viewport.name}-ktv.png`,fullPage:true})
      }
      if (target.name === 'cloud') {
        assert.equal(await page.locator('#cloud-webdav-panel:visible').count(),0,'Advanced WebDAV form must be collapsed by default')
        await page.screenshot({path:`${output}/${viewport.name}-cloud-default.png`,fullPage:true})
        await page.locator('#cloud-webdav-toggle').click()
        assert.equal(await page.locator('#cloud-webdav-panel:visible').count(),1,'Advanced WebDAV form must open on demand')
        await page.screenshot({path:`${output}/${viewport.name}-cloud-advanced.png`,fullPage:true})
        await page.locator('#cloud-webdav-toggle').click()
        assert.equal(await page.locator('#cloud-webdav-panel:visible').count(),0,'Advanced WebDAV form must collapse on demand')
      }
      if (target.name === 'vod') {
        assert.ok(await page.locator('#catalog-view').isVisible(),'VOD Dock entry must open the movie catalog')
        assert.equal(await page.locator('#catalog-title').innerText(),'影视点播','VOD Dock entry must select the all-movies catalog')
        const catalog = page.locator('#catalog-content')
        await catalog.waitFor({ state: 'visible' })
        const text = await catalog.innerText()
        assert.ok(!text.includes('${renderSourceHealthPanel()}'), 'VOD source-health template expression leaked into the page')
        assert.equal(await page.locator('#catalog-view h2:visible').count(), 1, 'VOD page must have exactly one visible H2 title')
        assert.equal(await page.locator('#catalog-view h1:visible').count(), 0, 'VOD page must not add a second top-level H1')
        const actionButtons = await catalog.locator('.vod-source-toolbar [data-vod-open-import]').count()
        assert.equal(actionButtons, 1, 'VOD toolbar must expose one add-source entry')
        await catalog.locator('.vod-source-toolbar [data-vod-open-import]').click()
        await catalog.locator('.vod-import-panel').waitFor({state:'visible',timeout:2000})
        assert.equal(await catalog.locator('.vod-import-panel [data-vod-open-file]').count(),1,'Source dialog must expose exactly one file selection entry')
        assert.equal(await catalog.locator('.vod-import-panel footer button').count(),2,'Source dialog footer must contain only QR transfer and save actions')
        const sourcePanel=await catalog.locator('.vod-import-panel').evaluate(el=>({background:getComputedStyle(el).backgroundColor,overflowX:getComputedStyle(el).overflowX,overflowY:getComputedStyle(el).overflowY}))
        assert.ok(sourcePanel.background.includes('rgb'),'Sea-mist-white source dialog must have a resolved light background')
        await page.screenshot({path:`${output}/${viewport.name}-vod-source-dialog.png`,fullPage:true})
        await catalog.locator('[data-vod-close-import]').click()
        assert.equal(await catalog.locator('.vod-empty-guide [data-vod-open-import],.vod-empty-guide [data-vod-open-qr]').count(), 0, 'VOD empty guide must not duplicate import/QR actions')
        const searchBox = await catalog.locator('.vod-search-box').boundingBox()
        const sourceBox = await catalog.locator('.vod-source-switch-wrap').boundingBox()
        if (searchBox && sourceBox && viewport.width >= 900) assert.ok(searchBox.x + searchBox.width <= sourceBox.x + 1, 'VOD search and source selector overlap')
        await page.waitForTimeout(500)
         assert.equal(await catalog.locator('.daily-catalog-wall').count(),0,'The unplayable static poster wall must be retired')
         assert.equal(await catalog.locator('.daily-catalog-card').count(),0,'Static metadata posters must not be presented as playable content')
         assert.equal(await catalog.locator('.vod-empty-guide').count(),0,'Default VOD entry must not be blocked by a large empty-state panel')
         assert.equal(await catalog.locator('[data-vod-source-switch] option[value="backup"]').count(),0,'The viewer must not need to manually enable a backup-only mode')
         assert.equal(await catalog.locator('[data-vod-source-health]').count(),0,'Engineering source grades must stay out of the viewer page')
         assert.equal(await catalog.locator('.vod-category-menu [data-vod-group]').count(),0,'Raw CMS categories must not be exposed as a second viewer-facing category row')
         assert.deepEqual(await page.locator('.catalog-subnav [data-catalog-subcategory]').allTextContents(),['精选','电影','电视剧','综艺','动漫','短剧'],'VOD browsing must use only the six approved top-level categories')
         await catalog.locator('.vod-card').first().waitFor({state:'visible',timeout:10000})
         assert.equal(await catalog.locator('.vod-verification-label').count(),0,'Viewer poster cards must not expose internal source grades')
         assert.equal(await catalog.locator('.vod-card .vod-poster img').count(),await catalog.locator('.vod-card').count(),'Every visible poster card must use a real CMS poster image')
         assert.equal(await catalog.locator('.vod-fallback').count(),0,'The poster wall must not invent fallback artwork')
        const title = catalog.locator('.vod-card-title').first()
        if (await title.count()) assert.equal(await title.evaluate(el => getComputedStyle(el).whiteSpace), 'nowrap', 'Poster title must remain one line')
        for (const category of ['短剧', '电视剧']) {
          await page.locator(`[data-catalog-subcategory="${category}"]`).click()
          await page.waitForTimeout(180)
          await page.screenshot({ path: `${output}/${viewport.name}-${category}.png`, fullPage: true })
        }
        // Restore the all-movies view so the primary screenshot documents the default real-source poster wall.
        await page.locator('[data-catalog-subcategory="精选"]').click()
        await page.waitForTimeout(350)
        assert.ok(await catalog.locator('.vod-card').count()>0,'Returning to all movies must restore the selected B-grade backup results')
        await page.screenshot({path:`${output}/${viewport.name}-vod.png`,fullPage:true})
        await page.locator('.vod-card').first().click()
        await page.locator('.vod-detail-overlay').waitFor({state:'visible',timeout:3000})
        assert.ok((await page.locator('.vod-detail-panel').innerText()).includes('这是一段自动化验收简介'),'VOD detail must show source-provided synopsis')
        assert.ok((await page.locator('.vod-detail-cast').innerText()).includes('验收演员'),'VOD detail must show source-provided cast with avatar fallback')
        assert.ok(await page.locator('.vod-detail-cast img').count()>0,'VOD detail must use a real source-provided actor image when available')
        assert.ok((await page.locator('.vod-detail-backdrop-image').getAttribute('src')).endsWith('backdrop.svg'),'VOD detail must prefer a wide still over a poster when the source provides one')
        assert.equal(await page.locator('.vod-detail-route-track').evaluate(el=>getComputedStyle(el).flexDirection),'row','VOD sources must be arranged in a horizontal selectable rail')
        await page.screenshot({path:`${output}/${viewport.name}-vod-detail.png`,fullPage:true})
        await page.evaluate(()=>window.addEventListener('vela:play-vod',event=>{window.__velaPlayVodEvent=event.detail},{once:true}))
        await page.locator('.vod-detail-play').click()
        await page.waitForFunction(()=>Boolean(window.__velaPlayVodEvent),null,{timeout:3000})
        const playDetail=await page.evaluate(()=>window.__velaPlayVodEvent)
        const eligibleBrowseIds=['360','modu','ruyi','360cms','ck','mdzy']
        const expectedFixtureRoutes=eligibleBrowseIds.map(id=>'https://media.fixture.test/'+id+'.m3u8').sort()
        assert.deepEqual([...new Set(playDetail.routes||[])].sort(),expectedFixtureRoutes,'VOD detail play event must include exactly the fixture routes allowed by the current catalogue')
        assert.ok(await page.locator('#player-overlay').isVisible(),'The detail primary Play action must enter the unified player')
        assert.ok((await page.locator('#playing-name').innerText()).includes('VELA 自动化验收影片'),'VOD detail must start the selected title')
         const loadingState=await page.evaluate(()=>({message:document.querySelector('#player-message')?.textContent||'',display:getComputedStyle(document.querySelector('#player-message')).display,playerMode:document.documentElement.classList.contains('playback-vod'),status:document.querySelector('#live-playback-dock .live-status')?.textContent||''}))
         console.log('VOD_LOADING_STATE '+JSON.stringify(loadingState))
         await page.screenshot({path:`${output}/${viewport.name}-vod-playback-loading-state.png`,fullPage:true})
         assert.ok(loadingState.playerMode&&loadingState.display!=='none'&&/等待首帧|手动启动播放|暂未允许播放|请按播放键/.test(loadingState.message),'VOD must show first-frame loading or an actionable browser autoplay prompt: '+JSON.stringify(loadingState))
         assert.ok(/连接中|等待操作/.test(loadingState.status),'VOD must not claim playback before the first frame: '+JSON.stringify(loadingState))
        const vodDock=await page.locator('#floating-dock').evaluate(el=>getComputedStyle(el).display)
        assert.equal(vodDock,'none','The main Dock must also be hidden during VOD playback')
        await page.screenshot({path:`${output}/${viewport.name}-vod-playback.png`,fullPage:true})
         const dispatchBrowserMediaError=()=>{const video=document.querySelector('#video');Object.defineProperty(video,'error',{configurable:true,value:{code:2,message:'Network access blocked'}});if(typeof video.onerror==='function')video.onerror()}
         await page.waitForFunction(()=>typeof document.querySelector('#video')?.onerror==='function',null,{timeout:5000})
         await page.evaluate(()=>{window.__velaFirstVideoErrorHandler=document.querySelector('#video').onerror})
         await page.evaluate(()=>{window.__velaRouteFailureDebug=null})
         await page.evaluate(dispatchBrowserMediaError)
         await page.waitForTimeout(180)
         const firstFailureState=await page.evaluate(()=>({errorCode:document.querySelector('#video')?.error?.code,handler:String(document.querySelector('#video')?.onerror),routeSummary:document.querySelector('#route-summary')?.textContent,playerMessage:document.querySelector('#player-message')?.textContent,playbackStatus:document.querySelector('#live-playback-dock .live-status')?.textContent,autoRoute:localStorage.getItem('vela-auto-route'),recovery:window.__velaRouteFailureDebug||null}))
         console.log('VOD_FIRST_FAILURE_STATE '+JSON.stringify(firstFailureState))
         const firstFailedRoute=firstFailureState.recovery?.failedRoute
         assert.ok(firstFailedRoute,'The first VOD failure must identify the failed route')
         const availableFixtureRoutes=firstFailureState.recovery?.currentRoutes||[]
         if(firstFailureState.recovery?.result?.advance===true&&availableFixtureRoutes.length>1){
           const attemptedRoutes=[firstFailedRoute]
           for(let nextIndex=1;nextIndex<availableFixtureRoutes.length;nextIndex++){
             const failedRoute=attemptedRoutes[attemptedRoutes.length-1]
             await page.waitForFunction(route=>window.__velaPlaybackDebug?.url&&window.__velaPlaybackDebug.url!==route,failedRoute,{timeout:5000})
             await page.waitForFunction(()=>document.querySelector('#video')?.onerror&&document.querySelector('#video').onerror!==window.__velaFirstVideoErrorHandler,null,{timeout:5000})
             const nextRoute=await page.evaluate(()=>window.__velaPlaybackDebug?.url)
             assert.ok(nextRoute&&!attemptedRoutes.includes(nextRoute),'Automatic failover must advance to a new route without retry loops')
             attemptedRoutes.push(nextRoute)
             assert.match(await page.locator('#route-summary').innerText(),new RegExp('线路 '+(nextIndex+1)+'/'),'The compact route selector must show the actual next line number')
             await page.evaluate(()=>{window.__velaFirstVideoErrorHandler=document.querySelector('#video').onerror})
             await page.evaluate(dispatchBrowserMediaError)
           }
           await page.locator('#player-message.is-error').waitFor({state:'visible',timeout:5000})
           assert.equal(new Set(attemptedRoutes).size,availableFixtureRoutes.length,'Every available VOD route must be attempted at most once before the final error')
           assert.equal(await page.evaluate(()=>window.__velaPlaybackDebug?.url),attemptedRoutes[attemptedRoutes.length-1],'The final failed route must remain selected after all backups are exhausted')
         }else{
           await page.waitForTimeout(300)
           assert.equal(await page.evaluate(()=>window.__velaPlaybackDebug?.url),firstFailedRoute,'A manually selected route or single-source catalogue must not invent another route')
           assert.ok(firstFailureState.recovery?.result?.reason==='manual-route-has-priority'||availableFixtureRoutes.length===1,'No automatic failover is expected only for an explicit manual route selection or a single-source catalogue')
         }
         assert.ok((await page.locator('#player-message').innerText()).includes('不能据此判定源已失效'),'Browser cross-origin media errors must not be treated as proof that the source is dead')
         assert.ok((await page.locator('#live-playback-dock .live-status').innerText()).includes('暂不可播放'),'VOD must not keep a false playing status after every route fails')
          assert.ok(await page.locator('#retry-playback').isVisible()&&await page.locator('#back-to-vod-detail').isVisible(),'VOD failure must offer retry and return-to-detail actions')
          await page.screenshot({path:`${output}/${viewport.name}-vod-playback-failure.png`,fullPage:true})
        await page.mouse.move(viewport.width/2,viewport.height/2)
        await page.locator('#live-home-button').click()
        await page.locator('#player-overlay').waitFor({state:'hidden',timeout:3000})
        assert.ok(await page.locator('#home-view').isVisible(),'Live playback home action must return to the home page')
      }
      if(target.name!=='vod')await page.screenshot({ path: `${output}/${viewport.name}-${target.name}.png`, fullPage: true })
    }
    // More / extension is intentionally secondary; capture its real page container without changing application data.
    await page.locator('#more-view').evaluate(el => { el.hidden = false; el.style.display = 'block' })
    await page.screenshot({ path: `${output}/${viewport.name}-more.png`, fullPage: true })
    await page.locator('#more-view').evaluate(el => { el.hidden = true; el.style.display = '' })
    const bodyText = await page.locator('body').innerText()
    assert.ok(!bodyText.includes('${renderSourceHealthPanel()}'), 'Template expression leaked into rendered document')
    assert.equal(consoleErrors.length, 0, `Browser console errors: ${consoleErrors.join(' | ')}`)
    await page.close()
  }
} finally {
  await browser.close()
  if (server) server.kill()
}
console.log(`VELA UI audit passed. Screenshots saved under ${output}`)
