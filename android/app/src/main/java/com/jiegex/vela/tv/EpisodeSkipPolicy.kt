package com.jiegex.vela.tv

/** Pure episode-skip rules; kept separate from Android playback and persistence APIs. */
internal object EpisodeSkipPolicy {
    fun validVodDuration(durationMs: Long, isLive: Boolean): Boolean = !isLive && durationMs > 0L
    fun remainingAt(positionMs: Long, durationMs: Long, isLive: Boolean): Long? {
        if (!validVodDuration(durationMs, isLive) || positionMs < 0L || positionMs >= durationMs) return null
        return durationMs - positionMs
    }
    fun outroRemainingFor(durationMs: Long, storedRemainingMs: Long, legacyStartMs: Long): Long {
        if (durationMs <= 0L) return 0L
        if (storedRemainingMs > 0L) return storedRemainingMs.coerceAtMost(durationMs)
        if (legacyStartMs > 0L && legacyStartMs < durationMs) return durationMs - legacyStartMs
        return 0L
    }
    fun shouldAdvance(positionMs: Long, durationMs: Long, remainingMs: Long, isLive: Boolean): Boolean {
        if (!validVodDuration(durationMs, isLive) || remainingMs <= 0L) return false
        return positionMs >= (durationMs - remainingMs.coerceAtMost(durationMs)).coerceAtLeast(0L)
    }
    fun shouldSkipIntro(positionMs: Long, introEndMs: Long, suppressed: Boolean): Boolean =
        !suppressed && introEndMs > 0L && positionMs < introEndMs - 1_500L
    fun shouldSuppressIntroAfterSeek(targetPositionMs: Long, introEndMs: Long): Boolean =
        introEndMs > 0L && targetPositionMs <= introEndMs
    fun sessionMatches(expectedGeneration: Long, expectedSessionId: String, actualGeneration: Long, actualSessionId: String?): Boolean =
        expectedGeneration == actualGeneration && expectedSessionId.isNotBlank() && expectedSessionId == actualSessionId
    fun canAdvance(outroAdvanceTriggered: Boolean, hasNextEpisode: Boolean): Boolean =
        !outroAdvanceTriggered && hasNextEpisode
}
