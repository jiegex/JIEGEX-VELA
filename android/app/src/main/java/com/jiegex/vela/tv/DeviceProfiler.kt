package com.jiegex.vela.tv

import android.app.ActivityManager
import android.content.Context
import android.os.Build

/**
 * Profiles device capability for UI-only rendering decisions.
 *
 * This profile must never be used to cap video resolution, disable hardware decoding,
 * reduce player buffers, or change Media3/libmpv selection.
 */
data class DeviceProfile(
    val supportedAbis: List<String>,
    val apiLevel: Int,
    val availableMemoryBytes: Long,
    val lowRamDevice: Boolean,
    val renderTier: RenderTier
) {
    enum class RenderTier { ENTRY, BALANCED, HIGH }

    val realtimeBlurAllowed: Boolean get() = renderTier == RenderTier.HIGH
    val complexListMotionAllowed: Boolean get() = renderTier != RenderTier.ENTRY
    val backgroundDecodeSampleSize: Int get() = when (renderTier) {
        RenderTier.ENTRY -> 4
        RenderTier.BALANCED -> 2
        RenderTier.HIGH -> 1
    }
}

object DeviceProfiler {
    fun profile(context: Context): DeviceProfile {
        val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val memory = ActivityManager.MemoryInfo().also(manager::getMemoryInfo)
        val lowRam = Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT && manager.isLowRamDevice
        val available = memory.availMem
        val legacyOr32Bit = Build.VERSION.SDK_INT < Build.VERSION_CODES.N ||
            Build.SUPPORTED_ABIS.none { it == "arm64-v8a" }
        val tier = when {
            lowRam || legacyOr32Bit || available < 512L * 1024L * 1024L -> DeviceProfile.RenderTier.ENTRY
            available < 1536L * 1024L * 1024L -> DeviceProfile.RenderTier.BALANCED
            else -> DeviceProfile.RenderTier.HIGH
        }
        return DeviceProfile(
            supportedAbis = Build.SUPPORTED_ABIS.toList(),
            apiLevel = Build.VERSION.SDK_INT,
            availableMemoryBytes = available,
            lowRamDevice = lowRam,
            renderTier = tier
        )
    }
}
