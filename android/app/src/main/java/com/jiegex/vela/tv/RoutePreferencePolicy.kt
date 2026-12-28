package com.jiegex.vela.tv

/** Separates an explicit user pin from the short-lived memory of an automatically successful route. */
data class RoutePreferenceSnapshot(
    val manualRouteHash: String? = null,
    val automaticSuccessHash: String? = null,
    val automaticSuccessAtMs: Long = 0L
)

object RoutePreferencePolicy {
    const val AUTO_SUCCESS_TTL_MS = 5 * 60_000L

    fun isManualPin(snapshot: RoutePreferenceSnapshot, routeHash: String): Boolean =
        routeHash.isNotBlank() && snapshot.manualRouteHash == routeHash

    fun preferredHash(
        snapshot: RoutePreferenceSnapshot,
        availableRouteHashes: Set<String>,
        nowMs: Long
    ): String? {
        snapshot.manualRouteHash
            ?.takeIf { it.isNotBlank() && it in availableRouteHashes }
            ?.let { return it }

        val automaticHash = snapshot.automaticSuccessHash ?: return null
        val ageMs = nowMs - snapshot.automaticSuccessAtMs
        return automaticHash.takeIf {
            it.isNotBlank() && it in availableRouteHashes &&
                snapshot.automaticSuccessAtMs > 0L && ageMs in 0L..AUTO_SUCCESS_TTL_MS
        }
    }

    fun recordSuccess(
        snapshot: RoutePreferenceSnapshot,
        routeHash: String,
        manual: Boolean,
        nowMs: Long
    ): RoutePreferenceSnapshot {
        require(routeHash.isNotBlank()) { "线路身份不能为空" }
        return if (manual) {
            snapshot.copy(manualRouteHash = routeHash)
        } else {
            snapshot.copy(
                manualRouteHash = snapshot.manualRouteHash?.takeIf { it == routeHash },
                automaticSuccessHash = routeHash,
                automaticSuccessAtMs = nowMs
            )
        }
    }

    fun clearManualLock(snapshot: RoutePreferenceSnapshot): RoutePreferenceSnapshot =
        snapshot.copy(manualRouteHash = null)
}
