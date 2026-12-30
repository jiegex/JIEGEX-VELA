import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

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
const browser = await chromium.launch({ headless: true })
const viewports = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '390x844', width: 390, height: 844 },
]
const pages = [
  { name: 'home', nav: null },
  { name: 'live', nav: '电视直播' },
  { name: 'vod', nav: '影视点播' },
  { name: 'shortdrama', nav: '短剧' },
  { name: 'youtube', nav: 'YouTube' },
  { name: 'cloud', nav: '云盘' },
  { name: 'ktv', nav: 'KTV' },
]
const failures = []
try {
  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 })
    const pageErrors = []
    page.on('pageerror', error => {const detail=error.stack||error.message;pageErrors.push(detail);console.error('UI_GATE_PAGEERROR '+detail)})
    
    await page.addInitScript(() => {localStorage.setItem('vela-playback-history', JSON.stringify([{kind:'live',title:'CCTV-1',url:'https://history.fixture.test/live.m3u',updatedAt:Date.now()}]));window.addEventListener('vela:play-vod',event=>{window.__velaPlayVodEvent=event.detail})})
    await page.route('https://**/*', route => route.abort())
    await page.route('https://live.fanmingming.com/tv/**', route => route.continue())
    await page.route('https://media.fixture.test/*.m3u8',route=>route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:'#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:60\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:60.0,\nsegment.ts\n'}))
    await page.route('https://media.fixture.test/*.ts',route=>new Promise(()=>{}))
    await page.route(/^http:\/\/(?!127\.0\.0\.1(?::4173)?(?:\/|$)).*/, route => route.abort())
    const cmsFixture={class:[{type_id:'1',type_name:'电影'}],list:[{vod_id:'vela-fixture-1',vod_name:'VELA 自动化验收影片',vod_year:'2026',vod_pic:'https://poster.fixture.test/poster.svg',vod_pic_slide:'https://poster.fixture.test/backdrop.svg',vod_actor_pic:'https://poster.fixture.test/actor.svg',vod_content:'这是一段自动化验收简介。',vod_director:'验收导演',vod_actor:'验收演员',vod_play_url:'第一集$https://media.fixture.test/demo.m3u8'}]}
    await page.route('http://127.0.0.1:4173/vod-source/**',route=>{const id=new URL(route.request().url()).pathname.split('/').pop();const payload=JSON.parse(JSON.stringify(cmsFixture));payload.list[0].vod_play_url='第一集$https://media.fixture.test/'+id+'.m3u8';return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)})})
    const liveFixture='#EXTM3U\n'+[['CCTV-1','央视频道','CCTV1'],['CCTV-2','央视频道','CCTV2'],['CCTV-3','央视频道','CCTV3'],['CCTV-4','央视频道','CCTV4'],['CCTV-5','央视频道','CCTV5'],['CCTV-5+','央视频道','CCTV5PLUS'],...Array.from({length:12},(_,i)=>['CCTV-'+(i+6),'央视频道','CCTV'+(i+6)]),['河南卫视','卫视频道','HNTV'],['湖南卫视','卫视频道','HNTV2'],['CGTN','国际频道','CGTN'],['CCTV-5','体育频道','CCTV5SPORT'],['英超赛事直播','赛事直播','EPL']].map(([name,group,id])=>'#EXTINF:-1 tvg-id="'+id+'" tvg-name="'+name+'" tvg-logo="" group-title="'+group+'",'+name+'\nhttps://media.fixture.test/'+id.toLowerCase()+'.m3u8').join('\n')+'\n'
    let sportsFixture='#EXTM3U\n#EXTINF:-1 group-title="赛事",英超赛事直播\nhttps://media.fixture.test/sports.m3u8\n#EXTINF:-1 group-title="体育频道",NBA赛事直播\nhttps://media.fixture.test/nba.m3u8\n#EXTINF:-1 tvg-id="CCTV1" tvg-name="CCTV-1" group-title="央视频道",CCTV-1\nhttps://media.fixture.test/live-backup.m3u8\n'
    await page.route('https://velatv.jiegex.workers.dev/live.m3u*',route=>{console.log('LIVE_FIXTURE_ROUTE',{channels:(liveFixture.match(/#EXTINF:/g)||[]).length,bytes:liveFixture.length});return route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:liveFixture})})
    await page.route('https://velatv.jiegex.workers.dev/sports.m3u*',route=>route.fulfill({status:200,contentType:'application/vnd.apple.mpegurl',headers:{'access-control-allow-origin':'*'},body:sportsFixture}))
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
    assert.deepEqual(dockLabels,['电视直播','影视点播','戏曲','YouTube','KTV'],'Primary Dock must expose the five approved destinations')
    assert.equal(await page.locator('#floating-dock button').count(),5,'Home Dock must contain exactly five destinations')
    assert.equal(await page.locator('.floating-dock [data-home-page="云盘"]').count(),0,'Cloud storage must not be a Dock destination')
    assert.equal(await page.locator('[data-catalog-subcategory="电影解说"]').count(),1,'Film explainers must be a VOD subcategory')
    await page.screenshot({ path: `${output}/${viewport.name}-home.png`, fullPage: true })
    await page.locator('#home-settings').click()
    assert.ok(await page.locator('#more-view').isVisible(), 'Settings icon must open the settings hub')
    assert.equal(await page.locator('#more-view h2').innerText(),'设置','Top-right settings entry must be named 设置')
    assert.equal(await page.locator('#more-view .settings-hub-title').filter({hasText:'我的资源'}).count(),1,'Settings must contain a 我的资源 section')
    assert.equal(await page.locator('#more-view [data-home-page="云盘"]').count(),1,'Cloud must be a direct child of Settings → 我的资源')
    await page.locator('.floating-dock [data-home-page="戏曲"]').click()
    await page.locator('.opera-card-title').first().waitFor({state:'visible',timeout:4000})
    assert.ok(await page.locator('#opera-view').isVisible(),'Opera Dock must open the independent Guocui stage')
    assert.equal(await page.locator('#opera-view h1').innerText(),'国粹戏台','Opera page must have its approved title')
    assert.deepEqual(await page.locator('.opera-card-title').allTextContents(),['秦腔','蒲剧'],'First-screen opera cards must be the two approved genres')
    assert.equal(await page.locator('.opera-stage-list li').count(),8,'Each opera card must show four validation stages')
    assert.equal(await page.locator('.opera-play').count(),0,'Unverified opera records must not expose empty play buttons')
    assert.equal(await page.locator('#opera-view img').count(),0,'Opera cards must not invent poster artwork')
    assert.equal(await page.locator('.opera-card-status').allTextContents(),['资源验证中','资源验证中'],'Missing rights and playback evidence must remain gated')
    assert.equal(await page.locator('.opera-assist button').count(),2,'Opera page must expose exactly two low-priority auxiliary entries')
    await page.screenshot({path:`${output}/${viewport.name}-opera.png`,fullPage:true})
    await page.reload({waitUntil:'domcontentloaded'})
    await page.waitForTimeout(300)
    await page.locator('#home-settings').click()
    assert.ok(await page.locator('#more-view').isVisible(),'Settings must remain reachable after the opera page')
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
    await page.locator('#global-search-results').waitFor({state:'visible',timeout:5000})
    await page.waitForTimeout(450)
    assert.equal(await page.locator('.global-search-error').count(),0,'Global search must not show a caught VOD runtime exception')
    assert.ok(!(await page.locator('#global-search-results').innerText()).includes('影视搜索暂时失败'),'Global search must complete without a VOD search failure message')
    assert.equal(pageErrors.length,0,'Global search must not raise uncaught browser exceptions: '+pageErrors.join(' | '))
    assert.ok(await page.locator('#catalog-view').isVisible(), 'Global search must open VOD search')
    assert.equal(await page.locator('#catalog-content [data-vod-search]').inputValue(), 'VELA', 'Global search query must transfer to VOD search')
    await page.reload({waitUntil:'domcontentloaded'})
    await page.waitForTimeout(300)
    for (const target of pages.slice(1)) {
      if(target.name==='cloud'){
        await page.locator('#home-settings').evaluate(el=>el.click())
        await page.locator('#more-view [data-home-page="云盘"]').evaluate(el=>el.click())
      }
      else if(target.name==='shortdrama'){
        await page.locator('.floating-dock [data-home-page="影视点播"]').evaluate(el=>el.click())
        await page.locator('[data-catalog-subcategory="短剧"]').click()
      }
      else await page.locator(`.floating-dock [data-home-page="${target.nav}"]`).evaluate(el=>el.click())
      await page.waitForTimeout(350)
      assert.equal(await page.locator('#home-resume-shelf:visible').count(), 0, 'Recent viewing shelf must not leak onto secondary pages')
      const unnamedButtons=await page.locator('button:visible').evaluateAll(nodes=>nodes.filter(el=>!(el.getAttribute('aria-label')||el.getAttribute('title')||el.innerText||'').trim()).map(el=>el.outerHTML.slice(0,180)))
      assert.deepEqual(unnamedButtons, [], `Visible buttons must have text or an accessible name: ${unnamedButtons.join(' | ')}`)
      const visibleHidden=await page.locator('#app [hidden]').evaluateAll(nodes=>nodes.filter(el=>getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden').map(el=>el.outerHTML.slice(0,180)))
      assert.deepEqual(visibleHidden,[],'Elements carrying the hidden attribute must not remain visible')
      if (target.name === 'live') {
        await page.locator('#player-overlay').waitFor({state:'visible',timeout:8000})
        await page.locator('html').evaluate(el=>el.classList.remove('player-chrome-hidden'))
        await page.locator('#playback-settings-button').evaluate(el=>el.click())
        assert.ok(await page.locator('#playback-settings-panel').isVisible(),'Playback settings panel must open from the player')
        assert.deepEqual(await page.locator('#playback-aspect-mode option').allTextContents(),['原始比例','适应屏幕','铺满屏幕','拉伸画面'],'All four aspect-ratio modes must be available')
        assert.equal(await page.locator('#playback-decoder-mode').inputValue(),'auto','Browser decoder mode must remain automatic')
        assert.equal(await page.locator('#playback-decoder-mode option[value="hardware"]').isDisabled(),true,'Browser UI must not falsely claim hardware decoder control')
        await page.locator('#playback-aspect-mode').selectOption('fill')
        assert.equal(await page.locator('#video').getAttribute('data-aspect-ratio'),'fill','Aspect ratio selection must apply to the active video element')
        await page.locator('#playback-aspect-mode').press('Escape')
        assert.equal(await page.locator('#playback-settings-panel').isVisible(),false,'Escape / remote Back must close playback settings')

        assert.equal(await page.locator('#live-dock-channel').innerText(),'CCTV-1','Remembered live channel should auto-resume')
        assert.equal(await page.locator('#live-guide').isVisible(),false,'Auto-start must settle into immersive playback with the guide tucked away')
        const playerBox=await page.locator('#player-overlay .player-window').boundingBox()
        assert.ok(playerBox&&playerBox.width>=viewport.width-1&&playerBox.height>=viewport.height-1,'Live player must cover the full viewport')
        if(await page.locator('#live-guide').isVisible()){
          await page.locator('#choose-other-channel').click()
          await page.locator('#live-guide').waitFor({state:'hidden',timeout:2000});assert.equal(await page.locator('#live-hotzone').evaluate(el=>el.tabIndex),0,'Collapsed card must restore the hotzone tab stop')
        }
        await page.mouse.move(0,Math.floor(viewport.height/2))
        await page.waitForTimeout(120)
        assert.ok(await page.locator('#live-guide').isVisible(),'Moving to the left edge must reveal the live guide over playback')
        assert.ok(await page.locator('html').evaluate(el=>el.classList.contains('live-guide-over-player')),'Live guide must enter the playback overlay layer')
        await page.mouse.move(viewport.width-12,viewport.height-12)
        await page.waitForTimeout(120)
        const dockState=await page.locator('#live-playback-dock').evaluate(el=>({hidden:el.hidden,parent:el.parentElement.id,zIndex:getComputedStyle(el).zIndex,display:getComputedStyle(el).display,opacity:getComputedStyle(el).opacity,rect:(()=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()}))
        const panelStyle=await page.locator('#live-guide').evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el),svg=el.querySelector('.vela-live-card-bg');return {x:r.x,y:r.y,width:r.width,height:r.height,overflow:s.overflow,border:s.borderTopWidth,background:s.backgroundColor,svgOverflow:svg?getComputedStyle(svg).overflow:'missing',viewBox:svg?.getAttribute('viewBox')}});assert.equal(panelStyle.width,viewport.width<=430?viewport.width*.94:396,'Live card width must follow the 396px desktop contract and compact mobile fit: '+JSON.stringify(panelStyle));assert.equal(panelStyle.height,viewport.width<=430?panelStyle.height:460,'Desktop live card height must be 460px');assert.equal(panelStyle.overflow,'visible','Outer live card must not clip the crescent bloom');assert.equal(panelStyle.svgOverflow,'visible','SVG overflow must remain visible');assert.equal(panelStyle.viewBox,'0 0 396 460','Live card SVG must use the 396x460 viewBox');assert.equal(panelStyle.border,'0px','The clean live card must not retain a rectangular outer border')
        assert.deepEqual((await page.locator('#group-list .group-button').allTextContents()).map(value=>value.replace(/\s+\d+$/,'').trim()),['央视频道','卫视频道','国际频道','体育频道','赛事直播'],'The TV live drawer must show all five approved categories')
        assert.equal(await page.locator('.live-guide-brand img').count(),0,'The live drawer must not repeat the VELA wordmark beside the channel list')
        assert.equal(await page.locator('#live-updated').evaluate(el=>getComputedStyle(el).display),'none','The TV live guide must hide update metadata')
        const livePanel=await page.locator('#live-guide').boundingBox(),liveSide=await page.locator('#live-sidebar').boundingBox(),liveHeader=await page.locator('.vela-live-card-header').boundingBox(),liveCols=await page.locator('.vela-live-card-cols').evaluate(el=>getComputedStyle(el).gridTemplateColumns);if(viewport.width>=900){assert.ok(livePanel&&livePanel.x===40&&livePanel.y===320&&livePanel.width===396&&livePanel.height===460,'Desktop V2 live card geometry must be x40/y320/396x460: '+JSON.stringify({livePanel,viewport}));assert.ok(liveSide&&liveSide.width===148&&liveHeader&&liveHeader.height===44&&liveCols.replace(/\\s+/g,' ').trim()==='148px 248px','V2 live card must retain 148px/248px columns and a 44px title bar: '+JSON.stringify({liveSide,liveHeader,liveCols}))}
        assert.equal(await page.locator('.channel-card .route-count').count(),0,'TV channel cards must not expose engineering source-count badges')
        await page.waitForFunction(()=>{const names=[...document.querySelectorAll('#channel-grid .channel-card .channel-play b')].map(el=>el.textContent.trim());return names.length>=17&&names.includes('CCTV-5')&&names.includes('CCTV-5+')&&names.includes('CCTV-17')&&names.filter(name=>/^CCTV-1$/i.test(name)).length===1},null,{timeout:12000})
        await page.waitForFunction(()=>['CCTV-1','CCTV-2','CCTV-3','CCTV-4','CCTV-5','CCTV-5+'].every(name=>{const row=[...document.querySelectorAll('#channel-grid .channel-card')].find(card=>card.querySelector('.channel-play b')?.textContent.trim()===name);const img=row?.querySelector('.channel-logo img');return !!img&&img.complete&&img.naturalWidth>0&&row.querySelector('.channel-logo')?.classList.contains('has-logo')}),null,{timeout:15000})
        const cctvLogos=await page.locator('#channel-grid .channel-card').evaluateAll(rows=>rows.filter(row=>/^CCTV-(?:[1-5]|5\+)$/i.test(row.querySelector('.channel-play b')?.textContent.trim()||'')).map(row=>{const img=row.querySelector('.channel-logo img');return {name:row.querySelector('.channel-play b')?.textContent.trim(),src:img?.currentSrc||'',naturalWidth:img?.naturalWidth||0,naturalHeight:img?.naturalHeight||0,loaded:row.querySelector('.channel-logo')?.classList.contains('has-logo')||false}}))
        assert.ok(cctvLogos.length>=6&&cctvLogos.every(item=>item.loaded&&item.naturalWidth>0&&item.naturalHeight>0&&item.src.includes('live.fanmingming.com/tv/')),'CCTV-1 through CCTV-5+ must display genuine loaded station logo files, not placeholders: '+JSON.stringify(cctvLogos))

        const gridStyle=await page.locator('#channel-grid').evaluate(el=>{const s=getComputedStyle(el),cards=[...el.querySelectorAll('.channel-card')],names=cards.map(card=>card.querySelector('.channel-play b')?.textContent.trim()||''),bounds=el.getBoundingClientRect(),visibleRows=cards.filter(card=>{const r=card.getBoundingClientRect();return r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1}).length;return {columns:s.gridTemplateColumns.split(' ').length,clientHeight:el.clientHeight,scrollHeight:el.scrollHeight,rowCount:cards.length,visibleRows,firstSix:names.slice(0,6),cctv1Count:names.filter(name=>/^CCTV-1$/i.test(name)).length,cctv17Present:names.includes('CCTV-17'),includesCctv3:names.includes('CCTV-3'),includesCctv5:names.includes('CCTV-5'),includesCctv5Plus:names.includes('CCTV-5+'),overflow:s.overflowY,scrollbar:s.scrollbarWidth}})
        assert.ok(gridStyle.columns===1&&gridStyle.rowCount>=17&&gridStyle.visibleRows>=5&&JSON.stringify(gridStyle.firstSix)===JSON.stringify(['CCTV-1','CCTV-2','CCTV-3','CCTV-4','CCTV-5','CCTV-5+']),'Real feed must preserve a single column, five or six visible rows, and the CCTV-1 through CCTV-5+ sequence: '+JSON.stringify(gridStyle))
        const rowGeometry=await page.locator('#channel-grid .channel-card').first().evaluate(el=>({card:el.getBoundingClientRect().width,button:el.querySelector('.channel-play').getBoundingClientRect().width,label:el.querySelector('.channel-play b').getBoundingClientRect().width,logo:el.querySelector('.channel-logo').getBoundingClientRect().width}))
        assert.ok(rowGeometry.card<=224&&rowGeometry.button<=200&&rowGeometry.label>50,'V2 channel rows must fit the 248px channel rail without a blank trailing slab: '+JSON.stringify({rowGeometry,livePanel}))
        const bottomRowState=await page.locator('#channel-grid').evaluate(el=>{const r=el.getBoundingClientRect(),rows=[...el.querySelectorAll('.channel-card')].map(card=>card.getBoundingClientRect()).filter(card=>card.top<r.bottom&&card.bottom>r.top);const last=rows.at(-1);return {lastRowFullyVisible:!!last&&last.bottom<=r.bottom+1,scrollable:el.scrollHeight>el.clientHeight,hiddenScrollbar:getComputedStyle(el).scrollbarWidth==='none'}})
        assert.ok(bottomRowState.lastRowFullyVisible&&bottomRowState.scrollable&&bottomRowState.hiddenScrollbar,'Channel list must end on a complete row and continue scrolling internally without a visible scrollbar: '+JSON.stringify(bottomRowState))
        assert.equal(await page.locator('.live-guide-edge').count(),0,'The live guide must not leave a decorative edge that can protrude into fullscreen playback')
        const dockStyle=await page.locator('#live-playback-dock').evaluate(el=>({border:getComputedStyle(el).borderTopWidth,font:getComputedStyle(el).fontFamily}))
        assert.equal(dockStyle.border,'1px','The floating playback Dock must use the shared light outline')
        assert.ok(dockStyle.font.includes('Noto Sans SC')&&dockStyle.font.includes('Microsoft YaHei UI'),'The playback dock must share the approved font stack')
        const channelNameStyle=await page.locator('.channel-play b').first().evaluate(el=>({writingMode:getComputedStyle(el).writingMode,whiteSpace:getComputedStyle(el).whiteSpace,overflow:getComputedStyle(el).overflow,textOverflow:getComputedStyle(el).textOverflow,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,maxWidth:el.getBoundingClientRect().width}))
        assert.ok(channelNameStyle.writingMode==='horizontal-tb'&&channelNameStyle.whiteSpace==='nowrap'&&channelNameStyle.overflow==='hidden'&&channelNameStyle.textOverflow==='ellipsis'&&channelNameStyle.maxWidth>50,'V2 channel names must stay on one line with ellipsis and no overflow: '+JSON.stringify(channelNameStyle))
        const logoStyle=await page.locator('.channel-logo img').first().evaluate(el=>({fit:getComputedStyle(el).objectFit,width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height}));assert.ok(logoStyle.fit==='contain'&&logoStyle.width>0&&logoStyle.height>0,'Channel logos must remain fully visible without stretching')
        const guideSurface=await page.locator('#live-guide').evaluate(el=>{const body=el.querySelector('.vela-live-card-body'),row=el.querySelector('.vela-live-channel-row'),logo=el.querySelector('.channel-logo'),active=el.querySelector('.vela-live-cat-active');return {background:getComputedStyle(el).backgroundColor,blur:getComputedStyle(body).backdropFilter,radius:getComputedStyle(el).borderTopLeftRadius,bodyClip:getComputedStyle(body).clipPath,rowRadius:row?getComputedStyle(row).borderTopLeftRadius:'missing',logoPadding:logo?getComputedStyle(logo).padding:'missing',hintCount:el.querySelectorAll('.live-guide-hint').length,favoriteCount:el.querySelectorAll('.favorite-toggle').length,activeBackground:active?getComputedStyle(active).backgroundImage:'missing',activeShadow:active?getComputedStyle(active).boxShadow:'missing'}});assert.ok(guideSurface.background==='rgba(0, 0, 0, 0)'&&guideSurface.radius==='0px'&&guideSurface.bodyClip.includes('velaCrescentClip'),'V2 must use transparent outer shell and clip only the card body to the crescent silhouette: '+JSON.stringify(guideSurface));assert.equal(guideSurface.blur,'blur(16px) saturate(1.12)');assert.equal(guideSurface.rowRadius,'14px');assert.equal(guideSurface.logoPadding,'4px');assert.equal(guideSurface.hintCount,0);assert.equal(guideSurface.favoriteCount,0);assert.ok(guideSurface.activeBackground.includes('linear-gradient')&&guideSurface.activeShadow.includes('inset 0px 1px'),'The active category must use the warm glass gradient and inset highlight: '+JSON.stringify(guideSurface))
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
        assert.ok(await page.locator('#route-options .route-chip').count()>=2,'The live test fixture must expose a real backup line')
        const alternateRoute=await page.evaluate(()=>{const debug=window.__velaPlaybackDebug||{},routes=debug.routes||[],index=routes.findIndex(route=>route!==debug.url);return {index,url:routes[index],hasBackup:routes.some(route=>route.includes('live-backup.m3u8'))}})
        assert.ok(alternateRoute.index>=0&&alternateRoute.hasBackup,'The live route list must expose a distinct backup URL')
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
        assert.equal(await page.locator('#route-options').evaluate(el=>el.hidden),true,'Back must close the route menu before leaving playback')
        assert.equal(await page.evaluate(()=>document.activeElement?.id),'route-summary','Back must restore focus to the route-menu trigger')
        assert.ok(dockState.parent==='app'&&Number(dockState.zIndex)>=10002&&await page.locator('#live-playback-dock').isVisible()&&dockState.opacity!=='0'&&dockState.rect.width>0&&dockState.rect.height>0,`Live playback Dock must be visible above the guide: ${JSON.stringify(dockState)}`)
        const hiddenPrimaryDock=await page.locator('#floating-dock').evaluate(el=>({display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility}))
        assert.ok(hiddenPrimaryDock.display==='none'||hiddenPrimaryDock.visibility==='hidden','The three-item primary Dock must be hidden by default during playback')
        if(await page.locator('#live-guide').isVisible())await page.locator('#choose-other-channel').click()
        for(let step=0;step<4;step++){await page.keyboard.press('ArrowDown');await page.waitForTimeout(100)}
        await page.waitForTimeout(520)
        assert.equal(await page.locator('#live-dock-channel').innerText(),'CCTV-5','Rapid channel navigation must commit only the final target after the 480ms debounce')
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
        await page.locator('.floating-dock [data-home-page="电视直播"]').evaluate(el=>el.click())
        await page.locator('#player-overlay').waitFor({state:'visible',timeout:8000})
        if(await page.locator('#live-guide').isVisible())await page.locator('#choose-other-channel').click()
        await page.locator('#live-home-button').click()
        await page.locator('#player-overlay').waitFor({state:'hidden',timeout:3000})
        await page.locator('#floating-dock').waitFor({state:'visible',timeout:2000})
        await page.locator('.floating-dock [data-home-page="影视点播"]').evaluate(el=>el.click())
        await assertPlayerExited('Switching to VOD')
        await page.locator('#home-settings').evaluate(el=>el.click())
        await page.locator('#more-view [data-home-page="云盘"]').evaluate(el=>el.click())
        await assertPlayerExited('Switching to cloud')
        await page.locator('.floating-dock [data-home-page="电视直播"]').evaluate(el=>el.click())
        await page.locator('#player-overlay').waitFor({state:'visible',timeout:8000})
        await page.locator('#live-home-button').click()
        await page.locator('#player-overlay').waitFor({state:'hidden',timeout:3000})
        const returnedDock=await page.locator('#live-playback-dock').evaluate(el=>({hidden:el.hidden,display:getComputedStyle(el).display}))
        assert.ok(returnedDock.hidden&&returnedDock.display==='none',`Live playback Dock must hide after returning home: ${JSON.stringify(returnedDock)}`)
        await page.locator(`[data-home-page="电视直播"]`).evaluate(el=>el.click())
        await page.locator('#player-overlay').waitFor({state:'visible',timeout:8000})
        await page.mouse.move(viewport.width-12,viewport.height-12)
        await page.waitForTimeout(120)
        assert.ok(await page.locator('#live-playback-dock').isVisible(),'Live playback Dock must return after re-entry')
        for(let back=0;back<6&&!(await page.locator('#player-overlay').evaluate(el=>el.hidden));back++){await page.keyboard.press('Escape');await page.waitForTimeout(100)}
        await page.locator('#player-overlay').waitFor({state:'hidden',timeout:3000})
        await page.locator('#floating-dock').waitFor({state:'visible',timeout:1000})
        const browseDock=await page.locator('#floating-dock').boundingBox()
        const browseDockState=await page.locator('#floating-dock').evaluate(el=>({hidden:el.hidden,display:getComputedStyle(el).display,visibility:getComputedStyle(el).visibility,opacity:getComputedStyle(el).opacity,htmlClasses:[...document.documentElement.classList],parentId:el.parentElement?.id,parentDisplay:getComputedStyle(el.parentElement).display}))
        assert.ok(browseDock&&await page.locator('#floating-dock').isVisible()&&browseDock.width<=Math.min(600,viewport.width-16),`The compact primary Dock must stay visible while browsing live channels: ${JSON.stringify({browseDock,visible:await page.locator('#floating-dock').isVisible(),browseDockState,viewport})}`)
        const browseGuide=await page.locator('#live-guide').boundingBox()
        if(viewport.width>=900)assert.ok(browseGuide&&browseGuide.width===396&&browseGuide.height===460,'Live browsing guide must preserve the fixed V2 card geometry independently of the navigation Dock: '+JSON.stringify({guide:browseGuide,dock:browseDock}))
        const browseDockOverflow=await page.locator('#floating-dock').evaluate(el=>el.scrollWidth>el.clientWidth)
        assert.equal(browseDockOverflow,false,'The live browsing Dock must not scroll horizontally')
        await page.locator('#live-hotzone').click({force:true});assert.equal(await page.locator('#live-hotzone').evaluate(el=>el.tabIndex),-1,'Expanded card must remove left hotzone from remote focus order');await page.locator('#channel-grid .channel-play').first().focus();assert.equal(await page.locator('#live-guide').isVisible(),true,'Focusing a channel must not close the expanded card');assert.equal(await page.evaluate(()=>document.activeElement?.closest('.vela-live-channel-row')?.matches(':focus-within')),true,'Remote focus must remain inside a channel row')
        await page.locator('#live-guide').waitFor({state:'visible',timeout:2000})
        if(viewport.width===1920&&viewport.height===1080)await page.screenshot({path:`${output}/1920x1080-live-card-v2-clean.png`,fullPage:true})
        await page.screenshot({path:`${output}/${viewport.name}-live-browse.png`,fullPage:true})
      }
      if (target.name === 'shortdrama') {
        await page.locator('#catalog-view').waitFor({state:'visible',timeout:5000})
        assert.equal(await page.locator('#catalog-title').innerText(),'短剧','Short drama VOD subcategory must open the short-drama catalog')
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
        assert.ok(await page.locator('#cloud-view').isVisible(),'Settings → 我的资源 → 云盘 must open the cloud page')
        assert.equal(await page.locator('#cloud-webdav-panel:visible').count(),0,'Advanced WebDAV form must be collapsed by default')
        await page.screenshot({path:`${output}/${viewport.name}-cloud-default.png`,fullPage:true})
        await page.locator('#cloud-add-mount').click({timeout:3000})
        assert.ok(await page.locator('#cloud-layout').isVisible(),'Adding a personal mount must reveal the connection layout before advanced controls are used')
        const toggleState=await page.locator('#cloud-webdav-toggle').evaluate(el=>{const r=el.getBoundingClientRect(),s=getComputedStyle(el),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {visible:!!(r.width&&r.height)&&s.visibility!=='hidden'&&s.display!=='none',ariaExpanded:el.getAttribute('aria-expanded'),topmost:hit===el||el.contains(hit)}})
        assert.ok(toggleState.visible&&toggleState.topmost&&toggleState.ariaExpanded==='false','WebDAV toggle must be visible, unobstructed and collapsed before click: '+JSON.stringify(toggleState))
        await page.locator('#cloud-webdav-toggle').click({timeout:3000})
        assert.equal(await page.locator('#cloud-webdav-panel:visible').count(),1,'Advanced WebDAV form must open on demand')
        assert.equal(await page.locator('#cloud-webdav-toggle').getAttribute('aria-expanded'),'true','WebDAV aria-expanded must track the open panel')
        await page.screenshot({path:`${output}/${viewport.name}-cloud-advanced.png`,fullPage:true})
        await page.locator('#cloud-webdav-toggle').click({timeout:3000})
        assert.equal(await page.locator('#cloud-webdav-panel:visible').count(),0,'Advanced WebDAV form must collapse on demand')
        assert.equal(await page.locator('#cloud-webdav-toggle').getAttribute('aria-expanded'),'false','WebDAV aria-expanded must track the collapsed panel')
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
        const sourcePanel=await catalog.locator('.vod-import-panel').evaluate(el=>{
          const rect=el.getBoundingClientRect(),style=getComputedStyle(el),fields=el.querySelector('.vod-import-fields').getBoundingClientRect()
          const controls=[...el.querySelectorAll('.vod-import-fields > label,.vod-import-fields > button')].filter(node=>getComputedStyle(node).display!=='none').map(node=>{const box=node.getBoundingClientRect();return {left:box.left,right:box.right,top:box.top,bottom:box.bottom}})
          return {background:style.backgroundColor,boxSizing:style.boxSizing,overflowX:style.overflowX,overflowY:style.overflowY,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,rect:{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom},fields:{left:fields.left,right:fields.right},controls}
        })
        assert.ok(sourcePanel.background.includes('rgb'),'Sea-mist-white source dialog must have a resolved light background')
        assert.equal(sourcePanel.boxSizing,'border-box','Source dialog dimensions must include padding and borders')
        assert.ok(sourcePanel.rect.left>=-1&&sourcePanel.rect.right<=viewport.width+1&&sourcePanel.rect.top>=-1&&sourcePanel.rect.bottom<=viewport.height+1,'Source dialog must stay inside the viewport: '+JSON.stringify(sourcePanel))
        assert.ok(sourcePanel.scrollWidth<=sourcePanel.clientWidth+1,'Source dialog must not show a redundant bottom horizontal scrollbar when its content fits: '+JSON.stringify(sourcePanel))
        assert.ok(sourcePanel.scrollHeight<=sourcePanel.clientHeight+1,'Source dialog must not show a redundant right vertical scrollbar when its content fits: '+JSON.stringify(sourcePanel))
        assert.ok(sourcePanel.fields.left>=sourcePanel.rect.left-1&&sourcePanel.fields.right<=sourcePanel.rect.right+1,'Source form must align within the dialog bounds: '+JSON.stringify(sourcePanel))
        assert.ok(sourcePanel.controls.every(control=>control.left>=sourcePanel.fields.left-1&&control.right<=sourcePanel.fields.right+1),'Source form controls must stay aligned within the form grid: '+JSON.stringify(sourcePanel))
        const relatedModalSizing=await page.locator('.vod-qr-panel').evaluate(el=>getComputedStyle(el).boxSizing)
        assert.equal(relatedModalSizing,'border-box','Related QR modal must use the same predictable box model')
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
         await catalog.locator('.vod-category-menu [data-vod-group]').first().waitFor({state:'visible',timeout:10000})
         await catalog.locator('.vod-category-menu [data-vod-group]').first().click()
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
        const fixtureRoutes=[...new Set(Array.isArray(playDetail.routes)?playDetail.routes:[])]
        assert.deepEqual(fixtureRoutes.slice().sort(),['https://media.fixture.test/360.m3u8','https://media.fixture.test/360cms.m3u8','https://media.fixture.test/ck.m3u8','https://media.fixture.test/mdzy.m3u8','https://media.fixture.test/modu.m3u8','https://media.fixture.test/ruyi.m3u8'].sort(),'VOD detail must expose exactly the six audited byte-readable routes and must not include hongniu.m3u8')
        for(const route of fixtureRoutes){
          const parsed=new URL(route)
          assert.equal(parsed.origin,'https://media.fixture.test','VOD playback routes must stay within the controlled fixture origin')
          assert.match(parsed.pathname,/^\/[a-z0-9-]+\.m3u8$/i,'VOD fixture routes must use a safe media path')
          assert.equal(parsed.username,'','VOD fixture routes must not embed usernames')
          assert.equal(parsed.password,'','VOD fixture routes must not embed passwords')
        }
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
    assert.equal(pageErrors.length, 0, `Browser console errors: ${pageErrors.join(' | ')}`)
    await page.close()
  }
} finally {
  await browser.close()
  if (server) server.kill()
}
console.log(`VELA UI audit passed. Screenshots saved under ${output}`)
