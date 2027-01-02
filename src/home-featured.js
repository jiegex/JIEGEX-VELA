import { BUILTIN_BROWSE_SOURCES } from './vod-catalog.js'
import { fetchTextCached, readSourceCacheEntry } from './source-cache.js'

const LIST_TTL = 6 * 60 * 60 * 1000
const DETAIL_TTL = 24 * 60 * 60 * 1000
const CACHE_PREFIX = 'vela-home-featured-v1:'
const ALLOWED_KINDS = ['电影', '电视剧', '综艺', '动漫', '短剧']
const EDGE_CATEGORY = /伦理|福利|限制级|成人|情色|三级片|AV片|18\+|色情/i

export function classifyHomeCategory(name = '') {
  const value = String(name || '').trim()
  if (!value || EDGE_CATEGORY.test(value)) return ''
  if (/短剧/.test(value)) return '短剧'
  if (/动漫|动画/.test(value)) return '动漫'
  if (/综艺/.test(value)) return '综艺'
  if (/电视剧|连续剧|剧集/.test(value)) return '电视剧'
  if (/电影/.test(value)) return '电影'
  return ''
}

export function selectHomeFeatured(items = [], limit = 5) {
  const quotas = { '电影': 1, '电视剧': 1, '综艺': 1, '动漫': 1, '短剧': 1 }
  const selected = []
  const used = new Set()
  for (const kind of ALLOWED_KINDS) {
    const count = quotas[kind] || 0
    for (const item of items.filter(row => row.kind === kind).slice(0, count)) {
      selected.push(item)
      used.add(item.id || item.vodId)
    }
  }
  if (selected.length < limit) {
    for (const item of items) {
      if (selected.length >= limit) break
      const key = item.id || item.vodId
      if (!used.has(key)) { selected.push(item); used.add(key) }
    }
  }
  return selected.slice(0, limit)
}

export function dedupeHomeFeatured(items = []) {
  const byIdentity = new Map()
  for (const item of items) {
    const title = String(item?.title || '').trim()
    const year = String(item?.year || '').trim()
    const kind = String(item?.kind || '')
    const vodId = String(item?.vodId || item?.id || '')
    if (!title || !vodId || !ALLOWED_KINDS.includes(kind)) continue
    if (EDGE_CATEGORY.test(String(item?.group || ''))) continue
    const key = [kind, title.normalize('NFKC').toLocaleLowerCase(), year].join('|')
    const current = byIdentity.get(key)
    const score = Number(item.popularity) || 0
    if (!current || score > (Number(current.popularity) || 0) || (!current.poster && item.poster)) byIdentity.set(key, item)
  }
  return [...byIdentity.values()].sort((a, b) => ALLOWED_KINDS.indexOf(a.kind) - ALLOWED_KINDS.indexOf(b.kind) || (Number(b.popularity) || 0) - (Number(a.popularity) || 0))
}

function rowsOf(payload) {
  const candidates = [payload?.list, payload?.data?.list, payload?.data, payload?.vod, payload?.items]
  for (const candidate of candidates) if (Array.isArray(candidate)) return candidate
  return Array.isArray(payload) ? payload : []
}

function categoriesOf(payload) {
  const candidates = [payload?.class, payload?.class_list, payload?.data?.class, payload?.data?.class_list, payload?.categories]
  for (const candidate of candidates) {
    const rows = Array.isArray(candidate) ? candidate : Array.isArray(candidate?.list) ? candidate.list : []
    const result = rows.map(row => ({ id: String(row.type_id ?? row.id ?? row.value ?? ''), name: String(row.type_name ?? row.name ?? row.label ?? '').trim() })).filter(row => row.id && row.name)
    if (result.length) return result
  }
  const derived = new Map()
  for (const row of rowsOf(payload)) {
    const id = String(row.type_id ?? row.type_id_1 ?? row.category_id ?? '')
    const name = String(row.type_name ?? row.type_name_1 ?? row.category_name ?? '').trim()
    if (id && name && !derived.has(id)) derived.set(id, { id, name })
  }
  return [...derived.values()]
}

function apiUrl(api, params) {
  let target=String(api||'')
  if(globalThis.window?.velaWindow?.externalProxyOrigin){
    const builtin=BUILTIN_BROWSE_SOURCES.find(source=>source.api===target)
    if(builtin?.upstreamApi)target=builtin.upstreamApi
  }
  const origin=globalThis.location?.protocol==='file:'?'https://vela.jiegex.workers.dev':(globalThis.location?.origin||'https://vela.jiegex.workers.dev')
  const url = new URL(target, origin)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value))
  return url.href
}

function cacheKey(url, ttl) { return CACHE_PREFIX + ttl + ':' + url }

async function fetchJsonCached(url, ttl, now = Date.now()) {
  const key = cacheKey(url, ttl)
  const valid = text => { try { const value = JSON.parse(text); return !!value && typeof value === 'object' } catch { return false } }
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null')
    if (cached?.expiresAt > now && cached.payload) return cached.payload
  } catch {}
  const indexed = await readSourceCacheEntry(url, { now, maxAgeMs: ttl * 2 })
  if (indexed && valid(indexed.text)) {
    const payload = JSON.parse(indexed.text)
    try { localStorage.setItem(key, JSON.stringify({ expiresAt: now + Math.max(0,ttl-indexed.ageMs), payload })) } catch {}
    if (indexed.ageMs > ttl) void fetchTextCached(url, { maxStaleMs: ttl * 2, signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined, validate: valid }).catch(()=>{})
    return payload
  }
  const result = await fetchTextCached(url, { maxStaleMs: ttl * 2, signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined, validate: valid })
  const payload = JSON.parse(result.text)
  try { localStorage.setItem(key, JSON.stringify({ expiresAt: now + ttl, payload })) } catch {}
  return payload
}

