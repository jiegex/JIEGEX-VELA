package com.jiegex.vela.tv

enum class DecoderMode(val storedValue: String, val label: String) {
    AUTO("auto", "自动"),
    HARDWARE("hardware", "硬件解码"),
    SOFTWARE("software", "软件解码");

    companion object {
        fun fromStored(value: String?): DecoderMode =
            values().firstOrNull { it.storedValue == value } ?: AUTO
    }
}

enum class AspectRatioMode(val storedValue: String, val label: String) {
    ORIGINAL("original", "原始比例"),
    FIT("fit", "适应屏幕"),
    FILL("fill", "铺满屏幕"),
    STRETCH("stretch", "拉伸画面");

    companion object {
        fun fromStored(value: String?): AspectRatioMode =
            values().firstOrNull { it.storedValue == value } ?: FIT
    }
}
