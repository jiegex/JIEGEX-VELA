import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('compact live guide keeps a broad convex sail and crisp prompt text', async () => {
  const [shell, styles] = await Promise.all([read('./main.js'), read('./style.css')])
  assert.match(shell, /viewBox="0 0 48 1000"/)
  assert.equal((shell.match(/C40 130 48 300 45 500 C42 700 34 870 0 1000/g) || []).length, 3)
  assert.match(styles, /#live-view \.live-empty\{color:rgba\(248,250,252,\.97\)!important;text-shadow:none!important/)
  assert.match(styles, /#live-view \.live-guide-edge\{right:-44px!important;width:44px!important\}/)
  assert.match(styles, /stroke:url\(#sail-champagne\)!important;stroke-width:1px!important/)
})

test('VOD discovery controls and empty-source guidance use customer-facing contrast and copy', async () => {
  const [styles, catalog] = await Promise.all([read('./style.css'), read('./vod-catalog.js')])
  assert.match(styles, /#catalog-content \.vod-source-actions button\{[^}]*color:#173f50!important/s)
  assert.match(styles, /#catalog-content \.vod-search-box[^}]*border:1px solid rgba\(48,91,106,\.62\)!important/s)
  assert.match(catalog, /正在连接默认影视片源/)
  assert.match(catalog, /待本机首帧验证/)
  assert.doesNotMatch(catalog, /内置免 JAR、免 Cookie.*HTTP 状态：未测/)
})
