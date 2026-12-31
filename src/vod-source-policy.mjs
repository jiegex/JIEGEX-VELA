export const VOD_SOURCE_TIERS = Object.freeze({
  A: Object.freeze(['魔都', '魔都备用', '如意', 'CK']),
  B: Object.freeze(['360zy', '东篱线路配置']),
})

const A_ORDER = ['caiji.moduapi.cc', 'www.mdzyapi.com', 'cj.rycjapi.com', 'ckzy.me']
const B_ORDER = ['360zy.com']
const FILTER_PROMO = /解说|速看|几分钟看完|预告|花絮|片花|幕后|宣传片/i
export const VOD_HOME_RECOMMENDATION_ALLOWLIST = Object.freeze([])
const KEEP_VERSION = /(?:4k|2160p|1080p|720p|\bhd\b|\btc\b|\bts\b|枪版|尝鲜)/i
const VERSION_ORDER = ['4K', '2160P', '1080P', '720P', 'HD', 'TC', 'TS', '枪版', '尝鲜']
const CHINESE_NUMBERS = {一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10}

function sourceUrl(source = {}) {
  for (const value of [source.upstreamApi, source.api, source.url, source.baseUrl]) {
    try {
      const url = new URL(String(value || ''))
      if (['http:', 'https:'].includes(url.protocol)) return url
    } catch {}
  }
  return null
}

export function getVodSourceTier(source = {}) {
  const url = sourceUrl(source)
  const host = url?.hostname.toLowerCase() || ''
  const name = [source.name, source.provider, source.sourceName].filter(Boolean).join(' ').toLowerCase()
  if (A_ORDER.includes(host) || /魔都|如意|\bck\b/i.test(name)) return 'A'
  if (B_ORDER.includes(host) || /360zy|东篱线路配置|东篱/i.test(name)) return 'B'
  return 'custom'
}

function sourceOrder(source, tier) {
  const url = sourceUrl(source)
  const host = url?.hostname.toLowerCase() || ''
  const name = [source.name, source.provider, source.sourceName].filter(Boolean).join(' ')
  if (tier === 'A') {
    const byHost = A_ORDER.indexOf(host)
    if (byHost >= 0) return byHost
    const byName = VOD_SOURCE_TIERS.A.findIndex(label => name.includes(label))
    return byName < 0 ? 99 : byName
  }
  if (tier === 'B') {
    if (host === '360zy.com') return /东篱/i.test(name) ? 1 : 0
    const byHost = B_ORDER.indexOf(host)
    if (byHost >= 0) return byHost
    return name.includes('360zy') ? 0 : 1
  }
  return 99
}

export function splitVodSourcePool(sources = []) {
  const unique = new Map()
  for (const source of sources || []) {
    if (!source || typeof source !== 'object') continue
    const key = String(source.id || source.api || source.url || source.name || '')
    if (key && !unique.has(key)) unique.set(key, { ...source, sourceTier: getVodSourceTier(source) })
  }
  const rows = [...unique.values()]
  const sort = tier => (a, b) => sourceOrder(a, tier) - sourceOrder(b, tier)
  return {
    a: rows.filter(source => source.sourceTier === 'A').sort(sort('A')),
    b: rows.filter(source => source.sourceTier === 'B').sort(sort('B')),
    custom: rows.filter(source => source.sourceTier === 'custom'),
  }
}

export function isStrictExtM3u(text) {
  if (typeof text !== 'string') return false
  const normalized = text.replace(/^\uFEFF/, '')
  const first = normalized.split(/\r\n|\n|\r/).map(line => line.trim()).find(Boolean)
  return /^#EXTM3U(?:\s|$)/.test(first || '')
}

export function diagnoseM3uSources(samples = [], logger = console) {
  const rows = (samples || []).map(sample => ({
    sourceId: String(sample?.sourceId || sample?.name || 'unknown'),
    startsWithExtM3u: isStrictExtM3u(String(sample?.text ?? '')),
  }))
  if (logger && typeof logger.info === 'function') {
    for (const row of rows) logger.info('[VELA] M3U header diagnostic', row)
  }
  return rows
}

