package com.jiegex.vela.tv

import android.util.Base64
import android.util.Xml
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import org.xmlpull.v1.XmlPullParser
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

data class WebDavEntry(
    val name: String,
    val url: String,
    val isCollection: Boolean,
    val contentType: String = "",
    val sizeBytes: Long = 0L
) {
    val isPlayableMedia: Boolean
        get() = !isCollection && url.substringBefore('?').substringAfterLast('.', "").lowercase() in setOf(
            "mkv", "mp4", "m4v", "mov", "avi", "ts", "m2ts", "mpg", "mpeg", "webm", "m3u8", "mpd", "mp3", "flac", "m4a", "aac"
        )
}

/** Minimal RFC 4918 PROPFIND client for standard WebDAV and OpenList WebDAV mounts. */
object WebDavClient {
    private val propfindBody = """<?xml version="1.0" encoding="utf-8"?>
<d:propfind xmlns:d="DAV:">
  <d:prop>
    <d:displayname/><d:getcontenttype/><d:getcontentlength/><d:resourcetype/>
  </d:prop>
</d:propfind>""".trimIndent().toRequestBody("application/xml; charset=utf-8".toMediaType())

    fun list(baseUrl: String, username: String, password: String, sourceId: String? = null): List<WebDavEntry> {
        val normalized = baseUrl.trim().trimEnd('/') + "/"
        if (!NetworkCompat.isUrlAllowed(normalized, sourceId)) {
            throw java.io.IOException("WebDAV 仅允许连接客户自己的局域网 HTTP/HTTPS 地址")
        }
        val requestBuilder = Request.Builder()
            .url(normalized)
            .header("Depth", "1")
            .header("Content-Type", "application/xml; charset=utf-8")
            .header("Accept", "application/xml")
        if (username.isNotBlank() || password.isNotBlank()) {
            requestBuilder.header("Authorization", basicAuth(username, password))
        }
        val request = requestBuilder.method("PROPFIND", propfindBody).build()
        NetworkCompat.httpClient(sourceId).newCall(request).execute().use { response ->
            if (response.code != 207 && !response.isSuccessful) {
                throw java.io.IOException("WebDAV HTTP ${response.code}: ${response.message}")
            }
            val xml = response.body?.string().orEmpty()
            if (xml.isBlank()) throw java.io.IOException("WebDAV 返回空目录")
            val entries = parseMultiStatus(normalized, xml)
            if (entries.any { !NetworkCompat.isUrlAllowed(it.url, sourceId) }) {
                throw java.io.IOException("WebDAV 目录包含非客户局域网目标，已拒绝加载")
            }
            return entries
        }
    }

    fun download(url: String, username: String, password: String, sourceId: String, destination: java.io.File) {
        if (!NetworkCompat.isUrlAllowed(url, sourceId)) {
            throw java.io.IOException("WebDAV 下载目标不属于客户局域网")
        }
        val builder = Request.Builder().url(url).get()
        if (username.isNotBlank() || password.isNotBlank()) {
            builder.header("Authorization", basicAuth(username, password))
        }
        NetworkCompat.httpClient(sourceId).newCall(builder.build()).execute().use { response ->
            if (!response.isSuccessful) throw java.io.IOException("WebDAV 下载失败 HTTP ${response.code}")
            val body = response.body ?: throw java.io.IOException("WebDAV 下载响应为空")
            destination.parentFile?.let { if (!it.exists() && !it.mkdirs()) throw java.io.IOException("无法创建下载目录") }
            body.byteStream().use { input ->
                destination.outputStream().buffered().use { output -> input.copyTo(output) }
            }
        }
    }

    fun basicAuthHeader(username: String, password: String): String = basicAuth(username, password)

    private fun basicAuth(username: String, password: String): String =
        "Basic " + Base64.encodeToString(
            "$username:$password".toByteArray(StandardCharsets.UTF_8),
            Base64.NO_WRAP
        )

    private fun parseMultiStatus(baseUrl: String, xml: String): List<WebDavEntry> {
        val base = URI(baseUrl)
        val parser = Xml.newPullParser()
        parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, true)
        parser.setInput(xml.reader())
        val entries = mutableListOf<WebDavEntry>()
        var event = parser.eventType
        var inResponse = false
        var href = ""
        var displayName = ""
        var contentType = ""
        var size = 0L
        var isCollection = false
        while (event != XmlPullParser.END_DOCUMENT) {
            when (event) {
                XmlPullParser.START_TAG -> when (parser.name.substringAfter(':').lowercase()) {
                    "response" -> {
                        inResponse = true
                        href = ""
                        displayName = ""
                        contentType = ""
                        size = 0L
                        isCollection = false
                    }
                    "href" -> if (inResponse) href = parser.nextText()
                    "displayname" -> if (inResponse) displayName = parser.nextText()
                    "getcontenttype" -> if (inResponse) contentType = parser.nextText()
                    "getcontentlength" -> if (inResponse) size = parser.nextText().toLongOrNull() ?: 0L
                    "collection" -> if (inResponse) isCollection = true
                }
                XmlPullParser.END_TAG -> if (parser.name.substringAfter(':').equals("response", true) && inResponse) {
                    runCatching {
                        val resolved = base.resolve(href).normalize()
                        require(resolved.scheme == base.scheme && resolved.host == base.host) {
                            "WebDAV 返回了跨主机路径，已拒绝"
                        }
                        val basePath = base.path.trimEnd('/')
                        require(resolved.path == basePath || resolved.path.startsWith("$basePath/")) {
                            "WebDAV 返回了挂载目录之外的路径，已拒绝"
                        }
                        val resolvedUrl = resolved.toString()
                        if (resolvedUrl.trimEnd('/') != baseUrl.trimEnd('/')) {
                            val fallbackName = URLDecoder.decode(
                                resolved.path.trimEnd('/').substringAfterLast('/'), "UTF-8"
                            )
                            entries += WebDavEntry(
                                name = displayName.ifBlank { fallbackName },
                                url = resolvedUrl,
                                isCollection = isCollection,
                                contentType = contentType,
                                sizeBytes = size
                            )
                        }
                    }
                    inResponse = false
                }
            }
            event = parser.next()
        }
        return entries.sortedWith(compareByDescending<WebDavEntry> { it.isCollection }.thenBy { it.name.lowercase() })
    }
}
