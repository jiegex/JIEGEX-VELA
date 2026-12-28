package com.jiegex.vela.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SourceRouteIdentityTest {
    @Test
    fun parserCarriesSourceIdIntoEveryParsedRoute() {
        val channels = LiveSourceParser.parse(
            """
            #EXTM3U
            #EXTINF:-1,央视一套
            https://cdn.example/live.m3u8
            """.trimIndent(),
            "source-alpha"
        )
        assertEquals("source-alpha", channels.single().route.sourceId)
    }

    @Test
    fun parserPreservesSameUrlWhenSourceOrRequestHeadersDiffer() {
        val playlist = """
            #EXTM3U
            #EXTINF:-1,央视一套
            #EXTVLCOPT:http-user-agent=Agent-A
            https://cdn.example/live.m3u8
            #EXTINF:-1,央视一套
            #EXTVLCOPT:http-user-agent=Agent-B
            https://cdn.example/live.m3u8
            """.trimIndent()
        val alpha = LiveSourceParser.parse(playlist, "source-alpha").single().routes
        val beta = LiveSourceParser.parse(playlist, "source-beta").single().routes
        assertEquals(2, alpha.size)
        assertNotEquals(alpha[0].identityKey, alpha[1].identityKey)
        assertNotEquals(alpha[0].identityKey, beta.first().identityKey)
        assertEquals("source-alpha", alpha.first().sourceId)
        assertEquals("Agent-A", alpha.first().userAgent)
        assertEquals("Agent-B", alpha.last().userAgent)
    }

    @Test
    fun exactDuplicateRouteIdentityIsDeduplicated() {
        val playlist = """
            #EXTM3U
            #EXTINF:-1,央视一套
            https://cdn.example/live.m3u8
            #EXTINF:-1,央视一套
            https://cdn.example/live.m3u8
            """.trimIndent()
        val routes = LiveSourceParser.parse(playlist, "source-alpha").single().routes
        assertEquals(1, routes.size)
        assertTrue(routes.single().identityKey.contains("source-alpha"))
    }
}
