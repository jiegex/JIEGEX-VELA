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
