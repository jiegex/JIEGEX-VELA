import { DEFAULT_PUBLIC_LIVE_URL, DEFAULT_SPORTS_URL } from '../src/live-source-config.mjs'
import { isStrictExtM3u } from '../src/vod-source-policy.mjs'

const sources = [
  { sourceId: 'live-primary', url: DEFAULT_PUBLIC_LIVE_URL },
  { sourceId: 'sports-feed', url: DEFAULT_SPORTS_URL },
]

function headerFormat(text) {
  const first = String(text || '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).map(line => line.trim()).find(Boolean) || ''
  if (first === '#EXTM3U') return 'plain'
  if (/^#EXTM3U\s/.test(first)) return 'attributes'
  if (/^</.test(first)) return 'html'
  if (/^[{[]/.test(first)) return 'json'
  if (first.startsWith('#')) return 'comment-or-other'
  return 'other'
}

const results = await Promise.all(sources.map(async source => {
  try {
    const response = await fetch(source.url, {
      headers: { Accept: 'audio/x-mpegurl, application/vnd.apple.mpegurl, text/plain, */*' },
      signal: AbortSignal.timeout(12000),
    })
    const text = response.ok ? await response.text() : ''
    const startsWithExtM3u = response.ok && isStrictExtM3u(text)
    const result = { sourceId: source.sourceId, httpStatus: response.status, startsWithExtM3u, headerFormat: headerFormat(text) }
    console.info('[VELA] live M3U header probe', JSON.stringify(result))
    return result
  } catch (error) {
    const result = {
      sourceId: source.sourceId,
      httpStatus: 0,
      startsWithExtM3u: false,
      headerFormat: 'unavailable',
      errorType: String(error?.name || 'FetchError'),
    }
    console.info('[VELA] live M3U header probe', JSON.stringify(result))
    return result
  }
}))

if (results.some(result => !result.startsWithExtM3u)) process.exitCode = 1
