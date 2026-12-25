import test from 'node:test'
import assert from 'node:assert/strict'
import { BUILTIN_BROWSE_SOURCES, classifyBoard, classifyUzExtensions, combineSourceOptions, extractCmsCategories, extractCmsEpisodes, parseM3u, renderSourceHealthPanel } from './vod-catalog.js'
import sourceCatalog from '../sources/vod.json' with { type: 'json' }

test('CMS V10 categories are read from class and class_list',()=>{
  assert.deepEqual(extractCmsCategories({class:[{type_id:1,type_name:'电影'},{type_id:2,type_name:'短剧'}]}),[
    {id:'1',name:'电影'},{id:'2',name:'短剧'}
  ])
  assert.deepEqual(extractCmsCategories({data:{class_list:[{id:'7',name:'纪录片'}]}}),[
    {id:'7',name:'纪录片'}
  ])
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

test('source health panel separates readable bytes from real first-frame verification',()=>{
  const html=renderSourceHealthPanel({
    probeEnvironment:{kind:'github-hosted-runner',region:'not-assumed',firstFrameTesting:'not-performed',networkIdentity:'not-collected'},
    publicCmsApis:[{name:'公开接口 A',categoryStatus:'readable',detailStatus:'readable',playbackUrlStatus:'present',mediaSampleStatus:'not-readable',firstFrameStatus:'not-tested',samplePlaybackStatus:'not-tested'}],
    providers:[{
      name:'东篱线路配置',configStatus:'reachable',candidateSites:4,categoryReadableSites:4,
      detailReadableSites:4,playbackUrlSites:4,mediaReadableSites:1,verifiedSites:0,
      samplePlaybackStatus:'not-tested',firstFrameStatus:'not-tested',
      candidatePool:[{
        name:'候选站点 A',verificationStatus:'media-sample-readable',
        categoryStatus:'readable',detailStatus:'readable',playbackUrlStatus:'present',
        mediaSampleStatus:'byte-range-readable',samplePlaybackStatus:'not-tested',firstFrameStatus:'not-tested'
      }]
    }]
  })
  assert.match(html,/播放来源说明/)
  assert.match(html,/公开候选来源 1/)
  assert.match(html,/播放待确认/)
  assert.match(html,/已确认可播放 0/)
  assert.match(html,/已经确认可播放的来源/)
  assert.doesNotMatch(html,/地区未假定|未采集网络身份/)
  assert.doesNotMatch(html,/真实首帧|媒体字节样本|分类可读|详情可读|首帧验证/)
})

test('built-in source catalogue only admits real first-frame-verified cookie-free APIs', async()=>{
  const source=await import('./vod-catalog.js')
  assert.equal(typeof source.mountVodCatalog,'function')
  assert.ok(Array.isArray(source.BUILTIN_DEFAULT_SOURCES));
  assert.ok(source.BUILTIN_DEFAULT_SOURCES.every(row=>row.builtin===true&&row.type==='cms'&&(row.api.startsWith('http://')||row.api.startsWith('https://'))));
  assert.equal(source.BUILTIN_DEFAULT_SOURCES.length, 0, 'byte-range checks alone must not become default playable sources')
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

test('default VOD browse candidates mirror the currently eligible HTTPS-audited catalogue entries',()=>{
  const eligibleUpstreams=(sourceCatalog.providers||[]).flatMap(provider=>(provider.candidatePool||[])).filter(source=>source.api&&new URL(source.api).protocol==='https:'&&['360zy.com','cj.lziapi.com'].includes(new URL(source.api).hostname)&&source.cookieFree===true&&source.categoryStatus==='readable'&&source.detailStatus==='readable'&&source.playbackUrlStatus==='present'&&source.status==='candidate').map(source=>source.api).sort()
  assert.deepEqual(BUILTIN_BROWSE_SOURCES.map(source=>source.upstreamApi).sort(),eligibleUpstreams)
  assert.ok(BUILTIN_BROWSE_SOURCES.every(source=>source.api.startsWith('/vod-source/')))
  assert.ok(BUILTIN_BROWSE_SOURCES.every(source=>source.firstFrameStatus==='pending-local-device'&&source.browseOnly===true))
  assert.ok(BUILTIN_BROWSE_SOURCES.every(source=>source.upstreamApi.startsWith('https://')))
})
