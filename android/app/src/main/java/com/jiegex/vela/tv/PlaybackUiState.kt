package com.jiegex.vela.tv

/** User-facing playback lifecycle; transient buffering is not a source failure. */
enum class PlaybackUiState(val label: String) {
    CONNECTING("连接中"),
    BUFFERING("缓冲中"),
    PLAYING("播放中"),
    SWITCHING("切换线路"),
    RECOVERING("恢复中"),
    FAILED("播放失败")
}

data class PlaybackStateTransition(
    val previous: PlaybackUiState?,
    val current: PlaybackUiState
)

/** Emits only real state changes, preventing duplicate player callbacks from flooding diagnostics. */
class PlaybackStateTransitionTracker {
    private var current: PlaybackUiState? = null

    fun transitionTo(next: PlaybackUiState): PlaybackStateTransition? {
        if (current == next) return null
        val transition = PlaybackStateTransition(current, next)
        current = next
        return transition
    }

    fun reset() {
        current = null
    }
}
