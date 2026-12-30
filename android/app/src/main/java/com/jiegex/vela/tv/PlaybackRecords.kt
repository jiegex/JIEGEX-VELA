package com.jiegex.vela.tv

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.text.Normalizer
import java.util.Locale
import java.util.UUID

data class WatchRecord(
    val schemaVersion: String = "1.0.0",
    val id: String,
    val matchKey: String,
    val title: String,
    val year: Int,
    val episodeIndex: Int,
    val sourceId: String?,
    val vodId: String?,
    val positionMs: Long,
    val durationMs: Long?,
    val completed: Boolean,
    val updatedAtMs: Long,
    val isDeleted: Boolean = false
) {
    fun toJson() = JSONObject().apply {
        put("schemaVersion", schemaVersion); put("id", id); put("matchKey", matchKey)
        put("title", title); put("year", year); put("episodeIndex", episodeIndex)
        sourceId?.let { put("sourceId", it) }; vodId?.let { put("vodId", it) }
        put("positionMs", positionMs); durationMs?.let { put("durationMs", it) }
        put("completed", completed); put("updatedAtMs", updatedAtMs); put("isDeleted", isDeleted)
    }
}

class WatchHistory(context: Context) {
    private val prefs = context.getSharedPreferences("vela_watch_history", Context.MODE_PRIVATE)

    fun matchKey(title: String, year: Int, episodeIndex: Int): String {
        val normalized = Normalizer.normalize(title.trim(), Normalizer.Form.NFKC)
            .lowercase(Locale.ROOT).replace(Regex("""[\s\p{Punct}，。！？、：；（）【】《》“”‘’]+"""), "")
        return "${normalized.ifBlank { "untitled" }}_${year.coerceIn(0, 2200).toString().padStart(4, '0')}_${episodeIndex.coerceAtLeast(0)}"
    }

    @Synchronized fun save(title: String, year: Int, episodeIndex: Int, positionMs: Long,
                           durationMs: Long?, sourceId: String? = null, vodId: String? = null): WatchRecord {
        val key = matchKey(title, year, episodeIndex)
        val old = all().firstOrNull { it.matchKey == key }
        val now = System.currentTimeMillis()
        val record = WatchRecord(id = old?.id ?: UUID.randomUUID().toString(), matchKey = key,
            title = title, year = year, episodeIndex = episodeIndex, sourceId = sourceId, vodId = vodId,
            positionMs = positionMs.coerceAtLeast(0), durationMs = durationMs?.coerceAtLeast(0),
            completed = durationMs != null && durationMs > 0 && positionMs >= durationMs * 0.95,
            updatedAtMs = now)
        val arr = JSONArray()
        (all().filterNot { it.matchKey == key } + record).forEach { arr.put(it.toJson()) }
        check(prefs.edit().putString("records", arr.toString()).commit())
        return record
    }

    fun find(title: String, year: Int, episodeIndex: Int) =
        all().firstOrNull { it.matchKey == matchKey(title, year, episodeIndex) && !it.isDeleted }

    fun all(): List<WatchRecord> {
        val arr = runCatching { JSONArray(prefs.getString("records", "[]")) }.getOrElse { JSONArray() }
        return (0 until arr.length()).mapNotNull { i ->
            runCatching {
                val o = arr.getJSONObject(i)
                WatchRecord(id=o.getString("id"), matchKey=o.getString("matchKey"), title=o.getString("title"),
                    year=o.getInt("year"), episodeIndex=o.getInt("episodeIndex"),
                    sourceId=o.optString("sourceId").takeIf { it.isNotBlank() },
                    vodId=o.optString("vodId").takeIf { it.isNotBlank() },
                    positionMs=o.optLong("positionMs"), durationMs=if (o.has("durationMs")) o.optLong("durationMs") else null,
                    completed=o.optBoolean("completed"), updatedAtMs=o.getLong("updatedAtMs"),
                    isDeleted=o.optBoolean("isDeleted"))
            }.getOrNull()
        }.filterNot { it.isDeleted }
    }
}

data class EpisodeSkipMarker(
    val title: String,
    val year: Int,
    val introEndMs: Long = 0L,
    val outroRemainingMs: Long = 0L,
    val updatedAtMs: Long = 0L,
    val schemaVersion: Int = 1,
    internal val legacyOutroStartMs: Long = 0L
) {
    fun outroRemainingFor(durationMs: Long): Long =
        EpisodeSkipPolicy.outroRemainingFor(durationMs, outroRemainingMs, legacyOutroStartMs)
}

/** Small persistent marker store keyed by normalized series identity, independent of source and episode. */
class EpisodeSkipStore(context: Context) {
    private val prefs = context.getSharedPreferences("vela_episode_skip_markers", Context.MODE_PRIVATE)

    fun seriesKey(title: String, year: Int): String {
        val normalized = Normalizer.normalize(title.trim(), Normalizer.Form.NFKC)
            .lowercase(Locale.ROOT)
            .replace(Regex("""[\\s\\p{Punct}，。！？、：；（）【】《》“”‘’]+"""), "")
        return "${normalized.ifBlank { "untitled" }}_${year.coerceIn(0, 2200).toString().padStart(4, '0')}"
    }

