export const DEFAULT_PUBLIC_LIVE_URL = 'https://velatv.jiegex.workers.dev/live.m3u'
export const DEFAULT_LIVE_FALLBACK_URL = 'https://velatv.jiegex.workers.dev/live.m3u'
export const DEFAULT_SPORTS_URL = 'https://velatv.jiegex.workers.dev/sports.m3u'

/** VELA Worker live feed first, then its sports feed and device-local custom feeds. */
export function buildLiveSourceUrls({liveOverride,sportsOverride,customSources=[]}={}) {
  const custom=(Array.isArray(customSources)?customSources:[]).map(item=>item?.url).filter(url=>typeof url==='string'&&/^https?:\/\//i.test(url))
  return [...new Set([liveOverride||DEFAULT_PUBLIC_LIVE_URL,DEFAULT_LIVE_FALLBACK_URL,sportsOverride||DEFAULT_SPORTS_URL,...custom])]
}
