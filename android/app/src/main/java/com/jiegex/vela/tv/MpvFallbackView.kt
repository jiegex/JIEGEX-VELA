package com.jiegex.vela.tv

import android.content.Context
import android.util.AttributeSet
import android.util.Log
import android.view.SurfaceHolder
import android.view.SurfaceView
import `is`.xyz.mpv.MPVLib

/** Low-memory software-decoding fallback backed by the API-21 libmpv native build. */
class MpvFallbackView(
    context: Context,
    attrs: AttributeSet? = null,
    private val onVideoReady: () -> Unit,
    private val onPlaybackError: (String) -> Unit,
    private val onPositionChanged: (Long) -> Unit = {}
) : SurfaceView(context, attrs), SurfaceHolder.Callback {
    private var initialized = false
    private var hasSurface = false
    private var destroyed = false
    private var ready = false
    private val firstFrameGate = MpvFirstFrameGate()
    private var pendingUrl: String? = null
    private var pendingUserAgent = ""
    private var pendingReferer = ""
    private var pendingAuthorization = ""
    private var pendingSourceId: String? = null

    private val observer = object : MPVLib.EventObserver {
        override fun eventProperty(property: String) {}
        override fun eventProperty(property: String, value: Long) {}
        override fun eventProperty(property: String, value: Boolean) {}
        override fun eventProperty(property: String, value: String) {}
        override fun eventProperty(property: String, value: Double) {
            if (property == "time-pos" && value >= 0) post { onPositionChanged((value * 1000.0).toLong()) }
        }
        override fun event(eventId: Int) {
            when (eventId) {
                MPVLib.MpvEvent.MPV_EVENT_VIDEO_RECONFIG ->
                    if (!ready && firstFrameGate.onVideoReconfigured()) signalVideoOutputReady()
                MPVLib.MpvEvent.MPV_EVENT_PLAYBACK_RESTART ->
                    if (!ready && firstFrameGate.onPlaybackRestarted()) signalVideoOutputReady()
                // MPV_EVENT_TICK is emitted after a video frame is displayed. The two
                // lifecycle signals alone only prove that playback/output were initialized.
                MPVLib.MpvEvent.MPV_EVENT_TICK ->
                    if (!ready && firstFrameGate.onFramePresented()) signalVideoOutputReady()
                MPVLib.MpvEvent.MPV_EVENT_END_FILE -> if (!ready) {
                    post { onPlaybackError("libmpv 在真实视频首帧显示前结束播放") }
                }
            }
        }
    }

    private val logObserver = object : MPVLib.LogObserver {
        override fun logMessage(prefix: String, level: Int, text: String) {
            if (level <= MPVLib.MpvLogLevel.MPV_LOG_LEVEL_ERROR && !ready) {
                Log.w(TAG, "libmpv/$prefix: $text")
            }
        }
    }

    private fun signalVideoOutputReady() {
        if (ready) return
        ready = true
        post { if (!destroyed) onVideoReady() }
    }

    fun initialize() {
        check(!initialized && !destroyed) { "libmpv fallback already initialized" }
        MPVLib.create(context.applicationContext)
        // Force software decode and cap buffering for low-memory Android TV boxes.
        MPVLib.setOptionString("config", "no")
        MPVLib.setOptionString("terminal", "no")
        MPVLib.setOptionString("hwdec", "no")
        // Do not let libmpv follow an authorized URL to an unauthorized HTTP redirect target.
        MPVLib.setOptionString("http-max-redirects", "0")
        val activityManager = context.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
        val memoryInfo = android.app.ActivityManager.MemoryInfo()
        activityManager.getMemoryInfo(memoryInfo)
        val availableMb = memoryInfo.availMem / (1024L * 1024L)
        val totalMb = memoryInfo.totalMem / (1024L * 1024L)
        val lowRam = activityManager.isLowRamDevice
        val cpuCores = Runtime.getRuntime().availableProcessors()
        val cacheBytes = when {
            lowRam || totalMb < 1536L || availableMb < 128L -> "4MiB"
            totalMb < 3072L || availableMb < 256L -> "8MiB"
            totalMb < 4096L || availableMb < 512L -> "12MiB"
            else -> "24MiB"
        }
        MPVLib.setOptionString("vd-lavc-threads", (cpuCores / 2).coerceIn(1, 4).toString())
        MPVLib.setOptionString("cache", "yes")
        MPVLib.setOptionString("demuxer-max-bytes", cacheBytes)
        MPVLib.setOptionString("demuxer-max-back-bytes", "2MiB")
        MPVLib.setOptionString("cache-secs", "4")
        MPVLib.setOptionString("demuxer-readahead-secs", "4")
        MPVLib.setOptionString("framedrop", "vo")
        MPVLib.setOptionString("vo", "gpu")
        MPVLib.setOptionString("sub-auto", "fuzzy")
        MPVLib.setOptionString("msg-level", "all=warn")
        MPVLib.addObserver(observer)
        MPVLib.addLogObserver(logObserver)
        MPVLib.init()
        MPVLib.observeProperty("time-pos", MPVLib.MpvFormat.MPV_FORMAT_DOUBLE)
        initialized = true
        holder.addCallback(this)
    }

    fun play(
        url: String,
        userAgent: String = "",
        referer: String = "",
        authorization: String = "",
        sourceId: String? = null
    ) {
        check(initialized && !destroyed) { "libmpv fallback is not initialized" }
        ready = false
        firstFrameGate.reset()
        pendingUrl = url
        pendingUserAgent = userAgent
        pendingReferer = referer
        pendingAuthorization = authorization
        pendingSourceId = sourceId
        if (hasSurface) loadPending()
    }

    fun currentPositionMs(): Long = runCatching {
        ((MPVLib.getPropertyDouble("time-pos") ?: 0.0) * 1000.0).toLong().coerceAtLeast(0L)
    }.getOrDefault(0L)

    fun durationMs(): Long = runCatching {
        ((MPVLib.getPropertyDouble("duration") ?: 0.0) * 1000.0).toLong().coerceAtLeast(0L)
    }.getOrDefault(0L)

    fun seekTo(positionMs: Long) {
        if (initialized && !destroyed) runCatching { MPVLib.setPropertyDouble("time-pos", positionMs.coerceAtLeast(0L) / 1000.0) }
    }

    fun replaceExternalSubtitle(path: String, delayMs: Long = 0L) {
        if (!initialized || destroyed) return
        runCatching { MPVLib.command(arrayOf("sub-remove")) }
        MPVLib.command(arrayOf("sub-add", path, "select"))
        MPVLib.setPropertyDouble("sub-delay", delayMs / 1000.0)
    }

    fun clearExternalSubtitle() {
        if (initialized && !destroyed) runCatching { MPVLib.command(arrayOf("sub-remove")) }
    }

    fun setSubtitleDelay(delayMs: Long) {
        if (initialized && !destroyed) runCatching { MPVLib.setPropertyDouble("sub-delay", delayMs / 1000.0) }
    }

    fun setSubtitleFontSize(size: Int) {
        if (initialized && !destroyed) runCatching { MPVLib.setPropertyInt("sub-font-size", size.coerceIn(18, 60)) }
    }

    fun cycleTrack(kind: String) {
        if (initialized && !destroyed && (kind == "audio" || kind == "sub")) {
            runCatching { MPVLib.command(arrayOf("cycle", kind)) }
        }
    }

    fun stopPlayback() {
        if (initialized && !destroyed) runCatching { MPVLib.command(arrayOf("stop")) }
        pendingUrl = null
    }

    private fun loadPending() {
        val url = pendingUrl ?: return
        runCatching {
            check(NetworkCompat.isUrlAllowed(url, pendingSourceId)) {
                "libmpv 已拒绝未获逐源授权的 HTTP 地址"
            }
            if (pendingUserAgent.isNotBlank()) MPVLib.setPropertyString("user-agent", pendingUserAgent)
            if (pendingReferer.isNotBlank()) MPVLib.setPropertyString("referrer", pendingReferer)
            if (pendingAuthorization.isNotBlank()) {
                MPVLib.setOptionString("http-header-fields", "Authorization: " + pendingAuthorization)
            }
            MPVLib.command(arrayOf("loadfile", url, "replace"))
            pendingUrl = null
        }.onFailure { post { onPlaybackError(it.message ?: "libmpv 无法打开媒体") } }
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        if (!initialized || destroyed) return
        hasSurface = true
        runCatching {
            MPVLib.attachSurface(holder.surface)
            MPVLib.setOptionString("force-window", "yes")
            if (pendingUrl != null) loadPending() else MPVLib.setPropertyString("vo", "gpu")
        }.onFailure { post { onPlaybackError(it.message ?: "libmpv Surface 初始化失败") } }
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        if (initialized && !destroyed) {
            runCatching { MPVLib.setPropertyString("android-surface-size", "${width}x$height") }
        }
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        hasSurface = false
        if (initialized && !destroyed) {
            runCatching {
                MPVLib.setPropertyString("vo", "null")
                MPVLib.setPropertyString("force-window", "no")
                MPVLib.detachSurface()
            }
        }
    }

    fun release() {
        if (destroyed) return
        // Mark terminal before touching native state so a concurrent Surface callback is a no-op.
        destroyed = true
        holder.removeCallback(this)
        val detach = hasSurface
        hasSurface = false
        pendingUrl = null
        if (initialized) {
            runCatching { MPVLib.command(arrayOf("stop")) }
            runCatching { MPVLib.removeObserver(observer) }
            runCatching { MPVLib.removeLogObserver(logObserver) }
            if (detach) runCatching { MPVLib.detachSurface() }
            runCatching { MPVLib.destroy() }
        }
        initialized = false
    }

    companion object { private const val TAG = "VELA-MPV" }
}
