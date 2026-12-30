package com.jiegex.vela.tv

import org.json.JSONArray
import org.json.JSONObject

data class ParsedRoute(
    val url: String,
    val userAgent: String? = null,
    val referer: String? = null,
    val authorization: String? = null,
    val latencyMs: Long? = null,
    val sourceId: String? = null,
    val isVodRoute: Boolean = false,
    val vodMatchLevel: VodContentMatchLevel = VodContentMatchLevel.VERIFIED_MATCH,
    val episodeIdentityKey: String? = null
) {
    /** Stable identity excludes mutable probe latency but includes origin and all request headers. */
    val identityKey: String get() = listOf(
        sourceId.orEmpty(), url, userAgent.orEmpty(), referer.orEmpty(), authorization.orEmpty()
    ).joinToString("\u001f") { "${it.length}:$it" }
}
data class ParsedChannel(val name: String, val group: String, val routes: List<ParsedRoute>) {
    val route: ParsedRoute get() = routes.first()
}
data class CmsCategory(val id: String, val name: String)
data class CmsVodItem(
    val id: String,
    val name: String,
    val year: Int = 0,
    val remarks: String = "",
    val posterUrl: String = "",
    val score: String = ""
)
data class CmsEpisodeLine(val lineName: String, val episodes: List<Pair<String, String>>)

/** Parses common IPTV M3U and TXT/#genre# playlists and merges duplicate channel names into failover routes. */
object LiveSourceParser {
    private fun normalizeChannelName(value: String): String {
        val name = value.replace(Regex("\\s+"), "").replace(Regex("(高清|超清|FHD|HD|4K|备用)$", RegexOption.IGNORE_CASE), "")
        return when {
            name.matches(Regex("(?i)CCTV[-_ ]?5\\+?")) -> if (name.contains("+")) "CCTV-5+" else "CCTV-5"
            name.matches(Regex("(?i)CCTV[-_ ]?\\d{1,2}")) -> "CCTV-" + name.filter { it.isDigit() }
            name.equals("RTHK31", true) || name.equals("港台31") -> "香港31台"
            name.equals("RTHK32", true) || name.equals("港台32") -> "香港32台"
            name.equals("TVB新闻", true) || name.equals("TVB News", true) -> "无线新闻台"
            else -> name
        }
    }

    private fun normalizeLiveGroup(raw: String, name: String): String {
        val value = "$raw $name"
        return when {
            name.matches(Regex("(?i)CCTV-5\\+?")) ||
                Regex("广东体育|五星体育|纬来体育|东森体育|ELTA体育|Now Sports|劲爆体育").containsMatchIn(name) -> "🏅 体育频道"
            Regex("足球|篮球|赛事").containsMatchIn(raw) ||
                Regex("英超|西甲|意甲|德甲|法甲|欧冠|亚冠|世界杯|欧洲杯|NBA赛事|CBA赛事").containsMatchIn(name) -> "⚽ 赛事直播"
            Regex("体育").containsMatchIn(raw) -> "🏅 体育频道"
            Regex("港澳|香港|澳门|台湾|港台|TVB|TVBS|东森|纬来|东森综合|纬来综合|无线新闻|Now News|星空|凤凰").containsMatchIn(value) -> "🌏 国际频道"
            name.matches(Regex("(?i)CCTV-\\d{1,2}")) || Regex("央视频道|央视").containsMatchIn(raw) -> "📺 央视频道"
            Regex("卫视").containsMatchIn(raw) || name.endsWith("卫视") || name.startsWith("河南都市") || name.startsWith("河南梨园") -> "📡 卫视频道"
            else -> ""
        }
    }

