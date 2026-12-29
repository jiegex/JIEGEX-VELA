package com.jiegex.vela.tv

import org.junit.Assert.assertEquals
import org.junit.Test

class PlaybackPresentationTest {
    @Test fun decoderModeDefaultsToAutoAndRejectsUnknownValues() {
        assertEquals(DecoderMode.AUTO, DecoderMode.fromStored(null))
        assertEquals(DecoderMode.AUTO, DecoderMode.fromStored("unknown"))
        assertEquals(DecoderMode.HARDWARE, DecoderMode.fromStored("hardware"))
        assertEquals(DecoderMode.SOFTWARE, DecoderMode.fromStored("software"))
    }

    @Test fun aspectRatioModeDefaultsToFitAndRestoresAllFourModes() {
        assertEquals(AspectRatioMode.FIT, AspectRatioMode.fromStored(null))
        assertEquals(AspectRatioMode.FIT, AspectRatioMode.fromStored("bad"))
        assertEquals(AspectRatioMode.ORIGINAL, AspectRatioMode.fromStored("original"))
        assertEquals(AspectRatioMode.FILL, AspectRatioMode.fromStored("fill"))
        assertEquals(AspectRatioMode.STRETCH, AspectRatioMode.fromStored("stretch"))
    }
}