export function extractVodVersions(item = {}) {
  const text = [item.title, item.version, item.quality, item.vod_remarks, ...(Array.isArray(item.versions) ? item.versions : [])]
    .filter(Boolean).join(' ')
  const found = new Set()
  if (/\b4k\b/i.test(text)) found.add('4K')
  if (/\b2160p\b/i.test(text)) found.add('2160P')
  if (/\b1080p\b/i.test(text)) found.add('1080P')
  if (/\b720p\b/i.test(text)) found.add('720P')
  if (/\bhd\b|高清|超清|蓝光/i.test(text)) found.add('HD')
  if (/\btc\b/i.test(text)) found.add('TC')
  if (/\bts\b/i.test(text)) found.add('TS')
  if (/枪版/i.test(text)) found.add('枪版')
  if (/尝鲜/i.test(text)) found.add('尝鲜')
  return VERSION_ORDER.filter(version => found.has(version))
}

export function classifyVodRecommendation(item = {}, allowlist = VOD_HOME_RECOMMENDATION_ALLOWLIST) {
  const title = String(item.title || item.vod_name || '').trim()
  const allowed = (allowlist || []).some(entry => {
    if (typeof entry === 'function') return entry(item) === true
    return String(entry).trim().toLocaleLowerCase() === title.toLocaleLowerCase()
  })
  if (allowed) return 'keep'
  if (FILTER_PROMO.test(title)) return 'filter'
  if (item.matchStatus === 'probable-match') return 'downrank'
  return 'keep'
}

function firstYear(item = {}) {
  const explicit = String(item.year || item.vod_year || '').match(/(?:19|20)\d{2}/)?.[0]
  return explicit || String(item.title || item.vod_name || '').match(/(?:19|20)\d{2}/)?.[0] || ''
}

function firstRegion(item = {}) {
  return String(item.region || item.area || item.country || item.vod_area || item.productionRegion || '').normalize('NFKC').trim().toLocaleLowerCase()
}

function externalId(item = {}) {
  for (const key of ['imdbId', 'imdb_id', 'vod_imdb_id', 'tmdbId', 'tmdb_id', 'doubanId', 'douban_id', 'externalId', 'external_id']) {
    const value = String(item[key] || '').trim().toLocaleLowerCase()
    if (value) return value
  }
  return ''
}

function chineseNumber(value) {
  if (/^\d+$/.test(String(value || ''))) return Number(value)
  const text = String(value || '')
  if (text === '十') return 10
  if (text.includes('十')) {
    const [left, right] = text.split('十')
    return (left ? CHINESE_NUMBERS[left] : 1) * 10 + (right ? CHINESE_NUMBERS[right] : 0)
  }
  return CHINESE_NUMBERS[text] || null
}

function seasonNumber(item = {}) {
  const explicit = Number(item.season ?? item.seasonNumber ?? item.vod_season)
  if (Number.isInteger(explicit) && explicit > 0) return explicit
  const title = String(item.title || item.vod_name || '')
  const match = title.match(/(?:第\s*([0-9一二三四五六七八九十]+)\s*季|\bS\s*0*(\d{1,2})\b)/i)
  return match ? chineseNumber(match[1] || match[2]) : null
}

function sequelNumber(item = {}) {
  const explicit = Number(item.sequelNumber ?? item.sequel_number ?? item.vod_part)
  if (Number.isInteger(explicit) && explicit > 0) return explicit
  const title = String(item.title || item.vod_name || '')
  const match = title.match(/第\s*([0-9一二三四五六七八九十]+)\s*部/i)
  return match ? chineseNumber(match[1]) : 1
}

