import test from 'node:test'
import assert from 'node:assert/strict'
import { BUILTIN_BROWSE_SOURCES, classifyBoard, classifyUzExtensions, combineSourceOptions, extractCmsCategories, extractCmsEpisodes, resolveCmsPoster, gradeVodSource, mergeDuplicateVodItems, parseM3u, renderSourceHealthPanel } from './vod-catalog.js'
import sourceCatalog from '../sources/vod.json' with { type: 'json' }
import excludedCatalog from '../sources/vod-excluded.json' with { type: 'json' }

test('CMS V10 categories are read from class and class_list',()=>{
  assert.deepEqual(extractCmsCategories({class:[{type_id:1,type_name:'电影'},{type_id:2,type_name:'短剧'}]}),[
    {id:'1',name:'电影'},{id:'2',name:'短剧'}
  ])
  assert.deepEqual(extractCmsCategories({data:{class_list:[{id:'7',name:'纪录片'}]}}),[
    {id:'7',name:'纪录片'}
  ])
})

test('CMS poster mapping falls back to the first valid original image field',()=>{
  assert.deepEqual(resolveCmsPoster({vod_pic:'',pic:'https://img.example/pic.jpg',poster:'https://img.example/poster.jpg'}),{url:'https://img.example/pic.jpg',field:'pic',originalSrc:'https://img.example/pic.jpg'})
  assert.deepEqual(resolveCmsPoster({vod_pic:'not a URL',pic:'https://img.example/pic.jpg'}),{url:'https://img.example/pic.jpg',field:'pic',originalSrc:'https://img.example/pic.jpg'})
  assert.deepEqual(resolveCmsPoster({vod_pic:'https://img.example/vod.jpg',pic:'https://img.example/pic.jpg'}),{url:'https://img.example/vod.jpg',field:'vod_pic',originalSrc:'https://img.example/vod.jpg'})
  assert.deepEqual(resolveCmsPoster({vod_pic_slide:'https://img.example/slide.jpg'}),{url:'https://img.example/slide.jpg',field:'vod_pic_slide',originalSrc:'https://img.example/slide.jpg'})
})

test('CMS V10 detail parsing yields real episode URLs only',()=>{
  const episodes=extractCmsEpisodes({list:[{vod_play_from:'主线$$$备用',vod_play_url:'第1集$https://media.example/a.m3u8#第2集$https://media.example/b.mp4$$$第1集$https://backup.example/a.m3u8'}]})
  assert.equal(episodes.length,3)
  assert.equal(episodes[0].url,'https://media.example/a.m3u8')
  assert.equal(episodes[2].name,'备用 · 第1集')
  assert.equal(extractCmsEpisodes({list:[{vod_name:'只有海报',vod_pic:'https://img.example/poster.jpg'}]}).length,0)
})

test('M3U groups are source-driven and every item has a direct route',()=>{
  const rows=parseM3u('#EXTM3U\n#EXTINF:-1 group-title="电影",测试电影\nhttps://media.example/movie.mp4\n#EXTINF:-1 group-title="短剧",测试短剧\nhttps://media.example/short.m3u8','本机源')
  assert.deepEqual([...new Set(rows.map(row=>row.group))],['电影','短剧'])
  assert.equal(rows[0].episodes[0].url,'https://media.example/movie.mp4')
})

test('source board classification follows real category metadata before source labels',()=>{
  assert.equal(classifyBoard('短剧源','电影'),'影视点播')
  assert.equal(classifyBoard('通用 CMS 源','短剧'),'短剧')
  assert.equal(classifyBoard('通用 M3U 源','赛事轮播'),'影视直播')
  assert.equal(classifyBoard('短剧源','全部内容'),'短剧')
  assert.equal(classifyBoard('标准 CMS 源'),'影视点播')
})

test('source health panel reports A/B/C/D without promoting byte reads to A',()=>{
  const html=renderSourceHealthPanel({
    probeEnvironment:{kind:'github-hosted-runner',region:'not-assumed',firstFrameTesting:'not-performed',networkIdentity:'not-collected'},
    publicCmsApis:[{name:'公开接口 C',api:'https://cms-c.example/api',categoryStatus:'readable',detailStatus:'readable',playbackUrlStatus:'present',mediaSampleStatus:'not-readable',firstFrameStatus:'not-tested',samplePlaybackStatus:'not-tested',samplePlaybackChecks:[{url:'https://media.example/dead.m3u8',httpStatus:404,verified:false}]}],
    providers:[{
      name:'东篱线路配置',configStatus:'reachable',candidateSites:4,categoryReadableSites:4,
      detailReadableSites:4,playbackUrlSites:4,mediaReadableSites:1,verifiedSites:0,
      samplePlaybackStatus:'not-tested',firstFrameStatus:'not-tested',
      candidatePool:[{
        name:'候选站点 B',api:'https://360zy.com/api.php/seaxml/vod/',status:'online',cookieFree:true,
        verificationStatus:'media-sample-readable',categoryStatus:'readable',detailStatus:'readable',
        playbackUrlStatus:'present',mediaSampleStatus:'byte-range-readable',
        samplePlaybackStatus:'not-tested',firstFrameStatus:'not-tested'
      }]
    }]
  })
  assert.match(html,/播放来源分级/)
  assert.match(html,/A 0 · B 1 · C 1 · D 0 · 死链样本 1/)
  assert.match(html,/B级备用候选/)
  assert.match(html,/C级异常隐藏/)
  assert.match(html,/真实首帧验证后上墙/)
  assert.doesNotMatch(html,/已确认可播放 1/)
})

