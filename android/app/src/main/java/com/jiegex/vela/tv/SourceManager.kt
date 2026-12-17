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

    @Synchronized fun add(name: String, kind: String, url: String): VelaSource {
        require(kind in setOf("M3U", "CMS_JSON", "WEBDAV"))
        require(url.startsWith("https://") || url.startsWith("http://")) { "只接受 HTTP(S) 地址" }
        val now = System.currentTimeMillis()
        val source = VelaSource(
            id = UUID.randomUUID().toString(), name = name.ifBlank { url.substringAfter("://").take(48) },
            kind = kind, enabled = true, config = JSONObject().put("url", url),
            createdAtMs = now, updatedAtMs = now
        )
        persist(all(true) + source)
        return source
    }

    @Synchronized fun addWebDav(name: String, url: String, username: String, password: String): VelaSource {
        require(url.startsWith("https://") || url.startsWith("http://")) { "WebDAV 只接受 HTTP(S) 地址" }
        require(url.length <= 1800) { "WebDAV 地址过长" }
        val now = System.currentTimeMillis()
        val config = JSONObject()
            .put("url", url.trim().trimEnd('/') + "/")
            .put("usernameEncrypted", SecureCredentialStore.encrypt(appContext, username))
            .put("passwordEncrypted", SecureCredentialStore.encrypt(appContext, password))
            .put("credentialEncryption", "AndroidKeyStore-RSA")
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

    @Synchronized fun setEnabled(id: String, enabled: Boolean) = mutate(id) {
        copy(enabled = enabled, updatedAtMs = System.currentTimeMillis())
    }

    @Synchronized fun softDelete(id: String) = mutate(id) {
        copy(enabled = false, isDeleted = true, updatedAtMs = System.currentTimeMillis())
    }

    @Synchronized fun hardDelete(id: String) {
        persist(all(true).filterNot { it.id == id })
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

    /** Installs the built-in VELA live list once without overwriting user sources or preferences. */
    @Synchronized fun ensureDefaultSources(): VelaSource {
        val defaultUrl = "https://velatv.jiegex.workers.dev/JIEGEX-IPTV.m3u"
        val existing = all(true).firstOrNull {
            it.config.optString("url") == defaultUrl || it.id == DEFAULT_SOURCE_ID
        }
        if (existing != null) return existing
        val now = System.currentTimeMillis()
        val source = VelaSource(
            id = DEFAULT_SOURCE_ID,
            name = "VELATV 高速直播源",
            kind = "M3U",
            enabled = true,
            config = JSONObject().put("url", defaultUrl).put("builtIn", true),
            createdAtMs = now,
            updatedAtMs = now
        )
        persist(all(true) + source)
        return source
    }

    companion object {
        private const val DEFAULT_SOURCE_ID = "vela-default-velatv-live"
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
