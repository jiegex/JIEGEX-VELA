package com.jiegex.vela.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlaybackUiStateTest {
    @Test
    fun trackerEmitsInitialAndChangedStatesOnly() {
        val tracker = PlaybackStateTransitionTracker()
        val initial = tracker.transitionTo(PlaybackUiState.CONNECTING)
        assertNull(initial?.previous)
        assertEquals(PlaybackUiState.CONNECTING, initial?.current)
        assertNull(tracker.transitionTo(PlaybackUiState.CONNECTING))

        val buffering = tracker.transitionTo(PlaybackUiState.BUFFERING)
        assertEquals(PlaybackUiState.CONNECTING, buffering?.previous)
        assertEquals(PlaybackUiState.BUFFERING, buffering?.current)
    }

    @Test
    fun resetStartsANewDiagnosticSequence() {
        val tracker = PlaybackStateTransitionTracker()
        tracker.transitionTo(PlaybackUiState.CONNECTING)
        tracker.transitionTo(PlaybackUiState.PLAYING)
        tracker.reset()

        val nextSession = tracker.transitionTo(PlaybackUiState.CONNECTING)
        assertNull(nextSession?.previous)
        assertEquals(PlaybackUiState.CONNECTING, nextSession?.current)
    }

    @Test
    fun diagnosticDetailCapturesStateRouteAndEngineForRecoveryTransitions() {
        val detail = buildStateTransitionDiagnosticDetail(
            PlaybackUiState.BUFFERING,
            PlaybackUiState.RECOVERING,
            RouteRole.BACKUP,
            PlaybackEngineKind.LIBMPV,
            2
        )
        assertEquals(
            "from=BUFFERING;to=RECOVERING;routeRole=BACKUP;engine=LIBMPV;route=2",
            detail
        )
    }

    @Test
    fun diagnosticDetailUsesExplicitUnknownsAndClampsInvalidRouteNumbers() {
        val detail = buildStateTransitionDiagnosticDetail(
            null,
            PlaybackUiState.CONNECTING,
            null,
            null,
            -4
        )
        assertEquals(
            "from=NONE;to=CONNECTING;routeRole=UNKNOWN;engine=UNKNOWN;route=0",
            detail
        )
    }

}