function safeHttpUrl(value, base) {
  try {
    const raw = String(value || '').trim()
    if (!raw) return ''
    const url = new URL(raw.startsWith('//') ? 'https:' + raw : raw, base)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''
  } catch { return '' }
}

function extractEpisodes(row) {
  const text = String(row?.vod_play_url || row?.play_url || '')
  const names = String(row?.vod_play_from || row?.play_from || '').split('$$$')
  const result = []
  text.split('$$$').forEach((line, index) => line.split('#').forEach(entry => {
    const pair = entry.split('$')
    if (pair.length < 2) return
    const url = safeHttpUrl(pair.slice(1).join('$').trim(), globalThis.location?.origin || '')
    if (url) result.push({ name: (names[index] || '线路 ' + (index + 1)) + ' · ' + pair[0].trim(), url })
  }))
  return [...new Map(result.map(item => [item.url, item])).values()]
}

export async function loadHomeFeatured({ sources = BUILTIN_BROWSE_SOURCES, now = Date.now(), onUpdate } = {}) {
  const candidates = (sources || []).filter(source => source?.api && source?.browseOnly === true)
  const progressive = []
  const loadSource = async source => {
    const base = source.upstreamApi || source.api
    let categories
    try {
      const payload = await fetchJsonCached(apiUrl(source.api, { ac: 'list', pg: 1 }), LIST_TTL, now)
      categories = categoriesOf(payload).map(category => ({ ...category, kind: classifyHomeCategory(category.name) })).filter(category => category.kind)
    } catch { return [] }
    const kindResults = await Promise.all(ALLOWED_KINDS.map(async kind => {
      const category = categories.find(item => item.kind === kind)
      if (!category) return []
      try {
        const payload = await fetchJsonCached(apiUrl(source.api, { ac: 'list', pg: 1, t: category.id }), LIST_TTL, now)
        const rows = rowsOf(payload).filter(row => row?.vod_id !== undefined && row?.vod_id !== null).slice(0, 20)
        const ids = rows.map(row => String(row.vod_id))
        if (!ids.length) return []
        const details = new Map()
        const detailBatches = []
        for (let offset = 0; offset < ids.length; offset += 20) detailBatches.push(ids.slice(offset, offset + 20))
        await Promise.all(detailBatches.map(async batch => {
          const detailUrl = apiUrl(source.api, { ac: 'detail', ids: batch.join(',') })
          try {
            const detailPayload = await fetchJsonCached(detailUrl, DETAIL_TTL, now)
            for (const detail of rowsOf(detailPayload)) {
              const id = String(detail?.vod_id ?? detail?.id ?? '')
              if (id) details.set(id, detail)
            }
          } catch {}
        }))
        return rows.flatMap(row => {
          const vodId = String(row.vod_id)
          const detail = details.get(vodId) || row
          const title = String(detail.vod_name ?? row.vod_name ?? detail.title ?? '').trim()
          const year = String(detail.vod_year ?? row.vod_year ?? '').match(/(?:19|20)\d{2}/)?.[0] || ''
          const posterField = [['vod_pic_slide',detail.vod_pic_slide],['backdrop',detail.backdrop]].map(([field,value])=>({field,url:safeHttpUrl(value,base)})).find(item=>item.url)
          const portraitField = [['vod_pic',detail.vod_pic],['pic',detail.pic],['poster',detail.poster]].map(([field,value])=>({field,url:safeHttpUrl(value,base)})).find(item=>item.url)
          const poster = posterField?.url || portraitField?.url || ''
          const portrait = portraitField?.url || posterField?.url || ''
          if (!title || !poster) return []
          return [{
            id: source.id + ':' + vodId, vodId, title, year, kind, group: category.name,
            poster, posterField: posterField?.url ? posterField.field : portraitField?.field, posterOriginalSrc:poster,
            portrait, backdrop: poster || portrait, popularity: Number(detail.vod_hits ?? row.vod_hits ?? 0) || 0,
            source: source.name, sourceApi: source.api, episodes: extractEpisodes(detail),
            updatedAt: String(detail.vod_time ?? row.vod_time ?? detail.vod_time_add ?? row.vod_time_add ?? detail.update_time ?? row.update_time ?? ''),
            description: String(detail.vod_content ?? detail.vod_blurb ?? ''),
            rating: String(detail.vod_score ?? '')
          }]
        })
      } catch { return [] }
    }))
    return kindResults.flat()
  }
  const publish = items => {
    if (!items.length) return
    progressive.push(...items)
    if (typeof onUpdate === 'function') onUpdate(dedupeHomeFeatured(progressive).slice(0, 12))
  }
  if (!candidates.length) return []
  const primaryPromise = loadSource(candidates[0])
  const secondaryPromises = candidates.slice(1).map(source => loadSource(source))
  const primaryItems = await primaryPromise
  publish(primaryItems)
  const secondaryResults = await Promise.all(secondaryPromises.map(async promise => {
    const items = await promise
    publish(items)
    return items
  }))
  return dedupeHomeFeatured([primaryItems, ...secondaryResults].flat()).slice(0, 12)
}
