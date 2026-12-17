package com.jiegex.vela.tv

import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request
import org.schabi.newpipe.extractor.downloader.Response as ExtractorResponse
import org.schabi.newpipe.extractor.services.youtube.YoutubeService
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamType
import java.io.IOException
import java.util.concurrent.TimeUnit

data class YouTubeSearchResult(val title: String, val url: String, val uploader: String = "")

/** NewPipe bridge. Network calls must be executed off the main thread. */
object YouTubeExtractorClient {
    private const val YOUTUBE_SERVICE_ID = 0
    @Volatile private var initialized = false

    @Synchronized private fun ensureInitialized() {
        if (initialized) return
        NewPipe.init(object : Downloader() {
            override fun execute(request: Request): ExtractorResponse {
                val builder = okhttp3.Request.Builder().url(request.url())
                    .header("User-Agent", "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36")
                request.headers()?.forEach { (name, values) -> values.forEach { builder.addHeader(name, it) } }
                val bodyBytes = request.dataToSend()
                val body = bodyBytes?.toRequestBody(
                    request.headers()?.entries?.firstOrNull { it.key.equals("Content-Type", true) }?.value?.firstOrNull()?.toMediaTypeOrNull()
                )
                builder.method(request.httpMethod(), when (request.httpMethod().uppercase()) {
                    "GET", "HEAD" -> null
                    else -> body ?: ByteArray(0).toRequestBody(null)
                })
                val client = NetworkCompat.httpClient().newBuilder()
                    .connectTimeout(10, TimeUnit.SECONDS)
                    .readTimeout(15, TimeUnit.SECONDS)
                    .callTimeout(20, TimeUnit.SECONDS)
                    .build()
                client.newCall(builder.build()).execute().use { response ->
                    val headers = response.headers.toMultimap()
                    val text = response.body?.string().orEmpty()
                    return ExtractorResponse(response.code, response.message, headers, text, response.request.url.toString())
                }
            }
        })
        initialized = true
    }

    fun search(query: String, limit: Int = 30): List<YouTubeSearchResult> {
        ensureInitialized()
        val service = NewPipe.getService(YOUTUBE_SERVICE_ID) as? YoutubeService
            ?: NewPipe.getServiceByUrl("https://www.youtube.com") as YoutubeService
        val extractor = service.getSearchExtractor(service.searchQHFactory.fromQuery(query, emptyList(), "relevance"))
        extractor.fetchPage()
        return extractor.initialPage.items.asSequence()
            .filter { it.url.startsWith("https://www.youtube.com/watch") || it.url.startsWith("https://youtu.be/") }
            .take(limit.coerceIn(1, 50))
            .map { YouTubeSearchResult(it.name, it.url) }
            .toList()
    }

    fun browse(kioskId: String, limit: Int = 30): List<YouTubeSearchResult> {
        ensureInitialized()
        val service = NewPipe.getService(YOUTUBE_SERVICE_ID) as YoutubeService
        val extractor = service.kioskList.getExtractorById(kioskId, null)
        extractor.fetchPage()
        return extractor.initialPage.items.asSequence()
            .filter { it.url.startsWith("https://www.youtube.com/watch") || it.url.startsWith("https://youtu.be/") }
            .take(limit.coerceIn(1, 50))
            .map { YouTubeSearchResult(it.name, it.url) }
            .toList()
    }

    /** Returns a muxed video URL when possible; prefer <=720p to limit old-box memory/bandwidth. */
    fun resolvePlayableUrl(url: String): String {
        ensureInitialized()
        val info = StreamInfo.getInfo(url)
        // Live broadcasts should stay on the HLS manifest so Media3 keeps the
        // adaptive audio/video timeline together instead of selecting one rendition.
        if (info.streamType == StreamType.LIVE_STREAM) {
            info.hlsUrl.takeIf { it.isNotBlank() }?.let { return it }
        }
        // videoStreams are the muxed/progressive choices; keep video-only DASH
        // representations out of this URL path to avoid silent playback.
        val streams = info.videoStreams.orEmpty()
        val selected = streams.filter { it.url?.isNotBlank() == true }
            .sortedWith(compareBy<org.schabi.newpipe.extractor.stream.VideoStream> {
                if (it.height <= 720) 0 else 1
            }.thenByDescending { it.height })
            .firstOrNull()?.url
        return selected?.takeIf { it.isNotBlank() }
            ?: info.hlsUrl.takeIf { it.isNotBlank() }
            ?: info.dashMpdUrl.takeIf { it.isNotBlank() }
            ?: throw IOException("NewPipe 未提取到可播放的视频流")
    }

    fun isYouTubeUrl(url: String): Boolean = runCatching {
        val host = java.net.URL(url).host.lowercase()
        host == "youtu.be" || host == "youtube.com" || host.endsWith(".youtube.com")
    }.getOrDefault(false)
}
