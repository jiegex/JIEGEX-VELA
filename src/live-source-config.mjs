export const DEFAULT_PUBLIC_LIVE_URL = 'https://raw.githubusercontent.com/Guovin/iptv-api/gd/output/ipv4/result.m3u'
export const DEFAULT_LIVE_FALLBACK_URL = 'https://velatv.jiegex.workers.dev/live.m3u'
export const DEFAULT_SPORTS_URL = 'https://velatv.jiegex.workers.dev/sports.m3u'

/** Public IPv4 playlist first, existing VELA live feed second, then sports and device-local custom feeds. */
export function buildLiveSourceUrls({liveOverride,sportsOverride,customSources=[]}={}) {
  const custom=(Array.isArray(customSources)?customSources:[]).map(item=>item?.url).filter(url=>typeof url==='string'&&/^https?:\/\//i.test(url))
  return [...new Set([liveOverride||DEFAULT_PUBLIC_LIVE_URL,DEFAULT_LIVE_FALLBACK_URL,sportsOverride||DEFAULT_SPORTS_URL,...custom])]
}
