import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('global search placeholder follows the approved home and secondary-page copy', async () => {
  const [main,vod] = await Promise.all([read('./main.js'),read('./vod-catalog.js')])
  assert.match(vod, /export async function searchVodCatalog\(query\)/)
  assert.match(main, /typeof searchVodCatalog!=='function'/)
  assert.match(main, /const routeOptions=\$\('#route-options'\);if\(routeOptions&&!routeOptions\.hidden\)/)
  assert.doesNotMatch(main, /if\(!\$\('#route-options'\)\?\.hidden\)/)
  assert.match(main, /id="search" placeholder="让好内容，自然呈现。"/)
  assert.match(main, /aria-label="全局搜索频道、影视、戏曲"/)
  assert.match(main, /function syncHomeSearchPlaceholder/)
  assert.match(main, /currentPage==='首页'\?'让好内容，自然呈现。':'全局搜索频道、影视、戏曲…'/)
  assert.match(main, /id="global-search-results"[^>]*role="region"/)
})