test('source grading requires a real first frame for A and byte-readable evidence for B',()=>{
  assert.equal(gradeVodSource({firstFrameStatus:'verified',samplePlaybackStatus:'first-frame-verified'}),'A')
  assert.equal(gradeVodSource({mediaSampleStatus:'byte-range-readable',categoryStatus:'readable',detailStatus:'readable',playbackUrlStatus:'present'}),'B')
  assert.equal(gradeVodSource({configStatus:'unreachable',httpStatus:403}),'C')
  assert.equal(gradeVodSource({configStatus:'unreachable',httpStatus:404}),'D')
  assert.equal(gradeVodSource({requires_spider_jar:true}),'C')
})

test('cross-source duplicate titles merge routes while preserving year and episode identity',()=>{
  const merged=mergeDuplicateVodItems([
    {title:'测试电影（2024） 1080P',year:'2024',region:'中国大陆',imdb_id:'tt1234567',group:'电影',source:'来源 A',grade:'B',episodes:[{name:'主线 · 第1集',url:'https://a.example/ep1.m3u8'}]},
    {title:'测试电影 2024 HD',year:'2024',region:'中国大陆',imdb_id:'tt1234567',group:'电影',source:'来源 B',grade:'B',episodes:[{name:'主线 · 第1集',url:'https://b.example/ep1.m3u8'}]},
    {title:'测试电影 2023',year:'2023',region:'中国大陆',imdb_id:'tt7654321',group:'电影',source:'来源 C',grade:'B',episodes:[{name:'主线 · 第1集',url:'https://c.example/ep1.m3u8'}]}
  ])
  assert.equal(merged.length,2)
  const joined=merged.find(item=>item.year==='2024')
  assert.equal(joined.sourceCount,2)
  assert.equal(joined.episodes.length,1,'same episode from multiple sources should appear once')
  assert.deepEqual(joined.episodes[0].fallbackUrls.sort(),['https://a.example/ep1.m3u8','https://b.example/ep1.m3u8'])
  assert.equal(joined.episodes[0].name,'第1集','viewer-facing episode labels must not expose source names')
  assert.equal(joined.verificationLabel,undefined)
})

test('missing year or region leaves same-title cross-source records as probable candidates, not merged routes',()=>{
  const merged=mergeDuplicateVodItems([
    {title:'无年份同名影片',group:'电影',source:'来源 A',episodes:[{name:'第1集',url:'https://a.example/no-year-1.m3u8'}]},
    {title:'无年份同名影片',group:'动作',source:'来源 B',episodes:[{name:'第1集',url:'https://b.example/no-year-1.m3u8'}]},
    {title:'有年份影片 2024',group:'电影',year:'2024',source:'来源 C',episodes:[{name:'第1集',url:'https://c.example/2024-1.m3u8'}]},
    {title:'有年份影片',year:'2024',group:'动作',source:'来源 D',episodes:[{name:'第1集',url:'https://d.example/2024-1.m3u8'}]}
  ])
  assert.equal(merged.length,4)
  assert.ok(merged.some(item=>item.matchStatus==='probable-match'))
  assert.ok(merged.every(item=>item.episodes.every(ep=>ep.fallbackUrls.length===1)))
})

