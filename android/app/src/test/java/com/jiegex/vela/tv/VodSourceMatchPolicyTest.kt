package com.jiegex.vela.tv

import org.junit.Assert.*
import org.junit.Test

class VodSourceMatchPolicyTest {
    private val episode = VodSourceMatchPolicy.episodeIdentity("series-42", "第03集")

    @Test fun equalKnownEpisodeTotalsAreVerified() {
        val result = VodSourceMatchPolicy.assess("series-42", "series-42", "第03集", "第3集", 40, 40)
        assertEquals(VodContentMatchLevel.VERIFIED_MATCH, result.matchLevel)
    }

    @Test fun unequalEpisodeTotalsAreOnlyProbable() {
        val result = VodSourceMatchPolicy.assess("series-42", "series-42", "第03集", "第3集", 40, 36)
        assertEquals(VodContentMatchLevel.PROBABLE_MATCH, result.matchLevel)
    }

    @Test fun missingExpectedTotalIsNotTreatedAsEqual() {
        val result = VodSourceMatchPolicy.assess("series-42", "series-42", "第3集", "第3集", null, 40)
        assertEquals(VodContentMatchLevel.PROBABLE_MATCH, result.matchLevel)
    }

    @Test fun missingRouteTotalIsNotTreatedAsEqual() {
        val result = VodSourceMatchPolicy.assess("series-42", "series-42", "第3集", "第3集", 40, null)
        assertEquals(VodContentMatchLevel.PROBABLE_MATCH, result.matchLevel)
    }

    @Test fun zeroEpisodeTotalIsUnknown() {
        val result = VodSourceMatchPolicy.assess("series-42", "series-42", "第3集", "第3集", 0, 0)
        assertEquals(VodContentMatchLevel.PROBABLE_MATCH, result.matchLevel)
    }

    @Test fun differentSeriesCannotBeVerified() {
        val result = VodSourceMatchPolicy.assess("series-42", "series-other", "第3集", "第3集", 40, 40)
        assertEquals(VodContentMatchLevel.UNVERIFIED, result.matchLevel)
    }

    @Test fun differentEpisodeCannotBeVerified() {
        val result = VodSourceMatchPolicy.assess("series-42", "series-42", "第3集", "第4集", 40, 40)
        assertEquals(VodContentMatchLevel.UNVERIFIED, result.matchLevel)
    }

    @Test fun verifiedSameEpisodeAndSessionCanFailoverOnHardFault() {
        assertTrue(VodSourceMatchPolicy.canAutomaticallyFailover(
            VodContentMatchLevel.VERIFIED_MATCH, episode, episode, 7, 7, true, 0, false
        ))
    }

    @Test fun probableMatchNeverEntersAutomaticFailoverPool() {
        assertFalse(VodSourceMatchPolicy.canAutomaticallyFailover(
            VodContentMatchLevel.PROBABLE_MATCH, episode, episode, 7, 7, true, 0, false
        ))
    }

    @Test fun softRankingChangeCannotTriggerAutomaticFailover() {
        assertFalse(VodSourceMatchPolicy.canAutomaticallyFailover(
            VodContentMatchLevel.VERIFIED_MATCH, episode, episode, 7, 7, false, 0, false
        ))
    }

    @Test fun staleSessionGenerationCannotFailover() {
        assertFalse(VodSourceMatchPolicy.canAutomaticallyFailover(
            VodContentMatchLevel.VERIFIED_MATCH, episode, episode, 8, 7, true, 0, false
        ))
    }

    @Test fun differentEpisodeSessionCannotFailover() {
        assertFalse(VodSourceMatchPolicy.canAutomaticallyFailover(
            VodContentMatchLevel.VERIFIED_MATCH, "series-42::第4集", episode, 7, 7, true, 0, false
        ))
    }

    @Test fun automaticFailoverStopsAtPerSessionLimit() {
        assertFalse(VodSourceMatchPolicy.canAutomaticallyFailover(
            VodContentMatchLevel.VERIFIED_MATCH, episode, episode, 7, 7, true,
            VodSourceMatchPolicy.MAX_AUTOMATIC_FAILOVERS_PER_SESSION, false
        ))
    }

    @Test fun previouslyAttemptedRouteCannotBeRetried() {
        assertFalse(VodSourceMatchPolicy.canAutomaticallyFailover(
            VodContentMatchLevel.VERIFIED_MATCH, episode, episode, 7, 7, true, 0, true
        ))
    }

    @Test fun stablePlayingSessionCannotRestartForRankingChange() {
        assertFalse(VodSourceMatchPolicy.canRestartForRankingChange(true, true))
    }

    @Test fun nonPlayingSessionMayApplyNextSessionRanking() {
        assertTrue(VodSourceMatchPolicy.canRestartForRankingChange(true, false))
    }

    @Test fun durationDifferenceAtFifteenSecondsKeepsAbsolutePosition() {
        assertFalse(VodSourceMatchPolicy.shouldRestartFromBeginning(1_800_000, 1_815_000))
    }

    @Test fun durationDifferenceOverFifteenSecondsRestartsFromBeginning() {
        assertTrue(VodSourceMatchPolicy.shouldRestartFromBeginning(1_800_000, 1_815_001))
    }

    @Test fun unknownDurationDoesNotInventAProportionalSeek() {
        assertFalse(VodSourceMatchPolicy.shouldRestartFromBeginning(0, 1_800_000))
    }
}

class LowResourcePlaybackPolicyTest {
    @Test fun lowRamDevicesUseSerialSourceProbes() {
        assertTrue(LowResourcePlaybackPolicy.isLowResource(true, 4096, 1024, 8))
        assertEquals(1, LowResourcePlaybackPolicy.maxConcurrentProbes(true))
    }

    @Test fun entryMemoryDevicesUseSerialSourceProbes() {
        assertTrue(LowResourcePlaybackPolicy.isLowResource(false, 1024, 512, 4))
        assertEquals(1, LowResourcePlaybackPolicy.maxConcurrentProbes(true))
    }

    @Test fun resourceRichDevicesAllowOnlyControlledProbeConcurrency() {
        assertFalse(LowResourcePlaybackPolicy.isLowResource(false, 8192, 2048, 8))
        assertEquals(2, LowResourcePlaybackPolicy.maxConcurrentProbes(false))
    }
}
