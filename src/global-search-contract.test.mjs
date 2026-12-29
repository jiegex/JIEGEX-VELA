import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('global search is a single top-center entry with an accessible result region', async () => {
  const main = await read('./main.js')
  assert.match(main, /id="search" placeholder="让好内容，自然呈现。"/)
  assert.match(main, /aria-label="全局搜索频道、影视、戏曲"/)
  assert.match(main, /function syncHomeSearchPlaceholder/)
  assert.match(main, /currentPage==='首页'\?'让好内容，自然呈现。':'全局搜索频道、影视、戏曲…'/)
  assert.match(main, /id="global-search-results"[^>]*role="region"/)
  assert.match(main, /searchVodCatalog\(query\)/)
  assert.match(main, /data-global-channel/)
  assert.match(main, /data-global-vod/)
  assert.match(main, /data-global-youtube/)
  assert.match(main, /KTV 暂未开放/)
})

test('global VOD search uses actual source loaders and verified opera only', async () => {
  const vod = await read('./vod-catalog.js')
  assert.match(vod, /export async function searchVodCatalog/)
  assert.match(vod, /groupsForSource/)
  assert.match(vod, /httpUrl\(item\.poster\)/)
  assert.match(vod, /item\.firstFrameStatus==='verified'\|\|item\.grade==='A'/)
  assert.doesNotMatch(vod, /mock|假海报|虚构片目/i)
})

test('YouTube public catalogue uses a Worker-held key and official IFrame playback', async () => {
  const main = await read('./main.js')
  const worker = await read('../worker/index.js')
  const start = main.indexOf('const YOUTUBE_CATEGORY_IDS=')
  const end = main.indexOf("let openListClient=null", start)
  const youtube = main.slice(start, end)
  assert.ok(start >= 0 && end > start)
  assert.match(main, /热门精选[\s\S]*经典影视[\s\S]*纪录片[\s\S]*音乐现场/)
  assert.doesNotMatch(main, /戏曲全本/)
  assert.match(youtube, /fetch\('\/youtube\/public\/search\?/)
  assert.match(youtube, /youtube\.com\/embed\//)
  assert.match(youtube, /youtube\.com\/watch\?v=/)
  assert.match(youtube, /YouTube 请求超时或已取消/)
  assert.match(worker, /env\.YOUTUBE_DATA_API_KEY/)
  assert.match(worker, /videos\.list|youtube\/v3\/videos/)
  assert.doesNotMatch(youtube, /googleapis\.com\/youtube\/v3\/search|youtube-api-key|localStorage|sessionStorage/)
})

test('legacy Android 5/6/7 and low-hardware devices activate reduced visual effects', async () => {
  const main = await read('./main.js')
  const css = await read('./styles/obsidian-cinema.css')
  assert.match(main, /androidVersion>0&&androidVersion<=7/)
  assert.match(main, /classList\.add\('vela-low-effects'\)/)
  assert.match(css, /html\.vela-low-effects[\s\S]*backdrop-filter:none/)
  assert.match(css, /html\.vela-low-effects[\s\S]*animation:none/)
})

test('the Dock keeps the five approved destinations and no cloud or sports destination', async () => {
  const main = await read('./main.js')
  const start = main.indexOf('<nav class="floating-dock"')
  const end = main.indexOf('</nav>', start)
  const dock = main.slice(start, end)
  assert.deepEqual([...dock.matchAll(/<b>([^<]+)<\/b>/g)].map(match => match[1]), ['电视直播','影视点播','戏曲','YouTube','KTV'])
  assert.doesNotMatch(dock, /云盘|体育|赛事/)
})

test('VOD poster resolution falls through empty CMS fields and records the matched cover field', async () => {
  const vod = await read('./vod-catalog.js')
  assert.match(vod, /export function resolveVodPoster/)
  assert.match(vod, /vod_pic','pic','poster','cover','vod_pic_thumb','vod_pic_url','vod_image','image','cover_url/)
  assert.match(vod, /stream_icon','cover','movie_image','poster','image/)
  assert.match(vod, /data-poster-field/)
})