    fun parse(text: String, sourceId: String? = null): List<ParsedChannel> {
        require(text.isNotBlank()) { "订阅内容为空" }
        val single = text.trim().removePrefix("\uFEFF")
        if ((single.startsWith("http://", true) || single.startsWith("https://", true)) &&
            !single.contains('\n') && !single.contains('\r')) {
            val path = runCatching { java.net.URL(single).path.lowercase() }.getOrDefault(single.substringBefore('?').lowercase())
            if (listOf(".m3u8", ".mp4", ".flv", ".ts", ".m4v", ".mpd", ".mov", ".mkv").any { path.endsWith(it) }) {
                return listOf(ParsedChannel("快速测试直播", "快速测试", listOf(ParsedRoute(single, sourceId = sourceId))))
            }
        }
        val channels = linkedMapOf<String, MutableList<ParsedRoute>>()
        val metadata = linkedMapOf<String, Pair<String, String>>()
        var pendingName = ""
        var group = "未分类"
        var userAgent: String? = null
        var referer: String? = null

        fun add(nameValue: String, urlValue: String) {
            val url = urlValue.trim().trim('"', '\'')
            if (!(url.startsWith("http://", true) || url.startsWith("https://", true))) return
            val name = normalizeChannelName(nameValue.trim().ifBlank { url.substringAfterLast('/').substringBefore('?').ifBlank { "未命名频道" } })
            val key = name.lowercase().replace(Regex("[\\s_\\-—:：]+"), "").replace(Regex("高清|超清|HD|FHD|4K|备用", RegexOption.IGNORE_CASE), "")
            val routes = channels.getOrPut(key) { mutableListOf() }
            val route = ParsedRoute(url, userAgent?.takeIf { it.isNotBlank() }, referer?.takeIf { it.isNotBlank() }, sourceId = sourceId)
            if (routes.none { it.identityKey == route.identityKey }) routes += route
            if (key !in metadata) metadata[key] = normalizeLiveGroup(group, name) to name
            pendingName = ""
            userAgent = null
            referer = null
        }

        text.removePrefix("\uFEFF").lineSequence().forEach { raw ->
            val line = raw.trim()
            if (line.isEmpty()) return@forEach
            when {
                line.startsWith("#EXTINF", true) -> {
                    pendingName = line.substringAfterLast(',', "").trim().ifBlank { "未命名频道" }
                    group = Regex("""group-title=["']([^"']*)["']""", RegexOption.IGNORE_CASE)
                        .find(line)?.groupValues?.get(1)?.ifBlank { "未分类" } ?: "未分类"
                }
                line.startsWith("#EXTVLCOPT:", true) -> {
                    val option = line.substringAfter(':')
                    when {
                        option.startsWith("http-user-agent=", true) -> userAgent = option.substringAfter('=').trim().trim('"', '\'')
                        option.startsWith("http-referrer=", true) || option.startsWith("http-referer=", true) ->
                            referer = option.substringAfter('=').trim().trim('"', '\'')
                    }
                }
                line.contains("#genre#", true) -> {
                    group = line.substringBefore(',').trim().ifBlank { "未分类" }
                    pendingName = ""
                    userAgent = null
                    referer = null
                }
                line.startsWith("#") -> Unit
                line.contains(',') -> {
                    val name = line.substringBefore(',').trim()
                    val value = line.substringAfter(',').trim()
                    if (value.startsWith("http://", true) || value.startsWith("https://", true)) add(name, value)
                }
                line.startsWith("http://", true) || line.startsWith("https://", true) -> add(pendingName, line)
            }
        }
        return channels.mapNotNull { (key, routes) ->
            val (channelGroup, name) = metadata[key] ?: return@mapNotNull null
            if (routes.isEmpty()) null else ParsedChannel(name, channelGroup, routes.toList())
        }
    }
}

/** Compatibility facade retained for callers from earlier VELA revisions. */
object M3UParser {
    fun parse(text: String, sourceId: String? = null): List<ParsedChannel> = LiveSourceParser.parse(text, sourceId)
}

object CmsJsonParser {
    private fun rows(value: Any?): List<JSONObject> = when (value) {
        is JSONArray -> (0 until value.length()).mapNotNull { value.optJSONObject(it) }
        is JSONObject -> {
            val nested = value.opt("list") ?: value.opt("data") ?: value.opt("vod")
            if (nested === value) emptyList() else rows(nested)
        }
        else -> emptyList()
    }

    fun categories(json: String): List<CmsCategory> {
        val root = JSONObject(json)
        return rows(root.opt("class") ?: root.opt("class_list") ?: root.opt("data")).mapNotNull {
            val id = it.optString("type_id", it.optString("id"))
            val name = it.optString("type_name", it.optString("name"))
            if (id.isBlank() || name.isBlank()) null else CmsCategory(id, name)
        }
    }

