package com.jiegex.vela.tv

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import org.json.JSONObject
import java.security.MessageDigest
import java.text.Normalizer
import java.util.Locale

data class BlockedRouteRecord(val channelHash: String, val routeHash: String, val reason: String, val blockedAtMs: Long)

/** Local-only route preference and reversible channel+route blocklist. No IP lookup or upload. */
class RoutePreferenceStore(context: Context) {
    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences("vela_route_preferences", Context.MODE_PRIVATE)

    fun networkBucket(): String {
        val manager = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return "general/unknown"
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val network = manager.activeNetwork ?: return@runCatching "general/unknown"
                val caps = manager.getNetworkCapabilities(network) ?: return@runCatching "general/unknown"
                when {
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "general/unknown"
                    caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
                    else -> "general/unknown"
                }
            } else {
                @Suppress("DEPRECATION")
                when (manager.activeNetworkInfo?.type) {
                    ConnectivityManager.TYPE_WIFI -> "wifi"
                    ConnectivityManager.TYPE_MOBILE -> "general/unknown"
                    ConnectivityManager.TYPE_ETHERNET -> "ethernet"
                    else -> "general/unknown"
                }
            }
        }.getOrDefault("general/unknown")
    }

    private fun digest(value: String): String {
        val bytes = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(Locale.ROOT, it) }
    }
    private fun channelHash(channelId: String): String {
        val normalized = Normalizer.normalize(channelId.trim(), Normalizer.Form.NFKC)
            .lowercase(Locale.ROOT).replace(Regex("[\\s\\p{Punct}，。！？、：；（）【】《》“”‘’]+"), "")
        require(normalized.isNotBlank()) { "频道标识不能为空" }
        return digest(normalized)
    }
    private fun routeHash(routeUrl: String): String {
        require(routeUrl.startsWith("http://", true) || routeUrl.startsWith("https://", true)) { "线路必须是 HTTP(S) 地址" }
        return digest(routeUrl.trim())
    }
    private fun routeHash(route: ParsedRoute): String {
        require(route.url.startsWith("http://", true) || route.url.startsWith("https://", true)) { "线路必须是 HTTP(S) 地址" }
        return digest(route.identityKey)
    }
    private fun manualRouteKey(channel: String, bucket: String) = "manual-route:" + channel + ":" + bucket
    private fun automaticRouteKey(channel: String, bucket: String) = "automatic-success:" + channel + ":" + bucket
    private fun automaticRouteAtKey(channel: String, bucket: String) = "automatic-success-at:" + channel + ":" + bucket
    private fun blockKey(channel: String, route: String) = "blocked:" + channel + ":" + route

    private fun preferenceSnapshot(channel: String, bucket: String) = RoutePreferenceSnapshot(
        manualRouteHash = prefs.getString(manualRouteKey(channel, bucket), null),
        automaticSuccessHash = prefs.getString(automaticRouteKey(channel, bucket), null),
        automaticSuccessAtMs = prefs.getLong(automaticRouteAtKey(channel, bucket), 0L)
    )

    private fun persistPreferenceSnapshot(channel: String, bucket: String, snapshot: RoutePreferenceSnapshot) {
        val editor = prefs.edit()
        val manualKey = manualRouteKey(channel, bucket)
        val automaticKey = automaticRouteKey(channel, bucket)
        val automaticAtKey = automaticRouteAtKey(channel, bucket)
        if (snapshot.manualRouteHash.isNullOrBlank()) editor.remove(manualKey)
        else editor.putString(manualKey, snapshot.manualRouteHash)
        if (snapshot.automaticSuccessHash.isNullOrBlank()) {
            editor.remove(automaticKey).remove(automaticAtKey)
        } else {
            editor.putString(automaticKey, snapshot.automaticSuccessHash)
                .putLong(automaticAtKey, snapshot.automaticSuccessAtMs)
        }
        editor.apply()
    }

    /** Clear only the current network bucket's explicit pin when automatic failover takes over. */
    fun clearManualLock(channelId: String) {
        val channel = channelHash(channelId)
        prefs.edit().remove(manualRouteKey(channel, networkBucket())).apply()
    }

    fun orderRoutes(channelId: String, urls: List<String>): List<String> {
        val channel = channelHash(channelId)
        val bucket = networkBucket()
        val available = urls.distinct().filter { url ->
            runCatching { !isBlocked(channel, routeHash(url)) }.getOrDefault(false)
        }
        val hashes = available.mapNotNull { url -> runCatching { routeHash(url) }.getOrNull() }.toSet()
        val preferredHash = RoutePreferencePolicy.preferredHash(preferenceSnapshot(channel, bucket), hashes, System.currentTimeMillis())
        val preferred = available.firstOrNull { url -> runCatching { routeHash(url) == preferredHash }.getOrDefault(false) }
        return if (preferred == null) available else listOf(preferred) + available.filterNot { it == preferred }
    }

    /** True only when this exact route identity is the user's persisted explicit pin. */
    fun isManualRoutePinned(channelId: String, route: ParsedRoute): Boolean {
        val channel = channelHash(channelId)
        val bucket = networkBucket()
        return RoutePreferencePolicy.isManualPin(preferenceSnapshot(channel, bucket), routeHash(route))
    }

    /** Full route records retain source and request-header identity across ordering and blocklisting. */
    fun orderParsedRoutes(channelId: String, routes: List<ParsedRoute>): List<ParsedRoute> {
        val channel = channelHash(channelId)
        val bucket = networkBucket()
        val available = routes.distinctBy { it.identityKey }.filter { route ->
            runCatching { !isBlocked(channel, routeHash(route)) }.getOrDefault(false)
        }
        val hashes = available.mapNotNull { route -> runCatching { routeHash(route) }.getOrNull() }.toSet()
        val preferredHash = RoutePreferencePolicy.preferredHash(preferenceSnapshot(channel, bucket), hashes, System.currentTimeMillis())
        val preferred = available.firstOrNull { route -> runCatching { routeHash(route) == preferredHash }.getOrDefault(false) }
        return if (preferred == null) available else listOf(preferred) + available.filterNot { it.identityKey == preferred.identityKey }
    }

    fun rememberSuccess(channelId: String, route: ParsedRoute, manual: Boolean = false) {
        val channel = channelHash(channelId)
        val routeKey = routeHash(route)
        if (isBlocked(channel, routeKey)) return
        val bucket = networkBucket()
        val next = RoutePreferencePolicy.recordSuccess(
            preferenceSnapshot(channel, bucket), routeKey, manual, System.currentTimeMillis()
        )
        persistPreferenceSnapshot(channel, bucket, next)
    }

    fun blockRoute(channelId: String, route: ParsedRoute, reason: String) {
        val channel = channelHash(channelId)
        val routeKey = routeHash(route)
        val safeReason = reason.trim().take(160)
        require(safeReason.isNotBlank()) { "拉黑原因不能为空" }
        val record = JSONObject().apply {
            put("channelHash", channel); put("routeHash", routeKey)
            put("reason", safeReason); put("blockedAtMs", System.currentTimeMillis())
        }
        prefs.edit().putString(blockKey(channel, routeKey), record.toString()).apply()
    }

    fun routeHashForDisplay(route: ParsedRoute): String = routeHash(route)

    fun rememberSuccess(channelId: String, routeUrl: String, manual: Boolean = false) {
        val channel = channelHash(channelId)
        val route = routeHash(routeUrl)
        if (isBlocked(channel, route)) return
        val bucket = networkBucket()
        val next = RoutePreferencePolicy.recordSuccess(
            preferenceSnapshot(channel, bucket), route, manual, System.currentTimeMillis()
        )
        persistPreferenceSnapshot(channel, bucket, next)
    }

    fun blockRoute(channelId: String, routeUrl: String, reason: String) {
        val channel = channelHash(channelId)
        val route = routeHash(routeUrl)
        val safeReason = reason.trim().take(160)
        require(safeReason.isNotBlank()) { "拉黑原因不能为空" }
        val record = JSONObject().apply {
            put("channelHash", channel); put("routeHash", route)
            put("reason", safeReason); put("blockedAtMs", System.currentTimeMillis())
        }
        // Keep the preference record intact so an explicit unblock restores the prior choice.
        prefs.edit().putString(blockKey(channel, route), record.toString()).apply()
    }

    private fun isBlocked(channelHash: String, routeHash: String): Boolean = prefs.contains(blockKey(channelHash, routeHash))

    fun blockedRoutes(channelId: String): List<BlockedRouteRecord> {
        val channel = channelHash(channelId)
        return prefs.all.entries.mapNotNull { (key, value) ->
            if (!key.startsWith("blocked:" + channel + ":") || value !is String) return@mapNotNull null
            runCatching {
                val json = JSONObject(value)
                BlockedRouteRecord(json.getString("channelHash"), json.getString("routeHash"),
                    json.optString("reason"), json.optLong("blockedAtMs"))
            }.getOrNull()
        }.sortedByDescending { it.blockedAtMs }
    }

    fun unblockRoute(channelId: String, routeHash: String): Boolean {
        val key = blockKey(channelHash(channelId), routeHash)
        if (!prefs.contains(key)) return false
        prefs.edit().remove(key).apply()
        return true
    }

    fun routeHashForDisplay(routeUrl: String): String = routeHash(routeUrl)
}
