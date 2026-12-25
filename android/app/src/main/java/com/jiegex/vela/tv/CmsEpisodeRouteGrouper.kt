package com.jiegex.vela.tv

/**
 * Groups episode URLs by the episode label, so source lines become alternate routes
 * for the same episode instead of duplicate episode rows or accidental next episodes.
 */
data class CmsEpisodeRouteGroup(
    val episodeName: String,
    val routes: List<Pair<String, String>>
) {
    val routeInput: String
        get() = routes.map { it.second }.distinct().joinToString("\n")
}

object CmsEpisodeRouteGrouper {
    private fun normalizeEpisodeKey(value: String): String {
        val compact = value.trim().replace(Regex("\\s+"), "")
        return compact.replace(Regex("""第0+(\\d+)集""")) { "第${it.groupValues[1]}集" }
    }

    fun group(lines: List<CmsEpisodeLine>): List<CmsEpisodeRouteGroup> {
        val labels = linkedMapOf<String, String>()
        val routes = linkedMapOf<String, MutableList<Pair<String, String>>>()
        for (line in lines) {
            for ((episodeName, url) in line.episodes) {
                val label = episodeName.trim()
                val cleanUrl = url.trim()
                if (label.isBlank() || cleanUrl.isBlank()) continue
                val key = normalizeEpisodeKey(label)
                if (key.isBlank()) continue
                labels.putIfAbsent(key, label)
                val episodeRoutes = routes.getOrPut(key) { mutableListOf() }
                if (episodeRoutes.none { it.second == cleanUrl }) {
                    episodeRoutes += line.lineName to cleanUrl
                }
            }
        }
        return routes.mapNotNull { (key, episodeRoutes) ->
            episodeRoutes.takeIf { it.isNotEmpty() }?.let {
                CmsEpisodeRouteGroup(labels[key] ?: key, it.toList())
            }
        }
    }

    fun normalizeLabel(value: String): String = normalizeEpisodeKey(value)
}