    fun searchResults(json: String): List<CmsVodItem> {
        val root = JSONObject(json)
        return rows(root.opt("list") ?: root.opt("data") ?: root.optJSONObject("data")?.opt("list")).mapNotNull {
            val id = it.optString("vod_id", it.optString("id"))
            val name = it.optString("vod_name", it.optString("name"))
            if (id.isBlank() || name.isBlank()) null else CmsVodItem(
                id, name, it.optString("vod_year").toIntOrNull() ?: 0,
                it.optString("vod_remarks"),
                it.optString("vod_pic", it.optString("vod_pic_thumb")),
                it.optString("vod_score")
            )
        }
    }

    fun detailLines(json: String): List<CmsEpisodeLine> {
        val root = JSONObject(json)
        val vod = rows(root.opt("list") ?: root.opt("data")).firstOrNull()
            ?: root.optJSONObject("data") ?: root
        val names = vod.optString("vod_play_from").split("\$\$\$")
        val urls = vod.optString("vod_play_url").split("\$\$\$")
        return urls.mapIndexedNotNull { index, raw ->
            val episodes = raw.split("#").mapNotNull { entry ->
                val pair = entry.split("\$", limit = 2)
                if (pair.size != 2 || pair[1].isBlank()) null else pair[0].trim() to pair[1].trim()
            }
            if (episodes.isEmpty()) null else CmsEpisodeLine(names.getOrNull(index) ?: "线路 ${index + 1}", episodes)
        }
    }
}

object SourceHttp {
    private const val DEFAULT_VELA_URL = "https://velatv.jiegex.workers.dev/live.m3u"
    private const val DEFAULT_SPORTS_URL = "https://velatv.jiegex.workers.dev/sports.m3u"
    private const val GITHUB_RAW_URL = "https://raw.githubusercontent.com/jiegex/jieiptv/main/JIEGEX-IPTV.m3u"
    private const val GITHUB_SPORTS_URL = "https://raw.githubusercontent.com/jiegex/jieiptv/main/VELA-SPORTS.m3u"
    private const val JSDELIVR_URL = "https://cdn.jsdelivr.net/gh/jiegex/jieiptv@main/JIEGEX-IPTV.m3u"

    fun get(url: String, timeoutMs: Int = 5000, allowCacheFirst: Boolean = true, sourceId: String? = null): String {
        if (allowCacheFirst) {
            val cached = readCache(url)
            if (!cached.isNullOrBlank()) {
                Thread({ runCatching { get(url, timeoutMs, allowCacheFirst = false, sourceId = sourceId) } }, "VELA-source-refresh")
                    .apply { isDaemon = true; start() }
                return cached
            }
        }
        val host = runCatching { java.net.URL(url).host.lowercase() }.getOrDefault("")
        val isPublicGithubRaw = host == "raw.githubusercontent.com" ||
            host == "raw.github.com" || host == "githubusercontent.com" ||
            host.endsWith(".githubusercontent.com")
        val candidates = linkedSetOf(url)
        if (url == DEFAULT_VELA_URL) candidates += GITHUB_RAW_URL
        if (url == DEFAULT_SPORTS_URL) candidates += GITHUB_SPORTS_URL
        if (url == DEFAULT_VELA_URL || url == DEFAULT_SPORTS_URL || isPublicGithubRaw) {
            val rawFallback = when (url) {
                DEFAULT_VELA_URL -> GITHUB_RAW_URL
                DEFAULT_SPORTS_URL -> GITHUB_SPORTS_URL
                else -> url
            }
            val rawPath = runCatching { java.net.URL(rawFallback).path.trim('/').split('/') }.getOrDefault(emptyList())
            val jsdelivrForUrl = if (rawPath.size >= 4) {
                "https://cdn.jsdelivr.net/gh/${rawPath[0]}/${rawPath[1]}@${rawPath[2]}/${rawPath.drop(3).joinToString("/")}"
            } else JSDELIVR_URL
            candidates += if (url == DEFAULT_VELA_URL) JSDELIVR_URL else jsdelivrForUrl
            candidates += "https://ghproxy.net/$rawFallback"
            candidates += "https://gh-proxy.com/$rawFallback"
        }

        var lastFailure: java.io.IOException? = null
        candidates.forEachIndexed { index, candidate ->
            try {
                val request = okhttp3.Request.Builder().url(candidate)
                    .header("User-Agent", "JIEGEX-VELA/0.1")
                    .header("Accept", "*/*")
                    .build()
                val client = NetworkCompat.httpClient(sourceId).newBuilder()
                    .connectTimeout(timeoutMs.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS)
                    .readTimeout(timeoutMs.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS)
                    .callTimeout(timeoutMs.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS)
                    .build()
                client.newCall(request).execute().use { response ->
                    if (response.isSuccessful) {
                        val body = response.body?.string().orEmpty()
                        if (body.isNotBlank() && !body.trimStart().startsWith("<!doctype html", true) &&
                            !body.trimStart().startsWith("<html", true)) {
                            writeCache(url, body)
                            return body
                        }
                        lastFailure = java.io.IOException("服务器返回空内容或 HTML 错误页")
                    } else {
                        lastFailure = java.io.IOException("HTTP ${response.code}: ${response.message}")
                    }
                }
            } catch (failure: java.io.IOException) {
                lastFailure = failure
            }
        }
        val cached = readCache(url)
        if (!cached.isNullOrBlank()) return cached
        val mirrorHint = if (candidates.size > 1) "（默认源、GitHub 原始源及国内加速镜像均失败）" else ""
        throw java.io.IOException("拉取失败$mirrorHint：${lastFailure?.message ?: "未知网络错误"}", lastFailure)
    }

