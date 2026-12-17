package `is`.xyz.mpv

import android.content.Context
import android.graphics.Bitmap
import android.view.Surface

/** JNI contract from mpv-android 2025-12-27 (API 21 compatible build). */
@Suppress("unused")
object MPVLib {
    init {
        System.loadLibrary("mpv")
        System.loadLibrary("player")
    }

    external fun create(appctx: Context)
    external fun init()
    external fun destroy()
    external fun attachSurface(surface: Surface)
    external fun detachSurface()
    external fun command(cmd: Array<out String>)
    external fun setOptionString(name: String, value: String): Int
    external fun grabThumbnail(dimension: Int): Bitmap?
    external fun getPropertyInt(property: String): Int?
    external fun setPropertyInt(property: String, value: Int)
    external fun getPropertyDouble(property: String): Double?
    external fun setPropertyDouble(property: String, value: Double)
    external fun getPropertyBoolean(property: String): Boolean?
    external fun setPropertyBoolean(property: String, value: Boolean)
    external fun getPropertyString(property: String): String?
    external fun setPropertyString(property: String, value: String)
    external fun observeProperty(property: String, format: Int)

    private val observers = mutableListOf<EventObserver>()
    @JvmStatic fun addObserver(observer: EventObserver) { synchronized(observers) { observers.add(observer) } }
    @JvmStatic fun removeObserver(observer: EventObserver) { synchronized(observers) { observers.remove(observer) } }

    @JvmStatic fun eventProperty(property: String, value: Long) { synchronized(observers) { observers.toList().forEach { it.eventProperty(property, value) } } }
    @JvmStatic fun eventProperty(property: String, value: Boolean) { synchronized(observers) { observers.toList().forEach { it.eventProperty(property, value) } } }
    @JvmStatic fun eventProperty(property: String, value: Double) { synchronized(observers) { observers.toList().forEach { it.eventProperty(property, value) } } }
    @JvmStatic fun eventProperty(property: String, value: String) { synchronized(observers) { observers.toList().forEach { it.eventProperty(property, value) } } }
    @JvmStatic fun eventProperty(property: String) { synchronized(observers) { observers.toList().forEach { it.eventProperty(property) } } }
    @JvmStatic fun event(eventId: Int) { synchronized(observers) { observers.toList().forEach { it.event(eventId) } } }

    private val logObservers = mutableListOf<LogObserver>()
    @JvmStatic fun addLogObserver(observer: LogObserver) { synchronized(logObservers) { logObservers.add(observer) } }
    @JvmStatic fun removeLogObserver(observer: LogObserver) { synchronized(logObservers) { logObservers.remove(observer) } }
    @JvmStatic fun logMessage(prefix: String, level: Int, text: String) {
        synchronized(logObservers) { logObservers.toList().forEach { it.logMessage(prefix, level, text) } }
    }

    interface EventObserver {
        fun eventProperty(property: String)
        fun eventProperty(property: String, value: Long)
        fun eventProperty(property: String, value: Boolean)
        fun eventProperty(property: String, value: String)
        fun eventProperty(property: String, value: Double)
        fun event(eventId: Int)
    }
    interface LogObserver { fun logMessage(prefix: String, level: Int, text: String) }

    object MpvFormat {
        const val MPV_FORMAT_NONE = 0
        const val MPV_FORMAT_STRING = 1
        const val MPV_FORMAT_OSD_STRING = 2
        const val MPV_FORMAT_FLAG = 3
        const val MPV_FORMAT_INT64 = 4
        const val MPV_FORMAT_DOUBLE = 5
        const val MPV_FORMAT_NODE = 6
        const val MPV_FORMAT_NODE_ARRAY = 7
        const val MPV_FORMAT_NODE_MAP = 8
        const val MPV_FORMAT_BYTE_ARRAY = 9
    }
    object MpvEvent {
        const val MPV_EVENT_NONE = 0
        const val MPV_EVENT_SHUTDOWN = 1
        const val MPV_EVENT_LOG_MESSAGE = 2
        const val MPV_EVENT_GET_PROPERTY_REPLY = 3
        const val MPV_EVENT_SET_PROPERTY_REPLY = 4
        const val MPV_EVENT_COMMAND_REPLY = 5
        const val MPV_EVENT_START_FILE = 6
        const val MPV_EVENT_END_FILE = 7
        const val MPV_EVENT_FILE_LOADED = 8
        const val MPV_EVENT_IDLE = 11
        const val MPV_EVENT_TICK = 14
        const val MPV_EVENT_CLIENT_MESSAGE = 16
        const val MPV_EVENT_VIDEO_RECONFIG = 17
        const val MPV_EVENT_AUDIO_RECONFIG = 18
        const val MPV_EVENT_SEEK = 20
        const val MPV_EVENT_PLAYBACK_RESTART = 21
        const val MPV_EVENT_PROPERTY_CHANGE = 22
        const val MPV_EVENT_QUEUE_OVERFLOW = 24
        const val MPV_EVENT_HOOK = 25
    }
    object MpvLogLevel {
        const val MPV_LOG_LEVEL_NONE = 0
        const val MPV_LOG_LEVEL_FATAL = 10
        const val MPV_LOG_LEVEL_ERROR = 20
        const val MPV_LOG_LEVEL_WARN = 30
        const val MPV_LOG_LEVEL_INFO = 40
        const val MPV_LOG_LEVEL_V = 50
        const val MPV_LOG_LEVEL_DEBUG = 60
        const val MPV_LOG_LEVEL_TRACE = 70
    }
}
