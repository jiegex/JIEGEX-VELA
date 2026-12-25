package com.jiegex.vela.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CmsEpisodeRouteGrouperTest {
    @Test
    fun mergesSameEpisodeAcrossSourceLinesAndKeepsEpisodeOrder() {
        val lines = listOf(
            CmsEpisodeLine("主线", listOf(
                "第01集" to "https://a.example/ep1.m3u8",
                "第02集" to "https://a.example/ep2.m3u8"
            )),
            CmsEpisodeLine("备用线", listOf(
                "第1集" to "https://b.example/ep1.m3u8",
                "第2集" to "https://b.example/ep2.m3u8"
            ))
        )

        val groups = CmsEpisodeRouteGrouper.group(lines)

        assertEquals(2, groups.size)
        assertEquals("第01集", groups[0].episodeName)
        assertEquals(2, groups[0].routes.size)
        assertEquals(
            "https://a.example/ep1.m3u8\nhttps://b.example/ep1.m3u8",
            groups[0].routeInput
        )
        assertEquals("第02集", groups[1].episodeName)
        assertEquals(2, groups[1].routes.size)
    }

    @Test
    fun removesDuplicateUrlsAndIgnoresBlankRows() {
        val groups = CmsEpisodeRouteGrouper.group(
            listOf(
                CmsEpisodeLine("主线", listOf("第1集" to "https://a.example/ep1.m3u8")),
                CmsEpisodeLine("备用线", listOf(
                    "第1集" to "https://a.example/ep1.m3u8",
                    " " to "https://a.example/blank.m3u8",
                    "第1集" to "https://b.example/ep1.m3u8"
                ))
            )
        )

        assertEquals(1, groups.size)
        assertEquals(2, groups.single().routes.size)
        assertEquals(2, groups.single().routeInput.lines().size)
        assertTrue(CmsEpisodeRouteGrouper.normalizeLabel("第01集") == CmsEpisodeRouteGrouper.normalizeLabel("第1集"))
    }
}