    private fun writeCache(key: String, body: String) {
        if (body.toByteArray(Charsets.UTF_8).size > MAX_CACHE_BYTES) return
        runCatching {
            val target = NetworkCompat.sourceCacheFile(key) ?: return
            val temporary = java.io.File(target.parentFile, target.name + ".tmp")
            temporary.writeText(body, Charsets.UTF_8)
            if (!temporary.renameTo(target)) {
                target.writeText(body, Charsets.UTF_8)
                temporary.delete()
            }
        }
    }

    private fun readCache(key: String): String? = runCatching {
        val file = NetworkCompat.sourceCacheFile(key) ?: return null
        if (!file.isFile || file.length() !in 1..MAX_CACHE_BYTES.toLong()) return null
        file.readText(Charsets.UTF_8).takeIf { it.isNotBlank() }
    }.getOrNull()

    private const val MAX_CACHE_BYTES = 16 * 1024 * 1024
}

data class VerifiedCmsSource(val name: String, val api: String)

object VodManifestParser {
    fun healthSummary(json: String): List<String> {
        val root = JSONObject(json)
        val lines = mutableListOf<String>()
        val environment = root.optJSONObject("probeEnvironment")
        if (environment != null) lines += "探测环境：托管运行器（地区未假定）；未执行真实播放器首帧测试。"
        val providers = root.optJSONArray("providers")
        if (providers != null) for (index in 0 until providers.length()) {
            val provider = providers.optJSONObject(index) ?: continue
            val name = provider.optString("name").ifBlank { "未命名来源" }
            val config = provider.optString("configStatus", provider.optString("status", "unknown"))
            val sample = provider.optString("samplePlaybackStatus", "not-tested")
            val firstFrame = provider.optString("firstFrameStatus", "not-tested")
            val candidates = provider.optInt("candidateSites", 0)
            val readable = provider.optInt("mediaReadableSites", provider.optInt("cookieFreeSites", 0))
            val verified = provider.optInt("verifiedSites", 0)
            val stage = when {
                provider.optBoolean("requires_spider_jar") -> "依赖未启用的本地插件"
                config == "unreachable" -> "接口不可访问"
                verified > 0 && sample == "first-frame-verified" && firstFrame == "verified" -> "真实首帧已验证"
                readable > 0 -> "媒体字节样本可读，真实首帧待测"
                config == "reachable" -> "接口可访问，媒体与首帧待验证"
                else -> "候选待测"
            }
            lines += name + " · " + stage + " · 候选 " + candidates + " / 分类可读 " + provider.optInt("categoryReadableSites", 0) + " / 详情可读 " + provider.optInt("detailReadableSites", 0) + " / 播放地址 " + provider.optInt("playbackUrlSites", 0) + " / 字节样本 " + readable + " / 首帧 " + verified
            val pool = provider.optJSONArray("candidatePool")
            if (pool != null) for (candidateIndex in 0 until minOf(pool.length(), 5)) {
                val candidate = pool.optJSONObject(candidateIndex) ?: continue
                val candidateName = candidate.optString("name").ifBlank { "未命名候选" }
                val verification = candidate.optString("verificationStatus", "not-tested")
                val categoryStatus = candidate.optString("categoryStatus", "not-tested")
                val detailStatus = candidate.optString("detailStatus", "not-tested")
                val urlStatus = candidate.optString("playbackUrlStatus", "not-tested")
                val candidateStage = when (verification) {
                    "sample-verified", "first-frame-verified" -> "真实首帧已验证"
                    "media-sample-readable" -> "媒体字节样本可读，真实首帧待测"
                    "detail-unavailable-or-invalid", "detail-empty" -> "详情接口待验证"
                    "detail-has-no-playback-url" -> "未返回播放地址"
                    "list-unavailable-or-invalid", "list-empty" -> "分类列表待验证"
                    "not-tested" -> "候选尚未探测"
                    else -> "候选待核验"
                }
                lines += "  · " + candidateName + "： " + candidateStage + "（分类 " + categoryStatus + " / 详情 " + detailStatus + " / 播放地址 " + urlStatus + "）"
            }
        }
        val public = root.optJSONArray("publicCmsApis")
        if (public != null) for (index in 0 until public.length()) {
            val item = public.optJSONObject(index) ?: continue
            val name = item.optString("name").ifBlank { "公开 CMS" }
            val stage = if (item.optString("samplePlaybackStatus") == "first-frame-verified" && item.optString("firstFrameStatus") == "verified") "真实首帧已验证" else if (item.optString("mediaSampleStatus") == "byte-range-readable") "媒体字节样本可读，真实首帧待测" else "分类 / 详情 / 媒体待验证"
            lines += name + " · " + stage
        }
        return lines
    }

