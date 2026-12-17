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
    private val onPlaybackError: (String) -> Unit
) : SurfaceView(context, attrs), SurfaceHolder.Callback {
    private var initialized = false
    private var hasSurface = false
    private var destroyed = false
    private var ready = false
    private var pendingUrl: String? = null
    private var pendingUserAgent = ""
    private var pendingReferer = ""

    private val observer = object : MPVLib.EventObserver {
        override fun eventProperty(property: String) {}
        override fun eventProperty(property: String, value: Long) {}
        override fun eventProperty(property: String, value: Boolean) {}
        override fun eventProperty(property: String, value: String) {}
        override fun eventProperty(property: String, value: Double) {}
        override fun event(eventId: Int) {
            if (eventId == MPVLib.MpvEvent.MPV_EVENT_VIDEO_RECONFIG ||
                eventId == MPVLib.MpvEvent.MPV_EVENT_PLAYBACK_RESTART) {
                val hasVideo = runCatching { !MPVLib.getPropertyString("video-params").isNullOrBlank() }.getOrDefault(false)
                if (hasVideo && !ready) {
                    ready = true
                    post { onVideoReady() }
                }
            } else if (eventId == MPVLib.MpvEvent.MPV_EVENT_END_FILE && !ready) {
                post { onPlaybackError("libmpv 在首帧前结束播放") }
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

    fun initialize() {
        check(!initialized && !destroyed) { "libmpv fallback already initialized" }
        MPVLib.create(context.applicationContext)
        // Force software decode and cap buffering for low-memory Android TV boxes.
        MPVLib.setOptionString("config", "no")
        MPVLib.setOptionString("terminal", "no")
        MPVLib.setOptionString("hwdec", "no")
        MPVLib.setOptionString("vd-lavc-threads", "2")
        MPVLib.setOptionString("cache", "yes")
        MPVLib.setOptionString("demuxer-max-bytes", "12MiB")
        MPVLib.setOptionString("demuxer-max-back-bytes", "4MiB")
        MPVLib.setOptionString("cache-secs", "4")
        MPVLib.setOptionString("demuxer-readahead-secs", "4")
        MPVLib.setOptionString("vo", "gpu")
        MPVLib.setOptionString("sub-auto", "fuzzy")
        MPVLib.setOptionString("msg-level", "all=warn")
        MPVLib.addObserver(observer)
        MPVLib.addLogObserver(logObserver)
        MPVLib.init()
        initialized = true
        holder.addCallback(this)
    }

    fun play(url: String, userAgent: String = "", referer: String = "") {
        check(initialized && !destroyed) { "libmpv fallback is not initialized" }
        ready = false
        pendingUrl = url
        pendingUserAgent = userAgent
        pendingReferer = referer
        if (hasSurface) loadPending()
    }

    fun stopPlayback() {
        if (initialized && !destroyed) runCatching { MPVLib.command(arrayOf("stop")) }
        pendingUrl = null
    }

    private fun loadPending() {
        val url = pendingUrl ?: return
        runCatching {
            if (pendingUserAgent.isNotBlank()) MPVLib.setPropertyString("user-agent", pendingUserAgent)
            if (pendingReferer.isNotBlank()) MPVLib.setPropertyString("referrer", pendingReferer)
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
            loadPending()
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
                MPVLib.setOptionString("force-window", "no")
                MPVLib.detachSurface()
            }
        }
    }

    fun release() {
        if (destroyed) return
        destroyed = true
        holder.removeCallback(this)
        if (initialized) {
            runCatching { MPVLib.removeObserver(observer) }
            runCatching { MPVLib.removeLogObserver(logObserver) }
            if (hasSurface) runCatching { MPVLib.detachSurface() }
            runCatching { MPVLib.destroy() }
        }
        initialized = false
        hasSurface = false
    }

    companion object { private const val TAG = "VELA-MPV" }
}
