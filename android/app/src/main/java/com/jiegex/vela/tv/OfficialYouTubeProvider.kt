package com.jiegex.vela.tv

import android.net.Uri
import android.content.Context
import com.jiegex.vela.tv.BuildConfig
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
 * Official YouTube Data API adapter. It never extracts or resolves media stream URLs.
 * Configure YOUTUBE_API_KEY as a Gradle property or environment variable and restrict
 * the key to this Android application and YouTube Data API v3 in Google Cloud Console.
 */
object OfficialYouTubeProvider : IYouTubeProvider {
    private fun apiKey(): String = BuildConfig.YOUTUBE_API_KEY.takeIf { it.isNotBlank() }
        ?: throw IllegalStateException("YouTube 官方 Data API 尚未配置 API Key；请在构建环境设置 YOUTUBE_API_KEY")

    override fun search(query: String, limit: Int): List<YouTubeSearchResult> {
        require(query.isNotBlank()) { "搜索关键词不能为空" }
        val url = HttpUrl.Builder().scheme("https").host("www.googleapis.com")
            .addPathSegments("youtube/v3/search")
            .addQueryParameter("part", "snippet")
            .addQueryParameter("type", "video")
            .addQueryParameter("maxResults", limit.coerceIn(1, 50).toString())
            .addQueryParameter("q", query)
            .addQueryParameter("key", apiKey())
            .build()
        return fetchItems(url)
    }

    override fun browse(category: String, limit: Int): List<YouTubeSearchResult> {
        val boundedLimit = limit.coerceIn(1, 50).toString()
        val builder = HttpUrl.Builder().scheme("https").host("www.googleapis.com")
        if (category == "live") {
            builder.addPathSegments("youtube/v3/search")
                .addQueryParameter("part", "snippet")
                .addQueryParameter("type", "video")
                .addQueryParameter("eventType", "live")
                .addQueryParameter("maxResults", boundedLimit)
        } else {
            builder.addPathSegments("youtube/v3/videos")
                .addQueryParameter("part", "snippet")
                .addQueryParameter("chart", "mostPopular")
                .addQueryParameter("regionCode", java.util.Locale.getDefault().country.ifBlank { "US" })
                .addQueryParameter("maxResults", boundedLimit)
            when (category) {
                "trending_gaming" -> builder.addQueryParameter("videoCategoryId", "20")
                "trending_music" -> builder.addQueryParameter("videoCategoryId", "10")
            }
        }
        builder.addQueryParameter("key", apiKey())
        return fetchItems(builder.build())
    }

    private fun fetchItems(url: HttpUrl): List<YouTubeSearchResult> {
        val request = Request.Builder().url(url).get().build()
        NetworkCompat.httpClient().newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = runCatching { JSONObject(body).optJSONObject("error")?.optString("message") }.getOrNull()
                throw IOException("YouTube Data API 请求失败 (${response.code})：${message ?: response.message}")
            }
            val items = JSONObject(body).optJSONArray("items") ?: return emptyList()
            return (0 until items.length()).mapNotNull { index ->
                val item = items.optJSONObject(index) ?: return@mapNotNull null
                val rawId = item.opt("id")
                val id = when (rawId) {
                    is JSONObject -> rawId.optString("videoId")
                    is String -> rawId
                    else -> ""
                }.takeIf { it.isNotBlank() && it != "null" } ?: return@mapNotNull null
                val snippet = item.optJSONObject("snippet") ?: return@mapNotNull null
                val title = snippet.optString("title").takeIf { it.isNotBlank() } ?: return@mapNotNull null
                YouTubeSearchResult(title, "https://www.youtube.com/watch?v=$id", snippet.optString("channelTitle"))
            }
        }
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