    fun parse(json: String): List<VerifiedCmsSource> {
        val root = JSONObject(json)
        val found = linkedMapOf<String, VerifiedCmsSource>()
        fun collect(rows: JSONArray?, providerName: String) {
            if (rows == null) return
            for (index in 0 until rows.length()) {
                val site = rows.optJSONObject(index) ?: continue
                val api = site.optString("api").trim()
                val status = site.optString("status")
                val playback = site.optString("samplePlaybackStatus")
                val firstFrame = site.optString("firstFrameStatus")
                if (status != "online" || playback != "first-frame-verified" || firstFrame != "verified") continue
                if (!api.startsWith("https://", true) && !api.startsWith("http://", true)) continue
                val name = site.optString("name").ifBlank { providerName.ifBlank { "公开 CMS" } }
                found.putIfAbsent(api, VerifiedCmsSource(name, api))
            }
        }
        val providers = root.optJSONArray("providers")
        if (providers != null) {
            for (index in 0 until providers.length()) {
                val provider = providers.optJSONObject(index) ?: continue
                collect(provider.optJSONArray("sites"), provider.optString("name"))
            }
        }
        collect(root.optJSONArray("publicCmsApis"), "公开 CMS")
        return found.values.toList()
    }
}

object CmsApiClient {
    private fun requestUrl(baseUrl: String, query: Map<String, String>): String {
        val separator = if (baseUrl.contains("?")) "&" else "?"
        val encoded = query.entries.joinToString("&") { (key, value) ->
            java.net.URLEncoder.encode(key, "UTF-8") + "=" + java.net.URLEncoder.encode(value, "UTF-8")
        }
        return baseUrl + separator + encoded
    }

    fun categories(baseUrl: String, sourceId: String? = null): List<CmsCategory> =
        CmsJsonParser.categories(SourceHttp.get(requestUrl(baseUrl, mapOf("ac" to "list")), sourceId = sourceId))

    fun search(baseUrl: String, keyword: String, sourceId: String? = null): List<CmsVodItem> =
        CmsJsonParser.searchResults(SourceHttp.get(requestUrl(baseUrl, mapOf("wd" to keyword)), sourceId = sourceId))

    fun categoryItems(baseUrl: String, categoryId: String, sourceId: String? = null): List<CmsVodItem> =
        CmsJsonParser.searchResults(SourceHttp.get(requestUrl(baseUrl, mapOf("ac" to "list", "t" to categoryId)), sourceId = sourceId))

    fun detail(baseUrl: String, vodId: String, sourceId: String? = null): List<CmsEpisodeLine> =
        CmsJsonParser.detailLines(SourceHttp.get(requestUrl(baseUrl, mapOf("ac" to "detail", "ids" to vodId)), sourceId = sourceId))
}
