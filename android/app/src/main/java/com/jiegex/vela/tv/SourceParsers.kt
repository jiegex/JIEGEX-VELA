package com.jiegex.vela.tv

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class ParsedRoute(val url: String, val userAgent: String? = null, val referer: String? = null)
data class ParsedChannel(val name: String, val group: String, val route: ParsedRoute)
data class CmsCategory(val id: String, val name: String)
data class CmsVodItem(val id: String, val name: String, val year: Int = 0, val remarks: String = "")
data class CmsEpisodeLine(val lineName: String, val episodes: List<Pair<String, String>>)

object M3UParser {
    fun parse(text: String): List<ParsedChannel> {
        val result = mutableListOf<ParsedChannel>()
        var name = ""
        var group = "未分类"
        var userAgent: String? = null
        var referer: String? = null
        text.lineSequence().forEach { raw ->
            val line = raw.trim()
            when {
                line.startsWith("#EXTINF", true) -> {
                    name = line.substringAfterLast(',', "").trim().ifBlank { "未命名频道" }
                    group = Regex("""group-title=["']([^"']*)["']""", RegexOption.IGNORE_CASE)
                        .find(line)?.groupValues?.get(1)?.ifBlank { "未分类" } ?: "未分类"
                }
                line.startsWith("#EXTVLCOPT:", true) -> {
                    val option = line.substringAfter(':')
                    when {
                        option.startsWith("http-user-agent=", true) ->
                            userAgent = option.substringAfter('=').trim().trim('"')
                        option.startsWith("http-referrer=", true) || option.startsWith("http-referer=", true) ->
                            referer = option.substringAfter('=').trim().trim('"')
                    }
                }
                line.isNotEmpty() && !line.startsWith("#") && (line.startsWith("http://") || line.startsWith("https://")) -> {
                    result += ParsedChannel(name.ifBlank { line.substringAfterLast('/') }, group,
                        ParsedRoute(line, userAgent, referer))
                    name = ""; group = "未分类"; userAgent = null; referer = null
                }
            }
        }
        return result
    }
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
                it.optString("vod_remarks")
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
    fun get(url: String, timeoutMs: Int = 12000): String {
        val request = okhttp3.Request.Builder().url(url)
            .header("User-Agent", "JIEGEX-VELA/0.1")
            .build()
        val client = NetworkCompat.httpClient().newBuilder()
            .callTimeout(timeoutMs.toLong(), java.util.concurrent.TimeUnit.MILLISECONDS)
            .build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) error("HTTP ${response.code}: ${response.message}")
            return response.body?.string() ?: error("服务器返回空内容")
        }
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

    fun categories(baseUrl: String): List<CmsCategory> =
        CmsJsonParser.categories(SourceHttp.get(requestUrl(baseUrl, mapOf("ac" to "list"))))

    fun search(baseUrl: String, keyword: String): List<CmsVodItem> =
        CmsJsonParser.searchResults(SourceHttp.get(requestUrl(baseUrl, mapOf("wd" to keyword))))

    fun categoryItems(baseUrl: String, categoryId: String): List<CmsVodItem> =
        CmsJsonParser.searchResults(SourceHttp.get(requestUrl(baseUrl, mapOf("ac" to "list", "t" to categoryId))))

    fun detail(baseUrl: String, vodId: String): List<CmsEpisodeLine> =
        CmsJsonParser.detailLines(SourceHttp.get(requestUrl(baseUrl, mapOf("ac" to "detail", "ids" to vodId))))
}
