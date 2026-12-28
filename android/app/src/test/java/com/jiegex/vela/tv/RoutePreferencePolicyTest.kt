package com.jiegex.vela.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class RoutePreferencePolicyTest {
    @Test
    fun manualLockWinsUntilItIsClearedOrTheRouteDisappears() {
        val snapshot = RoutePreferenceSnapshot(
            manualRouteHash = "manual-route",
            automaticSuccessHash = "auto-route",
            automaticSuccessAtMs = 10_000L
        )
        assertEquals("manual-route", RoutePreferencePolicy.preferredHash(snapshot, setOf("manual-route", "auto-route"), 11_000L))
        assertEquals("auto-route", RoutePreferencePolicy.preferredHash(snapshot, setOf("auto-route"), 11_000L))
        assertNull(RoutePreferencePolicy.preferredHash(snapshot, emptySet(), 11_000L))
    }

    @Test
    fun automaticSuccessOnBackupNeverCarriesThePreviousManualLock() {
        val manual = RoutePreferenceSnapshot(manualRouteHash = "primary")
        val afterFailover = RoutePreferencePolicy.clearManualLock(manual)
        assertNull(afterFailover.manualRouteHash)

        val afterBackupSuccess = RoutePreferencePolicy.recordSuccess(
            afterFailover, routeHash = "backup", manual = false, nowMs = 20_000L
        )
        assertNull(afterBackupSuccess.manualRouteHash)
        assertEquals("backup", afterBackupSuccess.automaticSuccessHash)
        assertEquals("backup", RoutePreferencePolicy.preferredHash(afterBackupSuccess, setOf("primary", "backup"), 20_001L))
    }

    @Test
    fun manualSuccessStoresAnIndependentPersistentPin() {
        val before = RoutePreferenceSnapshot(automaticSuccessHash = "auto", automaticSuccessAtMs = 10_000L)
        val after = RoutePreferencePolicy.recordSuccess(before, "manual", manual = true, nowMs = 30_000L)
        assertEquals("manual", after.manualRouteHash)
        assertEquals("auto", after.automaticSuccessHash)
        assertEquals("manual", RoutePreferencePolicy.preferredHash(after, setOf("manual", "auto"), 99_000_000L))
    }

    @Test
    fun persistedManualPinRemainsDistinctFromAutomaticSuccessMemory() {
        val snapshot = RoutePreferenceSnapshot(
            manualRouteHash = "user-selected-backup",
            automaticSuccessHash = "recent-auto-route",
            automaticSuccessAtMs = 50_000L
        )

        assertTrue(RoutePreferencePolicy.isManualPin(snapshot, "user-selected-backup"))
        assertFalse(RoutePreferencePolicy.isManualPin(snapshot, "recent-auto-route"))
        assertEquals(
            "user-selected-backup",
            RoutePreferencePolicy.preferredHash(
                snapshot, setOf("user-selected-backup", "recent-auto-route"), 51_000L
            )
        )
    }

    @Test
    fun automaticSuccessMemoryExpiresAndRejectsClockRollback() {
        val snapshot = RoutePreferenceSnapshot(automaticSuccessHash = "backup", automaticSuccessAtMs = 10_000L)
        assertEquals("backup", RoutePreferencePolicy.preferredHash(snapshot, setOf("backup"), 10_000L + RoutePreferencePolicy.AUTO_SUCCESS_TTL_MS))
        assertNull(RoutePreferencePolicy.preferredHash(snapshot, setOf("backup"), 10_001L + RoutePreferencePolicy.AUTO_SUCCESS_TTL_MS))
        assertNull(RoutePreferencePolicy.preferredHash(snapshot, setOf("backup"), 9_999L))
    }
}
