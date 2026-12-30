import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker/index.js'
import { readFile } from 'node:fs/promises'

const request = (query = '') => new Request('https://vela.jiegex.workers.dev/youtube/public/search' + query, {
  headers: { 'CF-Connecting-IP': '203.0.113.7' }
})
const limiter = { limit: async () => ({ success: true }) }
const env = (extra = {}) => ({ YOUTUBE_DATA_API_KEY: 'unit-test-secret', YOUTUBE_PUBLIC_LIMITER: limiter, ...extra })
const run = (req, bindings = env()) => worker.fetch(req, bindings)

test('missing Secret returns notConfigured without calling Google', async () => {
  const original = globalThis.fetch
  let calls = 0
  globalThis.fetch = async () => { calls += 1; throw new Error('unexpected upstream call') }
  try {
    const response = await run(request('?q=opera'), env({ YOUTUBE_DATA_API_KEY: '' }))
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'notConfigured')
    assert.equal(calls, 0)
  } finally { globalThis.fetch = original }
})

test('q takes precedence, maxResults is fixed at 12, duration is null, and fields are sanitized', async () => {
  const original = globalThis.fetch
  let target
  globalThis.fetch = async url => {
    target = new URL(url)
    return Response.json({ items: [{ id: { videoId: 'abcdefghijk' }, snippet: {
      title: '  秦腔\\n精选 ', channelTitle: '官方频道',
      thumbnails: { high: { url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg' } }
    } }] })
  }
  try {
    const response = await run(request('?q=%20%E7%A7%A6%E8%85%94%20&category=music'))
    const payload = await response.json()
    assert.equal(response.status, 200)
    assert.equal(target.searchParams.get('q'), '秦腔')
    assert.equal(target.searchParams.get('maxResults'), '12')
    assert.equal(payload.items[0].duration, null)
    assert.equal(payload.items[0].officialUrl, 'https://www.youtube.com/watch?v=abcdefghijk')
    assert.equal(payload.items[0].thumbnail, 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg')
  } finally { globalThis.fetch = original }
})

test('unknown parameters, duplicate parameters, invalid category and q over 100 are rejected', async () => {
  assert.equal((await run(request('?q=x&unexpected=1'))).status, 400)
  assert.equal((await run(request('?q=x&q=y'))).status, 400)
  assert.equal((await run(request('?category=unsupported'))).status, 400)
  assert.equal((await run(request('?q=' + 'x'.repeat(101)))).status, 400)
})

test('category and opaque pageToken are passed to search.list', async () => {
  const original = globalThis.fetch
  let target
  globalThis.fetch = async url => { target = new URL(url); return Response.json({ items: [] }) }
  try {
    const response = await run(request('?category=documentary&pageToken=a%2Fb'))
    assert.equal(response.status, 200)
    assert.equal(target.searchParams.get('q'), 'documentary')
    assert.equal(target.searchParams.get('pageToken'), 'a/b')
  } finally { globalThis.fetch = original }
})

test('CORS preflight, no-Origin native client and untrusted Origin are distinct', async () => {
  const denied = await run(new Request('https://vela.jiegex.workers.dev/youtube/public/search?q=x', {
    headers: { Origin: 'https://untrusted.example', 'CF-Connecting-IP': '203.0.113.7' }
  }))
  assert.equal(denied.status, 403)
  const preflight = await run(new Request('https://vela.jiegex.workers.dev/youtube/public/search', {
    method: 'OPTIONS', headers: { Origin: 'https://vela.jiegex.workers.dev' }
  }))
  assert.equal(preflight.status, 204)
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), 'https://vela.jiegex.workers.dev')
  const original = globalThis.fetch
  globalThis.fetch = async () => Response.json({ items: [] })
  try {
    const native = await run(request('?q=hello'))
    assert.equal(native.status, 200)
    assert.equal(native.headers.get('Access-Control-Allow-Origin'), null)
    assert.equal(native.headers.get('Cache-Control'), 'no-store')
  } finally { globalThis.fetch = original }
})

test('missing, rejecting or unavailable rate limiter fails closed', async () => {
  assert.equal((await run(request('?q=x'), env({ YOUTUBE_PUBLIC_LIMITER: undefined }))).status, 503)
  assert.equal((await run(request('?q=x'), env({ YOUTUBE_PUBLIC_LIMITER: { limit: async () => ({ success: false }) } }))).status, 429)
  assert.equal((await run(request('?q=x'), env({ YOUTUBE_PUBLIC_LIMITER: { limit: async () => { throw new Error('down') } } }))).status, 503)
})

test('quota, invalid key, permission and timeout errors are mapped distinctly', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 })
    let response = await run(request('?q=x'))
    assert.equal(response.status, 429)
    assert.equal((await response.json()).error.code, 'quotaExceeded')

    globalThis.fetch = async () => new Response(JSON.stringify({ error: { errors: [{ reason: 'keyInvalid' }] } }), { status: 400 })
    response = await run(request('?q=x'))
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'keyInvalid')

    globalThis.fetch = async () => new Response(JSON.stringify({ error: { errors: [{ reason: 'accessNotConfigured' }] } }), { status: 403 })
    response = await run(request('?q=x'))
    assert.equal(response.status, 403)
    assert.equal((await response.json()).error.code, 'permissionDenied')

    globalThis.fetch = async () => { const error = new Error('timeout'); error.name = 'TimeoutError'; throw error }
    response = await run(request('?q=x'))
    assert.equal(response.status, 504)
    assert.equal((await response.json()).error.code, 'networkUnavailable')
  } finally { globalThis.fetch = original }
})

test('Android public search has no APK key while private playlist OAuth remains separate', async () => {
  const [gradle, provider, activity] = await Promise.all([
    readFile(new URL('../android/app/build.gradle.kts', import.meta.url), 'utf8'),
    readFile(new URL('../android/app/src/main/java/com/jiegex/vela/tv/OfficialYouTubeProvider.kt', import.meta.url), 'utf8'),
    readFile(new URL('../android/app/src/main/java/com/jiegex/vela/tv/MainActivity.kt', import.meta.url), 'utf8')
  ])
  assert.doesNotMatch(gradle, /YOUTUBE_API_KEY|youtubeApiKey/)
  assert.ok(!provider.includes("BuildConfig.YOUTUBE_API_KEY"))
  assert.ok(provider.includes("vela.jiegex.workers.dev"))
  assert.ok(provider.includes("GoogleOAuthTokenStore.loadRefreshToken(context)"))
  assert.ok(provider.includes("GoogleTvOAuthClient.refreshAccessToken"))
  assert.ok(!activity.includes('loadYouTubeCards(dialog, resultGrid, kioskId = "trending")'))
  assert.match(activity, /复制官方搜索地址/)
})

test('web page entry is passive, category selection does not fetch, and opera entry pre-fills only', async () => {
  const source = await readFile(new URL('./main.js', import.meta.url), 'utf8')
  assert.ok(!source.includes("void searchYouTubePublic(" + "''" + ")"))
  assert.ok(source.includes("cache:" + "'no-store'"))
  assert.ok(source.includes("已预填“"))
  assert.ok(source.includes("分类精选"))
  assert.ok(source.includes("encodeURIComponent(value)"))
  assert.ok(source.includes("点击“搜索公开内容”后开始检索"))
})
