import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const main = await readFile(new URL('./main.js', import.meta.url), 'utf8')
const style = await readFile(new URL('./style.css', import.meta.url), 'utf8')
const vod = await readFile(new URL('./vod-catalog.js', import.meta.url), 'utf8')
const daily = JSON.parse(await readFile(new URL('../public/data/daily-catalog.json', import.meta.url), 'utf8'))

test('primary navigation is independent from playback controls', () => {
  assert.ok(main.includes("const pages = [['电视直播','◫'],['体育赛事','◎'],['影视点播','▱'],['家庭云港','▣']]"))
  assert.ok(!main.includes('id="playback-module-dock"'))
  assert.ok(style.includes('#app > .floating-dock{display:flex!important'))
  assert.ok(style.includes('#app > #live-playback-dock{z-index:10020!important'))
})

test('route menu escapes playback-bar clipping', () => {
  assert.ok(style.includes('#app > #live-playback-dock .route-options{position:absolute!important;z-index:10040!important'))
  assert.ok(style.includes('overflow:visible!important;overflow-x:visible!important;overflow-y:visible!important'))
})

test('leaving live pages performs complete HLS and video teardown', () => {
  assert.ok(main.includes("if((currentPage==='电视直播'||currentPage==='体育赛事')&&!nextIsLivePage&&!$('#player-overlay').hidden)void close()"))
  for (const token of ['hls.destroy()', 'v.pause()', "v.removeAttribute('src')", 'v.srcObject=null', 'clearPlaybackWatchdogs()', 'playbackSession.invalidate()', 'clearInterval(primaryRouteRecheckTimer)', 'clearTimeout(zapCommitTimer)', 'clearTimeout(firstFrameConfirmedTimer)', 'currentPlaybackMeta=null']) assert.ok(main.includes(token), token)
})

test('sports view reads both existing playlists and displays the two source groups', () => {
  assert.ok(main.includes("'赛事':'赛事直播'"))
  assert.ok(main.includes('FIFA\\+|NBA\\s*TV|beIN\\s*Sports|风云足球'))
  assert.ok(main.includes('sportsOnly?[sports,live'))
  assert.ok(main.includes("groups.filter(g=>['体育频道','赛事'].includes(g[0])"))
  assert.ok(main.includes('暂无赛事信息，体育频道仍可正常浏览'))
  assert.ok(main.includes("+'<small class=\"route-count\">'+c.routes.length+'源</small>'"))
})

test('live guide uses a content-fit panel and visible continuous champagne sail', () => {
  assert.ok(!style.includes('#live-view .live-guide-edge{display:none!important}'))
  assert.ok(style.includes('#live-view .live-guide-edge{display:block!important'))
  assert.ok(style.includes('stroke-width:1px!important;fill:none!important;vector-effect:non-scaling-stroke'))
  assert.ok(style.includes('width:fit-content!important;min-width:min(360px'))
  assert.ok(style.includes('grid-template-columns:124px minmax(220px,1fr)!important'))
})

test('daily catalogue posters are browsable and explicitly marked playback-pending', () => {
  assert.ok(vod.includes("fetch('/data/daily-catalog.json'"))
  assert.ok(vod.includes('renderDailyCatalogWall'))
  assert.ok(vod.includes('<i>播放待验证</i>'))
  assert.deepEqual(Object.keys(daily.categories), ['电影','电视剧','综艺','动漫','短剧'])
  assert.ok(Object.values(daily.categories).some(rows => rows.length > 0))
})
