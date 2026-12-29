import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('web runtime exposes the five approved Dock entries and no opera placeholder', async () => {
  const main = await read('./main.js')
  assert.match(main, /const pages = \[\['电视直播'.*'影视点播'.*'戏曲'.*'YouTube'.*'KTV'/)
  assert.match(main, /data-home-page="戏曲"/)
  assert.match(main, /戏曲专区暂未开放：秦腔、蒲剧/)
  assert.doesNotMatch(main, /id="opera-view"/)
  assert.match(main, /data-home-page="云盘"/)
  assert.doesNotMatch(main.slice(main.indexOf('<nav class="floating-dock"'), main.indexOf('</nav>', main.indexOf('<nav class="floating-dock"'))), /data-home-page="云盘"/)
})

test('VOD keeps short drama and film explainers inside ordered category navigation', async () => {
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
  assert.match(main, /我的资源/)
})

test('browser decoder selector does not claim unsupported forced decode modes', async () => {
  const main = await read('./main.js')
  assert.match(main, /value="auto" selected>自动（浏览器管理）/)
  assert.match(main, /value="hardware" disabled/)
  assert.match(main, /value="software" disabled/)
  assert.match(main, /playback-settings-panel/)
})
