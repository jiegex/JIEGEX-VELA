package com.jiegex.vela.tv

import android.app.ActivityManager
import android.content.Context
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.LoadControl

/**
 * Delegates allocation and start thresholds to Media3 while re-checking runtime
 * memory pressure during loading. The byte target is a starting target, not a hard cap.
 */
class AdaptiveLoadControl private constructor(
    context: Context,
    private val live: Boolean,
    private val performanceTier: String,
    private val delegate: DefaultLoadControl
) : LoadControl by delegate {

    constructor(
        context: Context,
        live: Boolean,
        targetBufferBytes: Int,
        performanceTier: String
    ) : this(context, live, performanceTier, createDelegate(live, targetBufferBytes, performanceTier))

    private val appContext = context.applicationContext
    private val activityManager = appContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager

    override fun shouldContinueLoading(
        playbackPositionUs: Long,
        bufferedDurationUs: Long,
        playbackSpeed: Float
    ): Boolean {
        val memoryInfo = ActivityManager.MemoryInfo()
        activityManager.getMemoryInfo(memoryInfo)
        val availableMb = memoryInfo.availMem / (1024L * 1024L)
        val dynamicBufferWindowMs = when {
            activityManager.isLowRamDevice || memoryInfo.lowMemory || availableMb < 128L ->
                if (live) 3_000L else 12_000L
            availableMb < 256L ->
                if (live) 5_000L else 22_000L
            performanceTier == "high" ->
                if (live) 15_000L else 60_000L
            else ->
                if (live) 12_000L else 45_000L
        }
        if (bufferedDurationUs.coerceAtLeast(0L) / 1_000L >= dynamicBufferWindowMs) return false
        return delegate.shouldContinueLoading(playbackPositionUs, bufferedDurationUs, playbackSpeed)
    }

    companion object {
        private fun createDelegate(
            live: Boolean,
            targetBufferBytes: Int,
            performanceTier: String
        ): DefaultLoadControl {
            val minBufferMs = when {
                live -> 2_500
                performanceTier == "entry" -> 8_000
                else -> 12_000
            }
            val maxBufferMs = when {
                live -> 15_000
                performanceTier == "entry" -> 20_000
                performanceTier == "high" -> 60_000
                else -> 45_000
            }
            return DefaultLoadControl.Builder()
                .setBufferDurationsMs(
                    minBufferMs,
                    maxBufferMs,
                    if (live) 500 else 1_500,
                    if (live) 1_500 else 4_000
                )
                .setTargetBufferBytes(targetBufferBytes)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build()
        }
    }
}
