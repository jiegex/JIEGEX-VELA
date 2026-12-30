package com.jiegex.vela.tv

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.security.MessageDigest
import java.net.URI
import java.util.concurrent.ConcurrentHashMap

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
    private val sessionCredentials = ConcurrentHashMap<String, Pair<String, String>>()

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
        require(url.length <= 4096) { "源地址过长" }
        require(NetworkCompat.isSubscriptionUrlAllowed(url, allowLanHttp)) {
            "源地址不符合安全准入：公网仅允许 HTTPS，客户局域网目标须显式授权"
        }
        val now = System.currentTimeMillis()
        val source = VelaSource(
            id = UUID.randomUUID().toString(), name = name.ifBlank { url.substringAfter("://").take(48) },
            kind = kind, enabled = true, config = JSONObject().put("url", url).put("allowLanHttp", allowLanHttp),
            createdAtMs = now, updatedAtMs = now
        )
        persist(all(true) + source)
        return source
    }

    @Synchronized fun addWebDav(
        name: String, url: String, username: String, password: String,
        allowLanHttp: Boolean = false, rememberCredentials: Boolean = false
    ): VelaSource {
        require(url.startsWith("https://") || url.startsWith("http://")) { "WebDAV 只接受 HTTP(S) 地址" }
        require(url.length <= 1800) { "WebDAV 地址过长" }
        val normalizedUrl = url.trim().trimEnd('/') + "/"
        require(NetworkCompat.isWebDavUrlAllowed(normalizedUrl, allowLanHttp)) {
            "WebDAV 仅允许连接客户自己的私有局域网 NAS；loopback、link-local、metadata 和混合 DNS 目标已拒绝"
        }

        // Encrypt before persisting the mount: a Keystore failure must leave no partial cloud entry.
        val config = JSONObject().put("url", normalizedUrl).put("allowLanHttp", allowLanHttp)
        if (rememberCredentials) {
            config.put("usernameEncrypted", SecureCredentialStore.encrypt(appContext, username))
            config.put("passwordEncrypted", SecureCredentialStore.encrypt(appContext, password))
            config.put("credentialEncryption", "AndroidKeyStore-RSA")
            config.put("credentialAddressHash", addressHash(normalizedUrl))
        }
        val now = System.currentTimeMillis()
        val source = VelaSource(
            id = UUID.randomUUID().toString(), name = name.ifBlank { "我的网盘" },
            kind = "WEBDAV", enabled = true, config = config, createdAtMs = now, updatedAtMs = now
        )
        persist(all(true) + source)
        if (!rememberCredentials) sessionCredentials[source.id] = username to password
        return source
    }

    @Synchronized fun saveWebDavCredentials(
        sourceId: String, address: String, username: String, password: String, remember: Boolean
    ) {
        val source = all(true).firstOrNull { it.id == sourceId && !it.isDeleted && it.kind == "WEBDAV" }
            ?: error("WebDAV 挂载不存在")
        require(addressHash(address) == addressHash(source.config.optString("url"))) {
            "授权地址与当前 NAS 挂载地址不一致"
        }
        require(NetworkCompat.isUrlAllowed(source.config.optString("url"), sourceId)) {
            "凭据仅允许保存给客户自家局域网 NAS"
        }
        val config = JSONObject(source.config.toString())
        if (remember) {
            config.put("usernameEncrypted", SecureCredentialStore.encrypt(appContext, username))
            config.put("passwordEncrypted", SecureCredentialStore.encrypt(appContext, password))
            config.put("credentialEncryption", "AndroidKeyStore-RSA")
            config.put("credentialAddressHash", addressHash(address))
            sessionCredentials.remove(sourceId)
        } else {
            config.remove("usernameEncrypted")
            config.remove("passwordEncrypted")
            config.remove("credentialEncryption")
            config.remove("credentialAddressHash")
            sessionCredentials[sourceId] = username to password
        }
        val updated = source.copy(config = config, updatedAtMs = System.currentTimeMillis())
        persist(all(true).map { if (it.id == sourceId) updated else it })
    }

    @Synchronized fun webDavCredentials(source: VelaSource): Pair<String, String>? {
        sessionCredentials[source.id]?.let { return it }
        val encryptedUser = source.config.optString("usernameEncrypted")
        val encryptedPassword = source.config.optString("passwordEncrypted")
        if (encryptedUser.isBlank() && encryptedPassword.isBlank() && source.config.optString("credentialAddressHash").isBlank()) return null
        return runCatching {
            val expected = source.config.optString("credentialAddressHash")
            val actual = addressHash(source.config.optString("url"))
            if (expected.isNotBlank() && expected != actual) error("保存的凭据与当前 NAS 地址不匹配")
            val user = SecureCredentialStore.decrypt(appContext, encryptedUser)
            val password = SecureCredentialStore.decrypt(appContext, encryptedPassword)
            if (expected.isBlank()) {
                val config = JSONObject(source.config.toString()).put("credentialAddressHash", actual)
                val updated = source.copy(config = config, updatedAtMs = System.currentTimeMillis())
                persist(all(true).map { if (it.id == source.id) updated else it })
            }
            user to password
        }.getOrElse {
            clearWebDavAuthorization(source.id)
            null
        }
    }

    @Synchronized fun clearWebDavAuthorization(sourceId: String) {
        sessionCredentials.remove(sourceId)
        val source = all(true).firstOrNull { it.id == sourceId && !it.isDeleted } ?: return
        val config = JSONObject(source.config.toString())
        config.remove("usernameEncrypted")
        config.remove("passwordEncrypted")
        config.remove("credentialEncryption")
        config.remove("credentialAddressHash")
        val updated = source.copy(config = config, updatedAtMs = System.currentTimeMillis())
        persist(all(true).map { if (it.id == sourceId) updated else it })
    }

    private fun addressHash(value: String): String {
        val uri = URI(value.trim())
        require(uri.scheme in listOf("http", "https") && !uri.host.isNullOrBlank()) { "NAS 地址无效" }
        val port = if (uri.port >= 0) uri.port else if (uri.scheme.equals("https", true)) 443 else 80
        val normalized = uri.scheme.lowercase() + "://" + uri.host.lowercase() + ":" + port + uri.path.trimEnd('/')
        return MessageDigest.getInstance("SHA-256").digest(normalized.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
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
