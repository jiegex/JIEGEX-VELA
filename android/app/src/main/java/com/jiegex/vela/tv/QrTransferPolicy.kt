package com.jiegex.vela.tv

import java.net.URI
import java.net.URLDecoder

/** Strict URL gate for QR-imported resource descriptors; it never fetches or executes remote content. */
internal object QrTransferPolicy {
    fun validateUrl(value: String): String {
        val raw = value.trim()
        require(raw.length in 8..4096) { "URL length rejected" }
        val parsed = URI(raw)
        val scheme = parsed.scheme?.lowercase()
        require(scheme == "http" || scheme == "https") { "Only HTTP(S) URLs are accepted" }
        require(!parsed.host.isNullOrBlank() && parsed.rawUserInfo == null) { "URL authority rejected" }
        val credentialQueryKeys = setOf("username", "user", "password", "passwd", "pwd")
        val embedsCredentials = parsed.rawQuery.orEmpty().split('&').any { part ->
            val key = runCatching { URLDecoder.decode(part.substringBefore('='), "UTF-8") }
                .getOrDefault("").lowercase()
            key in credentialQueryKeys
        }
        require(!embedsCredentials) { "Credentials must not be embedded in the URL" }
        val path = parsed.rawPath.orEmpty().lowercase()
        require(listOf(".jar", ".js", ".mjs", ".dex", ".apk").none { path.endsWith(it) }) {
            "Executable resource type rejected"
        }
        val containsSpiderType = parsed.rawQuery.orEmpty().split('&').any { part ->
            val pair = part.split('=', limit = 2)
            val key = runCatching { URLDecoder.decode(pair[0], "UTF-8") }.getOrDefault("")
            val queryValue = runCatching {
                URLDecoder.decode(pair.getOrElse(1) { "" }, "UTF-8")
            }.getOrDefault("")
            key.equals("type", ignoreCase = true) && queryValue == "3"
        }
        require(!containsSpiderType) { "Spider/JAR source type rejected" }
        return raw
    }
}
