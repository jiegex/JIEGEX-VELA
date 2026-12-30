package com.jiegex.vela.tv

import org.junit.Assert.*
import org.junit.Test

class EpisodeSkipPolicyTest {
    @Test fun markerIdentityRetainsTitleAndYear() { val m=EpisodeSkipMarker("剧名",2026); assertEquals("剧名",m.title); assertEquals(2026,m.year) }
    @Test fun schemaVersionDefaultsToOne() { assertEquals(1,EpisodeSkipMarker("x",2020).schemaVersion) }
    @Test fun remainingTimeIsDurationMinusCurrentPosition() { assertEquals(90_000L,EpisodeSkipPolicy.remainingAt(810_000,900_000,false)) }
    @Test fun unknownDurationCannotCreateRemainingTime() { assertNull(EpisodeSkipPolicy.remainingAt(10_000,0,false)) }
    @Test fun liveStreamCannotCreateRemainingTime() { assertNull(EpisodeSkipPolicy.remainingAt(10_000,900_000,true)) }
    @Test fun prefersNewRemainingFieldOverLegacyAbsoluteStart() { assertEquals(120_000L,EpisodeSkipPolicy.outroRemainingFor(900_000,120_000,600_000)) }
    @Test fun migratesLegacyAbsoluteOutroStartWhenDurationKnown() { assertEquals(300_000L,EpisodeSkipPolicy.outroRemainingFor(900_000,0,600_000)) }
    @Test fun legacyMarkerWithoutKnownDurationDoesNotAdvance() { assertFalse(EpisodeSkipPolicy.shouldAdvance(600_000,0,0,false)) }
    @Test fun outroThresholdUsesRemainingTime() { assertTrue(EpisodeSkipPolicy.shouldAdvance(780_000,900_000,120_000,false)) }
    @Test fun positionBeforeOutroThresholdDoesNotAdvance() { assertFalse(EpisodeSkipPolicy.shouldAdvance(779_999,900_000,120_000,false)) }
    @Test fun introSuppressionPreventsAutomaticSkip() { assertFalse(EpisodeSkipPolicy.shouldSkipIntro(0,90_000,true)) }
    @Test fun seekToIntroSuppressesOnlyWhenInsideIntroRange() { assertTrue(EpisodeSkipPolicy.shouldSuppressIntroAfterSeek(30_000,90_000)); assertFalse(EpisodeSkipPolicy.shouldSuppressIntroAfterSeek(100_000,90_000)) }
    @Test fun staleGenerationCannotMatchNewSession() { assertFalse(EpisodeSkipPolicy.sessionMatches(1,"old",2,"new")) }
    @Test fun exactSessionIdentityIsRequired() { assertFalse(EpisodeSkipPolicy.sessionMatches(1,"old",1,"new")); assertTrue(EpisodeSkipPolicy.sessionMatches(1,"same",1,"same")) }
    @Test fun nextEpisodeCanAdvanceOnlyOnceAndWhenAvailable() { assertTrue(EpisodeSkipPolicy.canAdvance(false,true)); assertFalse(EpisodeSkipPolicy.canAdvance(true,true)); assertFalse(EpisodeSkipPolicy.canAdvance(false,false)) }
}
