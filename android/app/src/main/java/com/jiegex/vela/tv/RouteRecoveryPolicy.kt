package com.jiegex.vela.tv

enum class RouteRole { PRIMARY, BACKUP }
enum class PlaybackEngineKind { MEDIA3, LIBMPV }

/** Identifies which source route is active independently from the playback engine taking it over. */
data class ActiveRouteIdentity(
    val route: ParsedRoute,
    val role: RouteRole,
    val engine: PlaybackEngineKind
) {
    val sourceId: String? get() = route.sourceId
}

fun activeRouteIdentity(
    routes: List<ParsedRoute>,
    routeIndex: Int,
    engine: PlaybackEngineKind
): ActiveRouteIdentity? {
    val route = routes.getOrNull(routeIndex) ?: return null
    return ActiveRouteIdentity(
        route = route,
        role = if (routeIndex == 0) RouteRole.PRIMARY else RouteRole.BACKUP,
        engine = engine
    )
}

/** Requires consecutive positive probes and a cooldown between automatic source transitions. */
class PrimaryRouteRecoveryGate(
    private val requiredSuccesses: Int = 2,
    private val cooldownMs: Long = 180_000L
) {
    private var lastTransitionAtMs = Long.MIN_VALUE
    private var consecutiveSuccesses = 0

    init {
        require(requiredSuccesses > 0)
        require(cooldownMs >= 0L)
    }

    fun markAutomaticFailover(nowMs: Long) {
        lastTransitionAtMs = nowMs
        consecutiveSuccesses = 0
    }

    fun onProbeResult(success: Boolean, nowMs: Long): Boolean {
        if (!success) {
            consecutiveSuccesses = 0
            return false
        }
        if (lastTransitionAtMs != Long.MIN_VALUE &&
            (nowMs < lastTransitionAtMs || nowMs - lastTransitionAtMs < cooldownMs)
        ) {
            consecutiveSuccesses = 0
            return false
        }
        consecutiveSuccesses += 1
        if (consecutiveSuccesses < requiredSuccesses) return false
        lastTransitionAtMs = nowMs
        consecutiveSuccesses = 0
        return true
    }

    fun reset() {
        lastTransitionAtMs = Long.MIN_VALUE
        consecutiveSuccesses = 0
    }
}

/** libmpv is considered ready only after a video frame has actually been presented. */
class MpvFirstFrameGate {
    private var videoOutputConfigured = false
    private var playbackRestarted = false
    private var framePresented = false
    private var readyReported = false

    fun onVideoReconfigured(): Boolean {
        videoOutputConfigured = true
        return claimReady()
    }

    fun onPlaybackRestarted(): Boolean {
        playbackRestarted = true
        return claimReady()
    }

    fun onFramePresented(): Boolean {
        framePresented = true
        return claimReady()
    }

    fun reset() {
        videoOutputConfigured = false
        playbackRestarted = false
        framePresented = false
        readyReported = false
    }

    private fun claimReady(): Boolean {
        if (readyReported || !videoOutputConfigured || !playbackRestarted || !framePresented) return false
        readyReported = true
        return true
    }
}
