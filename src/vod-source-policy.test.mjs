import test from 'node:test'
import assert from 'node:assert/strict'
import {
  VOD_SOURCE_TIERS, getVodSourceTier, splitVodSourcePool, isStrictExtM3u,
  diagnoseM3uSources, extractVodVersions, classifyVodRecommendation,
  normalizeVodTitle, matchVodIdentity,
} from './vod-source-policy.mjs'

test('A/B source pools are ordered and separated without changing evidence grades', () => {
  const sources = [
    { id:'d', name:'360zy', api:'https://360zy.com/api.php/provide/vod', grade:'B' },
    { id:'c', name:'CK', api:'https://ckzy.me/api.php/provide/vod', grade:'B' },
    { id:'m2', name:'魔都备用', api:'https://www.mdzyapi.com/api.php/provide/vod', grade:'B' },
    { id:'r', name:'如意', api:'https://cj.rycjapi.com/api.php/provide/vod', grade:'B' },
    { id:'m', name:'魔都', api:'https://caiji.moduapi.cc/api.php/provide/vod', grade:'B' },
    { id:'dh', name:'360线路', provider:'东篱线路配置', api:'https://360zy.com/api.php/seaxml/vod/', grade:'B' },
    { id:'custom', name:'自定义源', api:'https://other.example/api' },
  ]
  const pools = splitVodSourcePool(sources)
  assert.deepEqual(pools.a.map(row => row.name), ['魔都','魔都备用','如意','CK'])
  assert.deepEqual(pools.b.map(row => row.id), ['d','dh'])
  assert.deepEqual(pools.custom.map(row => row.id), ['custom'])
  assert.ok(pools.a.every(row => row.grade === 'B'), 'pool tier must not falsely upgrade playback evidence')
  assert.deepEqual(VOD_SOURCE_TIERS.A, ['魔都','魔都备用','如意','CK'])
})

test('strict M3U header accepts BOM and whitespace but rejects preambles and impostors', () => {
  assert.equal(isStrictExtM3u('\uFEFF  \r\n  #EXTM3U  \r\n#EXTINF:-1,频道'), true)
  assert.equal(isStrictExtM3u('#EXTM3U x-tvg-url="https://guide.example/epg.xml"\n#EXTINF:-1,频道'), true)
  for (const invalid of [
    '<html><body>#EXTM3U</body></html>',
    '{"header":"#EXTM3U"}',
    '# comment\n#EXTM3U',
    '#EXTM3U-extra\n#EXTINF:-1,频道',
    '',
    '   ',
  ]) assert.equal(isStrictExtM3u(invalid), false, invalid)
})

test('M3U diagnostics print a source-scoped boolean without exposing source URLs', () => {
  const logs = []
  const result = diagnoseM3uSources([
    { sourceId:'live-main', text:'#EXTM3U\n#EXTINF:-1,One' },
    { sourceId:'live-backup', text:'<html>bad</html>' },
  ], { info: (...args) => logs.push(args) })
  assert.deepEqual(result, [
    { sourceId:'live-main', startsWithExtM3u:true },
    { sourceId:'live-backup', startsWithExtM3u:false },
  ])
  assert.equal(logs.length, 2)
  assert.doesNotMatch(JSON.stringify(logs), /https?:\/\//)
})

test('quality and release tags remain version metadata and never remove a film from recommendations', () => {
  assert.deepEqual(extractVodVersions({ title:'新片 4K 1080P HD TC TS 枪版 尝鲜' }), ['4K','1080P','HD','TC','TS','枪版','尝鲜'])
  assert.equal(classifyVodRecommendation({ title:'新上映大片 TC' }), 'keep')
  assert.equal(classifyVodRecommendation({ title:'新上映大片 TS' }), 'keep')
  assert.equal(classifyVodRecommendation({ title:'电影解说：某片' }), 'filter')
  assert.equal(classifyVodRecommendation({ title:'某片预告' }, ['某片预告']), 'keep')
  assert.equal(classifyVodRecommendation({ title:'某片', matchStatus:'probable-match' }), 'downrank')
})

test('normalization preserves sequel and season digits while removing version labels', () => {
  assert.equal(normalizeVodTitle('某电影2 2025 4K'), '某电影2')
  assert.equal(normalizeVodTitle('某剧 第2季 1080P'), '某剧第2季')
})

test('films merge only with an external ID or complete title/year/region identity', () => {
  const base = { title:'测试电影 2024 1080P', year:'2024', region:'中国大陆', group:'电影', episodes:[{name:'播放',url:'https://a.example/a.m3u8'}] }
  assert.equal(matchVodIdentity(base, { ...base, source:'B' }).status, 'verified-match')
  assert.equal(matchVodIdentity({ ...base, region:'' }, { ...base, region:'' }).status, 'probable-match')
  assert.equal(matchVodIdentity({ ...base, title:'测试电影', year:'' }, { ...base, title:'测试电影', year:'' }).status, 'probable-match')
  assert.equal(matchVodIdentity({ ...base, title:'ABC' }, { ...base, title:'ABC' }).status, 'probable-match')
  assert.equal(matchVodIdentity({ title:'不同影片', imdb_id:'tt1234567' }, { title:'ABC', imdb_id:'tt1234567' }).status, 'verified-match')
  assert.equal(matchVodIdentity({ ...base, imdb_id:'tt1111111' }, { ...base, imdb_id:'tt2222222' }).status, 'probable-match')
})

test('series season, sequel and total episode count are hard constraints even with matching IDs', () => {
  const base = { title:'测试剧 第2季', imdb_id:'tt1234567', group:'电视剧', season:2, sequelNumber:1, totalEpisodes:24 }
  assert.equal(matchVodIdentity(base, { ...base }).status, 'verified-match')
  assert.equal(matchVodIdentity(base, { ...base, season:1 }).reason, 'season-missing-or-mismatch')
  assert.equal(matchVodIdentity(base, { ...base, sequelNumber:2 }).reason, 'sequel-missing-or-mismatch')
  assert.equal(matchVodIdentity(base, { ...base, totalEpisodes:23 }).reason, 'episode-total-missing-or-mismatch')
  assert.equal(matchVodIdentity({ ...base, totalEpisodes:undefined }, { ...base, totalEpisodes:undefined }).status, 'probable-match')
})
