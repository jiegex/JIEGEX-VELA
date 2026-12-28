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
        val primary = buildActiveRouteIdentity(routes, 0, PlaybackEngineKind.MEDIA3)
        val backup = buildActiveRouteIdentity(routes, 1, PlaybackEngineKind.MEDIA3)
        val takeover = buildActiveRouteIdentity(routes, 1, PlaybackEngineKind.LIBMPV)
        assertEquals(RouteRole.PRIMARY, primary?.role)
        assertEquals("main-source", primary?.sourceId)
        assertEquals(RouteRole.BACKUP, backup?.role)
        assertEquals("backup-source", takeover?.sourceId)
        assertEquals(RouteRole.BACKUP, takeover?.role)
        assertEquals(PlaybackEngineKind.LIBMPV, takeover?.engine)
        assertNull(buildActiveRouteIdentity(routes, 2, PlaybackEngineKind.MEDIA3))
    }

    @Test
    fun reorderedAutomaticSuccessDoesNotRedefineTheCanonicalPrimary() {
        val primary = ParsedRoute("https://main.example/live.m3u8", sourceId = "main-source")
        val rememberedBackup = ParsedRoute("https://backup.example/live.m3u8", sourceId = "backup-source")
        // The preference store moves the last successful backup to the front for startup.
        val ordered = listOf(rememberedBackup, primary)

        val activeBackup = buildActiveRouteIdentity(
            ordered, 0, PlaybackEngineKind.MEDIA3, primary.identityKey
        )
        val canonicalPrimary = buildActiveRouteIdentity(
            ordered, 1, PlaybackEngineKind.MEDIA3, primary.identityKey
        )
        val mpvTakeover = buildActiveRouteIdentity(
            ordered, 0, PlaybackEngineKind.LIBMPV, primary.identityKey
        )

        assertEquals(RouteRole.BACKUP, activeBackup?.role)
        assertEquals("backup-source", activeBackup?.sourceId)
        assertEquals(RouteRole.PRIMARY, canonicalPrimary?.role)
        assertEquals("main-source", canonicalPrimary?.sourceId)
        assertEquals(RouteRole.BACKUP, mpvTakeover?.role)
        assertEquals(PlaybackEngineKind.LIBMPV, mpvTakeover?.engine)
    }

    @Test
    fun primaryProbeRejectsHtmlJsonEmptyAndNonSuccessfulResponses() {
        assertFalse(PrimaryRouteProbePolicy.accepts(503, "video/mp2t", "https://main.example/live.ts", byteArrayOf(1)))
        assertFalse(PrimaryRouteProbePolicy.accepts(200, "text/html", "https://main.example/live.ts", "<html>offline</html>".toByteArray()))
        assertFalse(PrimaryRouteProbePolicy.accepts(200, "application/json", "https://main.example/live.ts", "{\"error\":true}".toByteArray()))
        assertFalse(PrimaryRouteProbePolicy.accepts(200, "video/mp2t", "https://main.example/live.ts", byteArrayOf()))
        assertFalse(PrimaryRouteProbePolicy.accepts(200, "application/vnd.apple.mpegurl", "https://main.example/live.m3u8", "#EXTM3".toByteArray()))
    }

    @Test
    fun primaryProbeAcceptsMediaBytesAndARealM3uPlaylist() {
        assertTrue(PrimaryRouteProbePolicy.accepts(206, "video/mp2t", "https://main.example/live.ts", byteArrayOf(0x47, 0x40, 0x00)))
        assertTrue(PrimaryRouteProbePolicy.accepts(200, "application/vnd.apple.mpegurl", "https://main.example/live.m3u8", "#EXTM3U\n#EXT-X-VERSION:3".toByteArray()))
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