function totalEpisodeCount(item = {}) {
  const explicit = Number(item.totalEpisodes ?? item.episodeCount ?? item.vod_total ?? item.vod_total_episode)
  if (Number.isInteger(explicit) && explicit > 0) return explicit
  const remarks = String(item.remarks || item.vod_remarks || '')
  const match = remarks.match(/(?:全|共)\s*(\d+)\s*[集话]/)
  return match ? Number(match[1]) : null
}

export function normalizeVodTitle(value) {
  return String(value || '').normalize('NFKC').toLocaleLowerCase()
    .replace(/【[^】]*(?:4k|2160p|1080p|720p|hd|tc|ts|枪版|尝鲜|高清|超清)[^】]*】/gi, ' ')
    .replace(/\[[^\]]*(?:4k|2160p|1080p|720p|hd|tc|ts|枪版|尝鲜|高清|超清)[^\]]*\]/gi, ' ')
    .replace(/\b(?:4k|2160p|1080p|720p|fhd|hdr|hd|tc|ts)\b|枪版|尝鲜|高清|超清|蓝光|国语|中字|完整版/gi, ' ')
    .replace(/(?:19|20)\d{2}/g, ' ')
    .replace(/解说|速看|几分钟看完|预告|花絮|片花|幕后|宣传片/gi, ' ')
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, '')
}

function isShortAbbreviation(title, id) {
  if (id) return false
  return /^[a-z0-9]{1,5}$/i.test(String(title || '').trim())
}

function isSeries(item = {}) {
  const category = String(item.group || item.category || item.type_name || item.board || '').toLocaleLowerCase()
  return /电视剧|连续剧|剧集|短剧|动漫|综艺/.test(category) ||
    seasonNumber(item) !== null ||
    totalEpisodeCount(item) !== null
}

export function matchVodIdentity(left = {}, right = {}) {
  const leftId = externalId(left)
  const rightId = externalId(right)
  const leftSeries = isSeries(left)
  const rightSeries = isSeries(right)
  if (leftSeries !== rightSeries) return { status: 'probable-match', reason: 'content-kind-mismatch' }

  if (leftSeries) {
    const leftSeason = seasonNumber(left)
    const rightSeason = seasonNumber(right)
    const leftSequel = sequelNumber(left)
    const rightSequel = sequelNumber(right)
    const leftTotal = totalEpisodeCount(left)
    const rightTotal = totalEpisodeCount(right)
    if (!leftSeason || !rightSeason || leftSeason !== rightSeason) {
      return { status: 'probable-match', reason: 'season-missing-or-mismatch' }
    }
    if (!leftSequel || !rightSequel || leftSequel !== rightSequel) {
      return { status: 'probable-match', reason: 'sequel-missing-or-mismatch' }
    }
    if (!leftTotal || !rightTotal || leftTotal !== rightTotal) {
      return { status: 'probable-match', reason: 'episode-total-missing-or-mismatch' }
    }
  }

  if (leftId || rightId) {
    if (leftId && rightId && leftId === rightId) return { status: 'verified-match', reason: 'external-id' }
    return { status: 'probable-match', reason: 'external-id-missing-or-mismatch' }
  }

  const leftTitle = normalizeVodTitle(left.title || left.vod_name)
  const rightTitle = normalizeVodTitle(right.title || right.vod_name)
  if (!leftTitle || leftTitle !== rightTitle) return { status: 'unmatched', reason: 'title-mismatch' }
  if (isShortAbbreviation(leftTitle, leftId || rightId)) return { status: 'probable-match', reason: 'short-abbreviation-without-id' }

  const leftYear = firstYear(left)
  const rightYear = firstYear(right)
  if (!leftYear || !rightYear || leftYear !== rightYear) {
    return { status: 'probable-match', reason: 'year-missing-or-mismatch' }
  }

  const leftRegion = firstRegion(left)
  const rightRegion = firstRegion(right)
  if (!leftRegion || !rightRegion || leftRegion !== rightRegion) {
    return { status: 'probable-match', reason: 'region-missing-or-mismatch' }
  }
  return { status: 'verified-match', reason: 'normalized-title-year-region' }
}
