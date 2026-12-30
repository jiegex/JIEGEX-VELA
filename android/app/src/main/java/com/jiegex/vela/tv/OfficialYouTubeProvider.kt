package com.jiegex.vela.tv

import android.net.Uri
import android.content.Context
import okhttp3.HttpUrl
import okhttp3.Request
import org.json.JSONObject
import java.io.IOException

data class YouTubeSearchResult(val title: String, val url: String, val uploader: String = "")

interface IYouTubeProvider {
    fun search(query: String, limit: Int = 30): List<YouTubeSearchResult>
    fun browse(category: String = "trending", limit: Int = 30): List<YouTubeSearchResult>
    fun isYouTubeUrl(url: String): Boolean
    fun videoId(url: String): String?
    fun myPlaylists(context: Context, limit: Int = 30): List<YouTubeSearchResult>
}

/**
 * Public YouTube discovery uses the VELA Worker. Private playlists keep their own OAuth flow.
 */
object OfficialYouTubeProvider : IYouTubeProvider {
    private val publicClient = okhttp3.OkHttpClient.Builder()
        .connectTimeout(5, java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(8, java.util.concurrent.TimeUnit.SECONDS)
        .callTimeout(10, java.util.concurrent.TimeUnit.SECONDS)
        .build()

    private fun publicSearch(query: String? = null, category: String? = null): List<YouTubeSearchResult> {
        val builder = HttpUrl.Builder().scheme("https").host("vela.jiegex.workers.dev")
            .addPathSegments("youtube/public/search")
        if (!query.isNullOrBlank()) builder.addQueryParameter("q", query.trim().take(100))
        else builder.addQueryParameter("category", category ?: "popular")
        val request = Request.Builder().url(builder.build()).header("Accept", "application/json").get().build()
        publicClient.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val code = runCatching { JSONObject(body).optJSONObject("error")?.optString("code") }.getOrNull()
                val message = when (code) {
                    "notConfigured" -> "YouTube 公共搜索服务尚未配置"
                    "quotaExceeded" -> "YouTube 搜索配额或访问频率已达到限制"
                    "keyInvalid" -> "YouTube 服务密钥暂不可用"
                    "networkUnavailable" -> "YouTube 搜索网络暂不可用"
                    "permissionDenied" -> "YouTube 服务当前无权访问"
                    else -> "YouTube 搜索失败（HTTP ${response.code}）"
                }
                throw IOException(message)
            }
            val items = JSONObject(body).optJSONArray("items") ?: return emptyList()
            return (0 until items.length()).mapNotNull { index ->
                val item = items.optJSONObject(index) ?: return@mapNotNull null
                val id = item.optString("videoId").takeIf { it.matches(Regex("[A-Za-z0-9_-]{11}")) } ?: return@mapNotNull null
                val title = item.optString("title").takeIf { it.isNotBlank() } ?: return@mapNotNull null
                YouTubeSearchResult(title, "https://www.youtube.com/watch?v=$id", item.optString("channelName"))
            }
        }
    }

    override fun search(query: String, limit: Int): List<YouTubeSearchResult> {
        require(query.isNotBlank()) { "搜索关键词不能为空" }
        return publicSearch(query = query)
    }

    override fun browse(category: String, limit: Int): List<YouTubeSearchResult> {
        val mapped = when (category) {
            "trending_music" -> "music"
            "trending_gaming" -> "classic"
            "documentary" -> "documentary"
            "classic" -> "classic"
            else -> "popular"
        }
        return publicSearch(category = mapped)
    }

    override fun myPlaylists(context: Context, limit: Int): List<YouTubeSearchResult> {
        val refreshToken = GoogleOAuthTokenStore.loadRefreshToken(context)
            ?: throw IllegalStateException("请先完成 Google 官方账号授权")
        val token = GoogleTvOAuthClient.refreshAccessToken(refreshToken)
        token.refreshToken?.let { GoogleOAuthTokenStore.saveRefreshToken(context, it) }
        val url = HttpUrl.Builder().scheme("https").host("www.googleapis.com")
            .addPathSegments("youtube/v3/playlists")
            .addQueryParameter("part", "snippet")
            .addQueryParameter("mine", "true")
            .addQueryParameter("maxResults", limit.coerceIn(1, 50).toString())
            .build()
        val request = Request.Builder().url(url).header("Authorization", "Bearer ${token.accessToken}").get().build()
        NetworkCompat.httpClient().newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw IOException("读取 YouTube 播放列表失败 (HTTP " + response.code + ")")
            val items = JSONObject(body).optJSONArray("items") ?: return emptyList()
            return (0 until items.length()).mapNotNull { index ->
                val item = items.optJSONObject(index) ?: return@mapNotNull null
                val id = item.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
                val title = item.optJSONObject("snippet")?.optString("title")?.takeIf { it.isNotBlank() }
                    ?: return@mapNotNull null
                YouTubeSearchResult(title, "https://www.youtube.com/playlist?list=$id")
            }
        }
    }

    override fun isYouTubeUrl(url: String): Boolean = videoId(url) != null

    override fun videoId(url: String): String? = runCatching {
        val uri = Uri.parse(url)
        val host = uri.host?.lowercase().orEmpty()
        if (host != "youtube.com" && host != "www.youtube.com" &&
            host != "m.youtube.com" && host != "youtu.be" && !host.endsWith(".youtube.com")) return null
        val candidate = when {
            host == "youtu.be" -> uri.lastPathSegment
            uri.path == "/watch" -> uri.getQueryParameter("v")
            uri.pathSegments.firstOrNull() in setOf("embed", "shorts", "live") -> uri.pathSegments.getOrNull(1)
            else -> null
        }
        candidate?.takeIf { it.matches(Regex("[A-Za-z0-9_-]{11}")) }
    }.getOrNull()
}
