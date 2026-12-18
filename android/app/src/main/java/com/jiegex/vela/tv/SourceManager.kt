package com.jiegex.vela.tv

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

data class VelaSource(
    val schemaVersion: String = "1.0.0",
    val id: String,
    val name: String,
    val kind: String,
    val enabled: Boolean,
    val config: JSONObject,
    val createdAtMs: Long,
    val updatedAtMs: Long,
    val isDeleted: Boolean = false
) {
    fun toJson() = JSONObject().apply {
        put("schemaVersion", schemaVersion); put("id", id); put("name", name)
        put("kind", kind); put("enabled", enabled); put("config", config)
        put("createdAtMs", createdAtMs); put("updatedAtMs", updatedAtMs)
        put("isDeleted", isDeleted)
    }
}

class SourceManager(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = context.getSharedPreferences("vela_source_manager", Context.MODE_PRIVATE)

    @Synchronized fun all(includeDeleted: Boolean = false): List<VelaSource> {
        val array = runCatching { JSONArray(prefs.getString("sources", "[]")) }.getOrElse { JSONArray() }
        return (0 until array.length()).mapNotNull { i ->
            runCatching {
                val o = array.getJSONObject(i)
                VelaSource(
                    id = o.getString("id"), name = o.getString("name"), kind = o.getString("kind"),
                    enabled = o.getBoolean("enabled"), config = o.optJSONObject("config") ?: JSONObject(),
                    createdAtMs = o.getLong("createdAtMs"), updatedAtMs = o.getLong("updatedAtMs"),
                    isDeleted = o.optBoolean("isDeleted", false)
                )
            }.getOrNull()
        }.filter { includeDeleted || !it.isDeleted }
    }

    @Synchronized fun add(name: String, kind: String, url: String, allowLanHttp: Boolean = false): VelaSource {
        require(kind in setOf("M3U", "CMS_JSON"))
        require(url.startsWith("https://") || url.startsWith("http://")) { "只接受 HTTP(S) 地址" }
        val now = System.currentTimeMillis()
        val source = VelaSource(
            id = UUID.randomUUID().toString(), name = name.ifBlank { url.substringAfter("://").take(48) },
            kind = kind, enabled = true, config = JSONObject().put("url", url).put("allowLanHttp", allowLanHttp),
            createdAtMs = now, updatedAtMs = now
        )
        persist(all(true) + source)
        return source
    }

    @Synchronized fun addWebDav(name: String, url: String, username: String, password: String, allowLanHttp: Boolean = false): VelaSource {
        require(url.startsWith("https://") || url.startsWith("http://")) { "WebDAV 只接受 HTTP(S) 地址" }
        require(url.length <= 1800) { "WebDAV 地址过长" }
        val now = System.currentTimeMillis()
        val config = JSONObject()
            .put("url", url.trim().trimEnd('/') + "/")
            .put("usernameEncrypted", SecureCredentialStore.encrypt(appContext, username))
            .put("passwordEncrypted", SecureCredentialStore.encrypt(appContext, password))
            .put("credentialEncryption", "AndroidKeyStore-RSA")
            .put("allowLanHttp", allowLanHttp)
        val source = VelaSource(
            id = UUID.randomUUID().toString(),
            name = name.ifBlank { "我的网盘" },
            kind = "WEBDAV",
            enabled = true,
            config = config,
            createdAtMs = now,
            updatedAtMs = now
        )
        persist(all(true) + source)
        return source
    }

    @Synchronized fun allowsLanHttp(id: String?): Boolean = id?.let { sourceId ->
        all(includeDeleted = true).firstOrNull { it.id == sourceId && !it.isDeleted }
            ?.config?.optBoolean("allowLanHttp", false) == true
    } ?: false

    @Synchronized fun setLanHttpAllowed(id: String, allowed: Boolean): VelaSource {
        val source = all(includeDeleted = true).firstOrNull { it.id == id && !it.isDeleted } ?: error("订阅源不存在")
        val config = JSONObject(source.config.toString()).put("allowLanHttp", allowed)
        val next = source.copy(config = config, updatedAtMs = System.currentTimeMillis())
        persist(all(true).map { if (it.id == id) next else it })
        return next
    }

    @Synchronized fun setEnabled(id: String, enabled: Boolean) = mutate(id) {
        copy(enabled = enabled, updatedAtMs = System.currentTimeMillis())
    }

    @Synchronized fun softDelete(id: String) = mutate(id) {
        copy(enabled = false, isDeleted = true, updatedAtMs = System.currentTimeMillis())
    }

    @Synchronized fun hardDelete(id: String) {
        persist(all(true).filterNot { it.id == id })
    }

    @Synchronized fun updateUrl(id: String, url: String): VelaSource {
        require(url.startsWith("https://") || url.startsWith("http://")) { "只接受 HTTP(S) 地址" }
        require(url.length <= 1800) { "源地址过长" }
        val source = all(true).firstOrNull { it.id == id } ?: error("订阅源不存在")
        require(source.kind in setOf("M3U", "CMS_JSON", "VOD_MANIFEST")) { "此类订阅源不支持地址覆盖" }
        val next = source.copy(
            config = JSONObject(source.config.toString()).put("url", url.trim()),
            updatedAtMs = System.currentTimeMillis()
        )
        persist(all(true).map { if (it.id == id) next else it })
        return next
    }

    @Synchronized fun updateRefreshResult(id: String, status: String, channelCount: Int? = null, error: String? = null) = mutate(id) {
        val next = JSONObject(config.toString())
            .put("lastCheckedAtMs", System.currentTimeMillis())
            .put("lastRefreshStatus", status)
        if (channelCount != null) next.put("lastChannelCount", channelCount)
        if (error != null) next.put("lastRefreshError", error.take(500)) else next.remove("lastRefreshError")
        copy(config = next, updatedAtMs = System.currentTimeMillis())
    }

    @Synchronized fun updateRefreshTime(id: String) = updateRefreshResult(id, "成功")

    /** Installs the three official VELA endpoints once; user enable/disable and custom sources are preserved. */
    @Synchronized fun ensureDefaultSources(): VelaSource {
        val defaults = listOf(
            Triple("vela-default-velatv-live", "VELATV 直播总源", "https://velatv.jiegex.workers.dev/live.m3u") to "M3U",
            Triple("vela-default-velatv-sports", "VELATV 体育赛事源", "https://velatv.jiegex.workers.dev/sports.m3u") to "M3U",
            Triple("vela-default-vod-catalog", "VELA 影视源目录", "https://vela.jiegex.workers.dev/vod.json") to "VOD_MANIFEST"
        )
        val stored = all(true).toMutableList()
        defaults.forEach { (entry, kind) ->
            val (id, name, url) = entry
            val index = stored.indexOfFirst { it.id == id || it.config.optString("url") == url }
            if (index < 0) {
                val now = System.currentTimeMillis()
                stored += VelaSource(
                    id = id, name = name, kind = kind, enabled = true,
                    config = JSONObject().put("url", url).put("builtIn", true),
                    createdAtMs = now, updatedAtMs = now
                )
            } else {
                val existing = stored[index]
                // Migrate only the known old built-in live URL. Never overwrite a user's custom URL.
                if (id == DEFAULT_LIVE_ID && existing.id == id &&
                    existing.config.optString("url") == OLD_LIVE_URL) {
                    stored[index] = existing.copy(
                        config = JSONObject(existing.config.toString()).put("url", url),
                        updatedAtMs = System.currentTimeMillis()
                    )
                }
            }
        }
        persist(stored)
        return stored.first { it.id == DEFAULT_LIVE_ID || it.config.optString("url") == DEFAULT_LIVE_URL }
    }

    companion object {
        private const val DEFAULT_LIVE_ID = "vela-default-velatv-live"
        private const val OLD_LIVE_URL = "https://velatv.jiegex.workers.dev/JIEGEX-IPTV.m3u"
        private const val DEFAULT_LIVE_URL = "https://velatv.jiegex.workers.dev/live.m3u"
    }

    private fun mutate(id: String, transform: VelaSource.() -> VelaSource) {
        persist(all(true).map { if (it.id == id) it.transform() else it })
    }

    private fun persist(sources: List<VelaSource>) {
        val array = JSONArray()
        sources.forEach { array.put(it.toJson()) }
        check(prefs.edit().putString("sources", array.toString()).commit()) { "源配置保存失败" }
    }
}