test('built-in source catalogue only admits real first-frame-verified cookie-free APIs', async()=>{
  const source=await import('./vod-catalog.js')
  assert.equal(typeof source.mountVodCatalog,'function')
  assert.ok(Array.isArray(source.BUILTIN_DEFAULT_SOURCES));
  assert.ok(source.BUILTIN_DEFAULT_SOURCES.every(row=>row.builtin===true&&row.type==='cms'&&(row.api.startsWith('http://')||row.api.startsWith('https://'))));
  const catalogueRows = [
    ...(sourceCatalog.publicCmsApis || []),
    ...(sourceCatalog.providers || []).flatMap(provider => provider.sites || [])
  ]
  const catalogueByApi = new Map(catalogueRows.filter(row => row.api).map(row => [row.api, row]))
  assert.ok(Array.isArray(source.BUILTIN_DEFAULT_SOURCES))
  const defaultIds = source.BUILTIN_DEFAULT_SOURCES.map(row => row.id)
  assert.equal(new Set(defaultIds).size, defaultIds.length, 'default source identities must be unique')
  for (const row of source.BUILTIN_DEFAULT_SOURCES) {
    assert.ok(row.builtin === true && row.type === 'cms' && row.grade === 'A', 'default sources must be explicitly marked as built-in, CMS and A-grade')
    assert.ok(row.id && row.name && row.board && row.api, 'default source records must contain their required display and routing fields')
    const upstream = catalogueByApi.get(row.api)
    assert.ok(upstream, 'every default source must map to a catalogue record')
    assert.equal(upstream.cookieFree, true, 'default sources must be cookie-free')
    assert.equal(gradeVodSource(upstream), 'A', 'default sources require verified first-frame evidence')
    assert.equal(upstream.firstFrameStatus, 'verified')
    assert.equal(upstream.samplePlaybackStatus, 'first-frame-verified')
    const url = new URL(row.api)
    assert.ok(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password, 'default source URLs must be safe HTTP(S) URLs without embedded credentials')
  }
})

test('UZ compatibility filter isolates JAR, remote JS, auth and cookie entries without executing them',()=>{
  const result=classifyUzExtensions([
    {name:'标准 CMS',api:'https://cms.example/api.php/provide/vod',type:1},
    {name:'Spider',api:'csp_Test',type:3},
    {name:'远程 JS',api:'https://example.com/provider.js',type:1},
    {name:'JAR',api:'https://example.com/provider',jar:'https://example.com/spider.jar'},
    {name:'Cookie',api:'https://example.com/api',cookie:'session=secret'},
    {name:'Auth Header',api:'https://example.com/api',headers:{Authorization:'secret'}}
  ])
  assert.equal(result.safe.length,1)
  assert.equal(result.blocked.length,5)
  assert.equal(result.safe[0].name,'标准 CMS')
})

test('built-in sources are listed first without hiding imported sources',()=>{
  const rows=combineSourceOptions([{id:'builtin-a',builtin:true},{id:'builtin-b',builtin:true}],[{id:'user-a'},{id:'user-b'}])
  assert.deepEqual(rows.map(row=>row.id),['builtin-a','builtin-b','user-a','user-b'])
})

test('VOD catalogue grading follows evidence and browse candidates satisfy field and safety invariants',()=>{
  const catalogueRows=[
    ...(sourceCatalog.publicCmsApis||[]),
    ...(sourceCatalog.providers||[]).flatMap(provider=>provider.sites||[])
  ]
  for(const source of catalogueRows){
    assert.ok(source && typeof source==='object','catalogue entries must be objects')
    assert.ok(typeof source.name==='string'&&source.name.trim(),'catalogue entries must have a display name')
    assert.ok(typeof source.api==='string'&&source.api.trim(),'catalogue entries must have an API URL')
    assert.ok(['A','B','C','D'].includes(source.grade),'catalogue entries must use a supported grade')
    assert.equal(gradeVodSource(source),source.grade,'the displayed grade must agree with the evidence-based grading rule')
    assert.equal(typeof source.cookieFree,'boolean','cookie-free eligibility must be explicit')
    for(const field of ['categoryStatus','detailStatus','playbackUrlStatus','mediaSampleStatus','firstFrameStatus','samplePlaybackStatus']){
      assert.ok(typeof source[field]==='string'&&source[field].length>0,source.name+' must declare '+field)
    }
    const url=new URL(source.api)
    assert.ok(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password,'catalogue API URLs must not embed credentials')
    if(source.grade==='A'){
      assert.equal(source.firstFrameStatus,'verified','A-grade requires verified first-frame evidence')
      assert.equal(source.samplePlaybackStatus,'first-frame-verified','A-grade requires a successful first-frame playback sample')
      assert.equal(source.cookieFree,true,'default-playable sources must be cookie-free')
    }
  }

  const ids=BUILTIN_BROWSE_SOURCES.map(source=>source.id)
  const routes=BUILTIN_BROWSE_SOURCES.map(source=>source.api)
  const upstreams=BUILTIN_BROWSE_SOURCES.map(source=>source.upstreamApi)
  assert.equal(new Set(ids).size,ids.length,'browse source IDs must be unique')
  assert.equal(new Set(routes).size,routes.length,'browse proxy routes must be unique')
  assert.equal(new Set(upstreams).size,upstreams.length,'browse upstream APIs must be unique')

  for(const source of BUILTIN_BROWSE_SOURCES){
    assert.ok(source.id&&source.name&&source.type==='cms'&&source.board,'browse source records must contain identity and display fields')
    assert.equal(source.builtin,true)
    assert.equal(source.browseOnly,true,'byte-readable sources must remain browse-only until first-frame verification')
    assert.equal(source.grade,'B')
    assert.equal(source.firstFrameStatus,'pending-local-device','browse-only sources must not claim first-frame success')
    assert.match(source.api,/^\/vod-source\/[a-z0-9-]+$/,'browse sources must use a constrained same-origin proxy route')
    const upstream=new URL(source.upstreamApi)
    assert.equal(upstream.protocol,'https:','browse candidates must use HTTPS upstream APIs')
    assert.equal(upstream.username,'','upstream URLs must not embed usernames')
    assert.equal(upstream.password,'','upstream URLs must not embed passwords')
    const evidence=catalogueRows.find(row=>row.api===source.upstreamApi)
    assert.ok(evidence,'every browse source must map back to a catalogue evidence record')
    assert.equal(evidence.cookieFree,true)
    assert.equal(evidence.categoryStatus,'readable')
    assert.equal(evidence.detailStatus,'readable')
    assert.equal(evidence.playbackUrlStatus,'present')
    assert.equal(evidence.mediaSampleStatus,'byte-range-readable')
    assert.equal(gradeVodSource(evidence),'B')
  }
})