    @Synchronized fun get(title: String, year: Int): EpisodeSkipMarker {
        val key = seriesKey(title, year)
        val json = runCatching { JSONObject(prefs.getString(key, "{}")) }.getOrElse { JSONObject() }
        return EpisodeSkipMarker(
            title = title.trim(), year = year.coerceIn(0, 2200),
            introEndMs = json.optLong("introEndMs").coerceAtLeast(0),
            outroRemainingMs = json.optLong("outroRemainingMs").coerceAtLeast(0),
            updatedAtMs = json.optLong("updatedAtMs").coerceAtLeast(0),
            schemaVersion = json.optInt("schemaVersion", 1).coerceAtLeast(1),
            legacyOutroStartMs = if (json.has("outroRemainingMs")) 0L else json.optLong("outroStartMs").coerceAtLeast(0)
        )
    }

    @Synchronized fun setIntroEnd(title: String, year: Int, positionMs: Long): EpisodeSkipMarker =
        persist(get(title, year).copy(introEndMs = positionMs.coerceAtLeast(0), updatedAtMs = System.currentTimeMillis()))

    @Synchronized fun setOutroRemaining(title: String, year: Int, remainingMs: Long): EpisodeSkipMarker? {
        if (remainingMs <= 0L) return null
        return persist(get(title, year).copy(outroRemainingMs = remainingMs, legacyOutroStartMs = 0L, updatedAtMs = System.currentTimeMillis()))
    }

    @Synchronized fun clearIntro(title: String, year: Int) =
        persist(get(title, year).copy(introEndMs = 0L, updatedAtMs = System.currentTimeMillis()))

    @Synchronized fun clearOutro(title: String, year: Int) =
        persist(get(title, year).copy(outroRemainingMs = 0L, legacyOutroStartMs = 0L, updatedAtMs = System.currentTimeMillis()))

    @Synchronized fun reset(title: String, year: Int) {
        prefs.edit().remove(seriesKey(title, year)).commit()
    }

    private fun persist(marker: EpisodeSkipMarker): EpisodeSkipMarker {
        val key = seriesKey(marker.title, marker.year)
        check(prefs.edit().putString(key, JSONObject().apply {
            put("title", marker.title); put("year", marker.year)
            put("introEndMs", marker.introEndMs); put("outroRemainingMs", marker.outroRemainingMs)
            put("updatedAtMs", marker.updatedAtMs); put("schemaVersion", marker.schemaVersion)
        }.toString()).commit())
        return marker
    }
}

class DanmakuStore(context: Context) {
    private val prefs = context.getSharedPreferences("vela_danmaku_store", Context.MODE_PRIVATE)
    private val keys = EpisodeSkipStore(context)

    @Synchronized fun add(title: String, year: Int, message: String) {
        if (title.isBlank() || message.isBlank()) return
        val key = keys.seriesKey(title, year)
        val array = runCatching { JSONArray(prefs.getString(key, "[]")) }.getOrElse { JSONArray() }
        array.put(JSONObject().put("text", message.take(140)).put("at", System.currentTimeMillis()))
        while (array.length() > 100) array.remove(0)
        prefs.edit().putString(key, array.toString()).apply()
    }

    @Synchronized fun recent(title: String, year: Int, limit: Int = 20): List<String> {
        if (title.isBlank()) return emptyList()
        val key = keys.seriesKey(title, year)
        val array = runCatching { JSONArray(prefs.getString(key, "[]")) }.getOrElse { JSONArray() }
        return (0 until array.length()).mapNotNull { array.optJSONObject(it)?.optString("text")?.takeIf(String::isNotBlank) }
            .takeLast(limit.coerceIn(1, 100))
    }
}

class Diagnostics(context: Context) {
    private val prefs = context.getSharedPreferences("vela_diagnostics", Context.MODE_PRIVATE)

    @Synchronized fun log(sessionId: String, event: String, detail: String = "", elapsedMs: Long? = null) {
        val arr = runCatching { JSONArray(prefs.getString("events", "[]")) }.getOrElse { JSONArray() }
        arr.put(JSONObject().apply {
            put("sessionId", sessionId); put("event", event); put("detail", detail.take(500))
            put("occurredAtMs", System.currentTimeMillis()); elapsedMs?.let { put("elapsedMs", it.coerceAtLeast(0)) }
        })
        while (arr.length() > 300) arr.remove(0)
        prefs.edit().putString("events", arr.toString()).apply()
    }

    fun logStateTransition(
        sessionId: String,
        previous: PlaybackUiState?,
        current: PlaybackUiState,
        routeRole: RouteRole?,
        engine: PlaybackEngineKind?,
        routeNumber: Int
    ) {
        log(sessionId, "STATE_TRANSITION", buildStateTransitionDiagnosticDetail(
            previous, current, routeRole, engine, routeNumber
        ))
    }

    fun dump(): String {
        val arr = runCatching { JSONArray(prefs.getString("events", "[]")) }.getOrElse { JSONArray() }
        return (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            "${o.optLong("occurredAtMs")} · ${o.optString("sessionId").take(8)} · ${o.optString("event")} · ${o.optString("detail")}" +
                if (o.has("elapsedMs")) " · ${o.optLong("elapsedMs")}ms" else ""
        }.asReversed().joinToString("\n").ifBlank { "暂无播放诊断记录" }
    }
}

internal fun buildStateTransitionDiagnosticDetail(
    previous: PlaybackUiState?,
    current: PlaybackUiState,
    routeRole: RouteRole?,
    engine: PlaybackEngineKind?,
    routeNumber: Int
): String = buildString {
    append("from=").append(previous?.name ?: "NONE")
    append(";to=").append(current.name)
    append(";routeRole=").append(routeRole?.name ?: "UNKNOWN")
    append(";engine=").append(engine?.name ?: "UNKNOWN")
    append(";route=").append(routeNumber.coerceAtLeast(0))
}

