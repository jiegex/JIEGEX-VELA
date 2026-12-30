package com.jiegex.vela.tv

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class QrTransferPolicyTest {
    @Test fun acceptsHttpAndHttpsM3UAndCmsEndpointsWithoutUserInfo() {
        assertEquals(
            "https://example.com/live.m3u",
            QrTransferPolicy.validateUrl(" https://example.com/live.m3u ")
        )
        assertEquals(
            "https://example.com/api.php/provide/vod",
            QrTransferPolicy.validateUrl("https://example.com/api.php/provide/vod")
        )
        assertEquals("http://192.168.1.8/live.txt", QrTransferPolicy.validateUrl("http://192.168.1.8/live.txt"))
    }

    @Test fun rejectsCredentialsDangerousSchemesAndExecutableResources() {
        listOf(
            "https://user:password@example.com/live.m3u",
            "https://example.com/live.m3u?username=alice",
            "https://example.com/live.m3u?password=secret",
            "file:///sdcard/list.m3u",
            "javascript:alert(1)",
            "https://example.com/spider.jar",
            "https://example.com/source.js",
            "https://example.com/source.mjs",
            "https://example.com/plugin.dex",
            "https://example.com/app.apk"
        ).forEach { url ->
            assertThrows(IllegalArgumentException::class.java) { QrTransferPolicy.validateUrl(url) }
        }
    }

    @Test fun rejectsSpiderTypeThreeIncludingEncodedAndCaseVariantParameters() {
        listOf(
            "https://example.com/config?type=3",
            "https://example.com/config?TYPE=3",
            "https://example.com/config?%74ype=%33",
            "https://example.com/config?ac=list&type=3&foo=bar"
        ).forEach { url ->
            assertThrows(IllegalArgumentException::class.java) { QrTransferPolicy.validateUrl(url) }
        }
    }

    @Test fun rejectsEmptyMalformedAndOversizedUrls() {
        listOf(
            "",
            "https://",
            "ftp://example.com/list",
            "https://example.com/" + "x".repeat(4100)
        ).forEach { url ->
            assertThrows(Exception::class.java) { QrTransferPolicy.validateUrl(url) }
        }
    }
}