test('runtime VOD catalog keeps five media-readable public CMS sources and audits three excluded sources',()=>{
  const publicSources=sourceCatalog.publicCmsApis||[]
  assert.equal(publicSources.length,5,'only five public CMS sources with readable media samples remain active')
  assert.deepEqual(publicSources.map(source=>source.name).sort(),['360zy','CK','如意','魔都','魔都备用'].sort())
  for(const source of publicSources){
    assert.equal(source.grade,'B',source.name+' must remain a byte-readable B-grade candidate')
    assert.equal(source.cookieFree,true)
    assert.equal(source.mediaSampleStatus,'byte-range-readable')
    assert.equal(source.firstFrameStatus,'not-tested','byte-readable media must not be promoted to first-frame verified')
  }
  const excluded=excludedCatalog.excludedSources||[]
  assert.equal(excluded.length,3)
  assert.deepEqual(excluded.map(source=>source.name).sort(),['DD','厂长','红牛'].sort())
  for(const source of excluded){
    assert.equal(source.grade,'C',source.name+' must remain excluded while sampled media is unreadable')
    assert.equal(source.decision,'exclude-from-runtime-catalog')
    assert.equal(source.cookieFree,true)
    assert.equal(source.requiresSpiderJar,false)
    assert.equal(source.requiresRemoteJs,false)
  }
  assert.ok(BUILTIN_BROWSE_SOURCES.every(source=>!source.id.includes('hongniu')),'Red Bull must not enter the VOD browse wall')
})

test('CMS poster normalization includes vod_pic_slide and protocol-relative URLs',()=>{
  for(const field of ['vod_pic','vod_pic_slide','pic','poster']){
    const result=resolveCmsPoster({[field]:'https://images.example/'+field+'.jpg'})
    assert.equal(result.url,'https://images.example/'+field+'.jpg')
    assert.equal(result.field,field)
    assert.equal(result.originalSrc,result.url)
  }
  assert.equal(resolveCmsPoster({vod_pic_slide:'//images.example/slide.jpg'}).url,'https://images.example/slide.jpg')
})


test('series merge requires season, sequel and total episode equality while preserving all version labels',()=>{
  const base={title:'测试剧 第2季 4K',year:'2025',region:'中国大陆',group:'电视剧',imdb_id:'tt7654321',season:2,sequelNumber:1,totalEpisodes:24,source:'来源 A',episodes:[{name:'第1集',url:'https://a.example/s2e1.m3u8'}]}
  const same={...base,title:'测试剧 第2季 TS',source:'来源 B',versions:['TS'],episodes:[{name:'第1集',url:'https://b.example/s2e1.m3u8'}]}
  const merged=mergeDuplicateVodItems([base,same])
  assert.equal(merged.length,1)
  assert.deepEqual(merged[0].versions,['4K','TS'])
  assert.equal(merged[0].episodes[0].fallbackUrls.length,2)
  const missing=mergeDuplicateVodItems([base,{...same,totalEpisodes:undefined,source:'来源 C'}])
  assert.equal(missing.length,2)
  assert.ok(missing.some(item=>item.matchStatus==='probable-match'))
  const mismatch=mergeDuplicateVodItems([base,{...same,totalEpisodes:23,source:'来源 D'}])
  assert.equal(mismatch.length,2)
  assert.ok(mismatch.some(item=>item.matchStatus==='probable-match'))
})
