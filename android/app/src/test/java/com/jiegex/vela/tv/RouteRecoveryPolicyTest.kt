package com.jiegex.vela.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RouteRecoveryPolicyTest {
    @Test
    fun primaryRecoveryRequiresCooldownAndTwoConsecutiveSuccessfulProbes() {
        val gate = PrimaryRouteRecoveryGate(requiredSuccesses = 2, cooldownMs = 180_000L)
        gate.markAutomaticFailover(1_000L)
        assertFalse(gate.onProbeResult(true, 180_999L))
        assertFalse(gate.onProbeResult(true, 181_000L))
        assertFalse(gate.onProbeResult(false, 241_000L))
        assertFalse(gate.onProbeResult(true, 301_000L))
        assertTrue(gate.onProbeResult(true, 361_000L))
    }

    @Test
    fun failedProbeResetsDebounceAndRestorationStartsANewCooldown() {
        val gate = PrimaryRouteRecoveryGate(requiredSuccesses = 2, cooldownMs = 100L)
        gate.markAutomaticFailover(0L)
        assertFalse(gate.onProbeResult(true, 100L))
        assertFalse(gate.onProbeResult(false, 150L))
        assertFalse(gate.onProbeResult(true, 200L))
        assertTrue(gate.onProbeResult(true, 201L))
        assertFalse(gate.onProbeResult(true, 250L))
        assertFalse(gate.onProbeResult(true, 301L))
        assertTrue(gate.onProbeResult(true, 302L))
    }

    @Test
    fun activeIdentityKeepsSourceAndRoleSeparateFromTakeoverEngine() {
        val routes = listOf(
            ParsedRoute("https://main.example/live.m3u8", sourceId = "main-source"),
            ParsedRoute("https://backup.example/live.m3u8", sourceId = "backup-source")
        )
        val primary = activeRouteIdentity(routes, 0, PlaybackEngineKind.MEDIA3)
        val backup = activeRouteIdentity(routes, 1, PlaybackEngineKind.MEDIA3)
        val takeover = activeRouteIdentity(routes, 1, PlaybackEngineKind.LIBMPV)
        assertEquals(RouteRole.PRIMARY, primary?.role)
        assertEquals("main-source", primary?.sourceId)
        assertEquals(RouteRole.BACKUP, backup?.role)
        assertEquals("backup-source", takeover?.sourceId)
        assertEquals(RouteRole.BACKUP, takeover?.role)
        assertEquals(PlaybackEngineKind.LIBMPV, takeover?.engine)
        assertNull(activeRouteIdentity(routes, 2, PlaybackEngineKind.MEDIA3))
    }

    @Test
    fun libmpvReadyRequiresAnActuallyPresentedFrame() {
        val gate = MpvFirstFrameGate()
        assertFalse(gate.onVideoReconfigured())
        assertFalse(gate.onPlaybackRestarted())
        assertTrue(gate.onFramePresented())
        assertFalse(gate.onFramePresented())
        gate.reset()
        assertFalse(gate.onFramePresented())
        assertFalse(gate.onVideoReconfigured())
        assertTrue(gate.onPlaybackRestarted())
    }
}
