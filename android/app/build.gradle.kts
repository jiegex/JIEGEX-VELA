import java.net.URL
import java.util.zip.ZipFile
import java.io.RandomAccessFile
import java.security.MessageDigest

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val youtubeApiKey = providers.gradleProperty("YOUTUBE_API_KEY").orNull ?: System.getenv("YOUTUBE_API_KEY") ?: ""

android {
    namespace = "com.jiegex.vela.tv"
    compileSdk = 35

    buildFeatures { buildConfig = true }

    defaultConfig {
        applicationId = "com.jiegex.vela.tv"
        minSdk = 21
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        buildConfigField("String", "YOUTUBE_API_KEY", "\"${youtubeApiKey.replace("\\", "\\\\").replace("\"", "\\\"")}\"")
    }

    // Release outputs are split by ABI so 32-bit boxes never receive arm64 native libraries.
    splits {
        abi {
            isEnable = true
            reset()
            include("armeabi-v7a", "arm64-v8a")
            isUniversalApk = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

// Stable names for ABI-specific distributable APKs; keep a universal fallback.
android.applicationVariants.all {
    outputs.all {
        val output = this as com.android.build.gradle.internal.api.BaseVariantOutputImpl
        val abi = filters.find { it.filterType == com.android.build.OutputFile.ABI }?.identifier
        output.outputFileName = when (abi) {
            "armeabi-v7a" -> "VELA-android-armeabi-v7a.apk"
            "arm64-v8a" -> "VELA-android-arm64-v8a.apk"
            else -> "VELA-android-universal.apk"
        }
    }
}

// Use the upstream 2025-12-27 API-29 flavor: minSdk 21, with both required ARM ABIs.
val prepareMpvNativeLibs by tasks.registering {
    val nativeDir = layout.buildDirectory.dir("generated/mpv/jniLibs")
    val archive = layout.buildDirectory.file("mpv-native/app-api29-universal-release.apk")
    outputs.dir(nativeDir)
    inputs.property("mpvReleaseTag", "2025-12-27")
    doLast {
        val requiredAbis = listOf("arm64-v8a", "armeabi-v7a")
        fun complete(): Boolean = requiredAbis.all { abi ->
            val dir = File(nativeDir.get().asFile, abi)
            File(dir, "libmpv.so").isFile && File(dir, "libplayer.so").isFile
        }
        if (!complete()) {
            nativeDir.get().asFile.deleteRecursively()
            val apk = archive.get().asFile
            apk.parentFile.mkdirs()
            if (!apk.isFile || apk.length() < 10_000_000L) {
                val connection = URL("https://github.com/mpv-android/mpv-android/releases/download/2025-12-27/app-api29-universal-release.apk").openConnection()
                connection.connectTimeout = 30_000
                connection.readTimeout = 120_000
                connection.setRequestProperty("User-Agent", "JIEGEX-VELA-Build")
                connection.getInputStream().use { input -> apk.outputStream().use { output -> input.copyTo(output) } }
            }
            // Pin the exact upstream release asset before extracting native code.
            check(apk.length() == 70_121_244L) { "Unexpected mpv-android release APK size" }
            val digest = MessageDigest.getInstance("SHA-256")
            apk.inputStream().use { input ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    digest.update(buffer, 0, count)
                }
            }
            val actualSha256 = digest.digest().joinToString("") { "%02x".format(it) }
            check(actualSha256 == "3603923ac687e5685b6c0b59d1a77c0f853739522cee02c52ff1d81835c756c7") {
                "mpv-android release APK SHA-256 mismatch"
            }
            ZipFile(apk).use { zip ->
                val entries = zip.entries()
                while (entries.hasMoreElements()) {
                    val entry = entries.nextElement()
                    if (entry.isDirectory || !entry.name.startsWith("lib/")) continue
                    val parts = entry.name.split("/")
                    if (parts.size != 3 || parts[1] !in requiredAbis || !parts[2].endsWith(".so")) continue
                    val target = File(File(nativeDir.get().asFile, parts[1]), parts[2])
                    target.parentFile.mkdirs()
                    zip.getInputStream(entry).use { input -> target.outputStream().use { output -> input.copyTo(output) } }
                }
            }
            check(complete()) {
                "libmpv native extraction failed: expected libmpv.so and libplayer.so for arm64-v8a and armeabi-v7a"
            }
        }
    }
}
val verifyMpvNativeLibs by tasks.registering {
    dependsOn(prepareMpvNativeLibs)
    doLast {
        val expected = mapOf("arm64-v8a" to Pair(2, 183), "armeabi-v7a" to Pair(1, 40))
        expected.forEach { (abi, signature) ->
            val dir = File(layout.buildDirectory.dir("generated/mpv/jniLibs").get().asFile, abi)
            val libraries = dir.listFiles()?.filter { it.isFile && it.name.endsWith(".so") }.orEmpty()
            check(libraries.any { it.name == "libmpv.so" } && libraries.any { it.name == "libplayer.so" }) {
                "Missing libmpv JNI libraries for $abi"
            }
            libraries.forEach { library ->
                RandomAccessFile(library, "r").use { elf ->
                    val header = ByteArray(20)
                    elf.readFully(header)
                    check(header[0] == 0x7f.toByte() && header[1] == 'E'.code.toByte() &&
                        header[2] == 'L'.code.toByte() && header[3] == 'F'.code.toByte()) {
                        "Invalid ELF native library: ${library.name}"
                    }
                    val elfClass = header[4].toInt() and 0xff
                    val machine = (header[18].toInt() and 0xff) or ((header[19].toInt() and 0xff) shl 8)
                    check(elfClass == signature.first && machine == signature.second) {
                        "Wrong ELF ABI for ${library.name} in $abi (class=$elfClass, machine=$machine)"
                    }
                }
            }
        }
    }
}
android.sourceSets["main"].jniLibs.srcDir(layout.buildDirectory.dir("generated/mpv/jniLibs"))
tasks.named("preBuild").configure { dependsOn(verifyMpvNativeLibs) }

val verifyMpvReleaseLicense by tasks.registering {
    doLast {
        error("Release APK is blocked: the pinned mpv-android 2025-12-27 native payload was built with GPL-enabled mpv/FFmpeg flags. Replace it with a reproducible LGPL-only build and verified source/notice bundle before enabling distribution.")
    }
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    dependsOn(verifyMpvReleaseLicense)
}

tasks.configureEach {
    if (name == "assembleDebug") {
        doLast {
            val apks = fileTree("build/outputs/apk/debug") { include("**/*.apk") }.files
            val universal = apks.firstOrNull { apk ->
                runCatching {
                    ZipFile(apk).use { zip ->
                        zip.getEntry("lib/arm64-v8a/libmpv.so") != null &&
                            zip.getEntry("lib/armeabi-v7a/libmpv.so") != null
                    }
                }.getOrDefault(false)
            }
            check(universal != null) { "Debug universal fallback APK with both ARM ABIs was not produced" }
            ZipFile(universal).use { zip ->
                listOf("arm64-v8a", "armeabi-v7a").forEach { abi ->
                    listOf("libmpv.so", "libplayer.so").forEach { name ->
                        check(zip.getEntry("lib/$abi/$name") != null) {
                            "Debug universal APK is missing $abi/$name"
                        }
                    }
                }
            }
        }
    }
}

dependencies {
    implementation("androidx.media3:media3-exoplayer:1.6.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.6.1")
    implementation("androidx.media3:media3-exoplayer-dash:1.6.1")
    implementation("androidx.media3:media3-datasource-okhttp:1.6.1")
    implementation("androidx.media3:media3-ui:1.6.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    // Pure-Java QR encoder; no Google Play Services dependency (Android 5.0+).
    implementation("com.google.zxing:core:3.5.3")
}
