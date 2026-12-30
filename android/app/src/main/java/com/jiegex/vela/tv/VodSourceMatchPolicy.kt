package com.jiegex.vela.tv

import kotlin.math.abs

enum class VodContentMatchLevel(val displayLabel: String) {
    VERIFIED_MATCH("内容已核验"),
    PROBABLE_MATCH("疑似同集 · 仅手动"),
    UNVERIFIED("未核验 · 仅手动")
}

data class VodRouteAssessment(
    val matchLevel: VodContentMatchLevel,
    val episodeIdentityKey: String
)

/** Content identity and playback-session guards for silent VOD failover. */
object VodSourceMatchPolicy {
    const val MAX_AUTOMATIC_FAILOVERS_PER_SESSION = 2
    const val DURATION_DIFFERENCE_TOLERANCE_MS = 15_000L

    fun episodeIdentity(seriesIdentity: String, episodeName: String): String {
        val series = seriesIdentity.trim()
        val episode = CmsEpisodeRouteGrouper.normalizeLabel(episodeName).lowercase()
        return if (series.isBlank() || episode.isBlank()) "" else "$series::$episode"
    }

    fun assess(
        seriesIdentity: String,
        routeSeriesIdentity: String,
        episodeName: String,
        routeEpisodeName: String,
        expectedTotalEpisodes: Int?,
        routeTotalEpisodes: Int?
    ): VodRouteAssessment {
        val episodeKey = episodeIdentity(seriesIdentity, episodeName)
        val routeEpisodeKey = episodeIdentity(routeSeriesIdentity, routeEpisodeName)
        if (episodeKey.isBlank() || routeEpisodeKey.isBlank() || episodeKey != routeEpisodeKey) {
            return VodRouteAssessment(VodContentMatchLevel.UNVERIFIED, episodeKey)
        }
        val totalsAreKnown = expectedTotalEpisodes != null && routeTotalEpisodes != null &&
            expectedTotalEpisodes > 0 && routeTotalEpisodes > 0
        val level = if (totalsAreKnown && expectedTotalEpisodes == routeTotalEpisodes) {
            VodContentMatchLevel.VERIFIED_MATCH
        } else {
            VodContentMatchLevel.PROBABLE_MATCH
        }
        return VodRouteAssessment(level, episodeKey)
    }

    fun canAutomaticallyFailover(
        matchLevel: VodContentMatchLevel,
        routeEpisodeIdentityKey: String?,
        expectedEpisodeIdentityKey: String?,
        currentGeneration: Long,
        expectedGeneration: Long,
        hardFailure: Boolean,
        automaticAttempts: Int,
        routeAlreadyAttempted: Boolean
    ): Boolean =
        hardFailure &&
            matchLevel == VodContentMatchLevel.VERIFIED_MATCH &&
            !routeEpisodeIdentityKey.isNullOrBlank() &&
            routeEpisodeIdentityKey == expectedEpisodeIdentityKey &&
            expectedGeneration == currentGeneration &&
            automaticAttempts in 0 until MAX_AUTOMATIC_FAILOVERS_PER_SESSION &&
            !routeAlreadyAttempted

    fun shouldRestartFromBeginning(previousDurationMs: Long, replacementDurationMs: Long): Boolean {
        if (previousDurationMs <= 0L || replacementDurationMs <= 0L) return false
        return abs(previousDurationMs - replacementDurationMs) > DURATION_DIFFERENCE_TOLERANCE_MS
    }

    /** A stable, already-rendering session is never restarted because ranking changed. */
    fun canRestartForRankingChange(firstFrameRendered: Boolean, isPlaying: Boolean): Boolean =
        !(firstFrameRendered && isPlaying)
}

/** Independent from DeviceProfile.renderTier, which controls UI rendering only. */
object LowResourcePlaybackPolicy {
    fun isLowResource(
        lowRamDevice: Boolean,
        totalMemoryMb: Long,
        availableMemoryMb: Long,
        cpuCores: Int
    ): Boolean =
        lowRamDevice || totalMemoryMb < 1_536L || availableMemoryMb < 128L || cpuCores < 2

    fun maxConcurrentProbes(lowResource: Boolean): Int = if (lowResource) 1 else 2
}
