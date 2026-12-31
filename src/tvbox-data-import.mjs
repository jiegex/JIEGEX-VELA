function safeHttpUrl(value, baseUrl = '') {
  try {
    const url = new URL(String(value || ''), baseUrl || undefined)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    if (/\.(?:jar|js)(?:$|[?#])/i.test(url.href)) return null
    if ([...url.searchParams.keys()].some(key => /token|password|passwd|secret|cookie|authorization|auth|api[-_]?key|session/i.test(key))) return null
    url.hash = ''
    return url
  } catch { return null }
}

function hasExecutableOrCredentialFields(site = {}) {
  const type = String(site.type ?? '')
  const endpoint = String(site.api || site.url || '')
  const extension = String(site.ext || site.js || '')
  const headers = site.header || site.headers || {}
  const authHeader = Object.keys(headers).some(key => /^(cookie|authorization|proxy-authorization|x-api-key|token|auth)$/i.test(key))
  return !['0', '1'].includes(type) ||
    /^csp_/i.test(endpoint) ||
    /\.(?:jar|js)(?:$|[?#])/i.test(endpoint) ||
    /\.(?:jar|js)(?:$|[?#])/i.test(extension) ||
    !!(site.jar || site.spider || site.js || site.cookie || site.loginRequired || site.requiresCookie || site.requiresAuth || authHeader)
}

function rows(value) {
  if (Array.isArray(value)) return value
  if (value && typeof value === 'object' && (value.url || value.source || value.api)) return [value]
  if (value && Array.isArray(value.urls)) return value.urls.map(url => ({ name: value.name, url }))
  if (value && typeof value === 'object') return Object.values(value).flatMap(entry => Array.isArray(entry) ? entry : [entry])
  return []
}

export function extractTvBoxDataConfig(payload = {}, baseUrl = '') {
  const rawSites = payload.sites || payload.providers || payload.data?.sites || []
  const byDomain = new Map()
  let skipped = 0, acceptedSites = 0
  for (const site of Array.isArray(rawSites) ? rawSites : []) {
    if (!site || typeof site !== 'object' || hasExecutableOrCredentialFields(site)) { skipped++; continue }
    const url = safeHttpUrl(site.api || site.url, baseUrl)
    if (!url) { skipped++; continue }
    acceptedSites++
    const candidate = {
      name: String(site.name || site.key || url.hostname).trim(),
      api: url.href,
      domain: url.hostname.toLowerCase(),
      type: String(site.type),
      format: String(site.type) === '0' ? 'xml' : 'json',
    }
    const current = byDomain.get(candidate.domain)
    if (!current || (current.type === '0' && candidate.type === '1')) byDomain.set(candidate.domain, candidate)
  }

  const liveRows = rows(payload.lives || payload.live || payload.data?.lives || payload.data?.live)
  const liveByDomain = new Map()
  let acceptedLiveFeeds = 0
  for (const entry of liveRows) {
    const rawUrl = typeof entry === 'string' ? entry : entry?.url || entry?.source || entry?.api
    const url = safeHttpUrl(rawUrl, baseUrl)
    if (!url) { skipped++; continue }
    acceptedLiveFeeds++
    const candidate = { name: String(entry?.name || entry?.title || url.hostname).trim(), url: url.href, domain: url.hostname.toLowerCase() }
    if (!liveByDomain.has(candidate.domain)) liveByDomain.set(candidate.domain, candidate)
  }

  const sites = [...byDomain.values()]
  return {
    jsonSites: sites.filter(site => site.type === '1'),
    xmlCandidates: sites.filter(site => site.type === '0'),
    liveFeeds: [...liveByDomain.values()],
    skipped,
    deduplicatedSites: Math.max(0, acceptedSites - sites.length),
    deduplicatedLiveFeeds: Math.max(0, acceptedLiveFeeds - liveByDomain.size),
  }
}
