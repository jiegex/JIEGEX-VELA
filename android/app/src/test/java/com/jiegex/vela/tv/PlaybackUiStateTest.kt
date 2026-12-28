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
}
