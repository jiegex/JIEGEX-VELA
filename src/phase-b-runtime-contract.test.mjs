import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('web runtime exposes the six VELA v1.3 Dock entries', async () => {
  const main = await read('./main.js')
    assert.ok(main.includes("const pages = [['电视直播','◫'],['影视点播','▱'],['短剧','▤'],['YouTube','▶'],['云盘','☁'],['KTV','♫']]"))
  const start = main.indexOf('<nav class="floating-dock"')
  const end = main.indexOf('</nav>', start)
  const dock = main.slice(start, end)
  for (const label of ['电视直播','影视点播','短剧','YouTube','云盘','KTV']) {
    assert.ok(dock.includes('data-home-page="'+label+'"'), label+' must be a primary Dock destination')
  }
  assert.doesNotMatch(dock, /data-home-page="戏曲"/)
  assert.doesNotMatch(main, /id="opera-view"/)
  assert.match(main, /云盘已放在首页 Dock/)
})

test('VOD keeps the six product categories in the approved order', async () => {
  const main = await read('./main.js')
  const start = main.indexOf('<nav class="catalog-subnav"')
  const end = main.indexOf('</nav>', start)
  const nav = main.slice(start, end)
  const labels = ['电影','电视剧','综艺','动漫','短剧','电影解说']
  let previous = -1
  for (const label of labels) {
    const index = nav.indexOf('data-catalog-subcategory="'+label+'"')
    assert.ok(index > previous, label+' must follow the approved VOD category order')
    previous = index
  }
})

test('browser decoder selector does not claim unsupported forced decode modes', async () => {
  const main = await read('./main.js')
  assert.match(main, /value="auto" selected>自动（浏览器管理）/)
  assert.match(main, /value="hardware" disabled/)
  assert.match(main, /value="software" disabled/)
  assert.match(main, /playback-settings-panel/)
})
