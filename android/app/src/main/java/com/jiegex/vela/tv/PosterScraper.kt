package com.jiegex.vela.tv

import android.content.Context
import okhttp3.Request
import org.json.JSONObject
import java.net.URLEncoder
import java.util.Locale

data class PosterMetadata(
    val title: String,
    val year: Int,
    val overview: String,
    val posterUrl: String,
    val rating: String
)

/** Lightweight, opt-in TMDB scraper with a local metadata cache and filename fallback. */
object PosterScraper {
    private const val PREFS = "vela_poster_cache"
    private const val TOKEN_KEY = "tmdb_read_token"
    private const val API = "https://api.themoviedb.org/3"

    fun token(context: Context): String =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(TOKEN_KEY, "").orEmpty()

    fun saveToken(context: Context, value: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(TOKEN_KEY, value.trim()).apply()
    }

    fun parseFileName(fileName: String): Pair<String, Int> {
        val base = fileName.substringBeforeLast('.', fileName)
        val year = Regex("(19|20)\\d{2}").find(base)?.value?.toIntOrNull() ?: 0
        val title = base
            .replace(Regex("(?i)S\\d{1,2}E\\d{1,3}"), " ")
            .replace(Regex("(?i)\\b(19|20)\\d{2}\\b"), " ")
            .replace(Regex("(?i)\\b(2160p|4k|1080p|720p|480p|HDR10?|DV|WEB-DL|WEBRip|BluRay|x26[45]|HEVC|AAC|DTS)\\b"), " ")
            .replace(Regex("[._]+"), " ")
            .replace(Regex("\\[[^]]*]|\\([^)]*\\)"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()
        return (title.ifBlank { base }) to year
    }

    fun lookup(context: Context, fileName: String): PosterMetadata {
        val (title, year) = parseFileName(fileName)
        val fallback = PosterMetadata(title, year, "", "", "")
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val cacheKey = "item_" + title.lowercase(Locale.ROOT).hashCode() + "_" + year
        prefs.getString(cacheKey, null)?.let { cached ->
            runCatching {
                val json = JSONObject(cached)
                return PosterMetadata(json.optString("title", title), json.optInt("year", year),
                    json.optString("overview"), json.optString("posterUrl"), json.optString("rating"))
            }
        }
        val token = token(context)
        if (token.isBlank() || title.isBlank()) return fallback
        return runCatching {
            val query = URLEncoder.encode(title, "UTF-8")
            val yearQuery = if (year > 0) "&year=$year" else ""
            val request = Request.Builder()
                .url("$API/search/multi?query=$query&include_adult=false$yearQuery")
                .header("Authorization", "Bearer $token")
                .header("Accept", "application/json")
                .build()
            NetworkCompat.httpClient().newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@use fallback
                val results = JSONObject(response.body?.string().orEmpty()).optJSONArray("results")
                    ?: return@use fallback
                if (results.length() == 0) return@use fallback
                val item = (0 until results.length()).map { results.optJSONObject(it) }
                    .filterNotNull().firstOrNull { it.optString("media_type") != "person" }
                    ?: return@use fallback
                val date = item.optString("release_date").ifBlank { item.optString("first_air_date") }
                val resolvedYear = date.take(4).toIntOrNull() ?: year
                val posterPath = item.optString("poster_path")
                val metadata = PosterMetadata(
                    item.optString("title").ifBlank { item.optString("name", title) },
                    resolvedYear,
                    item.optString("overview"),
                    if (posterPath.isNotBlank() && posterPath != "null") "https://image.tmdb.org/t/p/original$posterPath" else "",
                    item.optDouble("vote_average", 0.0).takeIf { it > 0 }?.let { String.format(Locale.US, "%.1f", it) }.orEmpty()
                )
                val json = JSONObject().put("title", metadata.title).put("year", metadata.year)
                    .put("overview", metadata.overview).put("posterUrl", metadata.posterUrl).put("rating", metadata.rating)
                prefs.edit().putString(cacheKey, json.toString()).apply()
                metadata
            }
        }.getOrDefault(fallback)
    }
}
