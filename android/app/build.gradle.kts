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
    val nativeDir = layout.projectDirectory.dir("src/main/jniLibs")
    outputs.dir(nativeDir)
    doLast {
        listOf("arm64-v8a", "armeabi-v7a").forEach { abi ->
            val dir = File(nativeDir.asFile, abi)
            check(File(dir, "libmpv.so").isFile && File(dir, "libplayer.so").isFile) {
                "Missing reproducible LGPL-only libmpv JNI payload for $abi. Run scripts/build_lgpl_native.sh first."
            }
        }
    }
}
val verifyMpvNativeLibs by tasks.registering {
    dependsOn(prepareMpvNativeLibs)
    doLast {
        val expected = mapOf("arm64-v8a" to Pair(2, 183), "armeabi-v7a" to Pair(1, 40))
        expected.forEach { (abi, signature) ->
            val dir = File(layout.projectDirectory.dir("src/main/jniLibs").asFile, abi)
            val libraries = dir.listFiles()?.filter { it.isFile && it.name.endsWith(".so") }.orEmpty()
            check(libraries.any { it.name == "libmpv.so" } && libraries.any { it.name == "libplayer.so" }) {
                "Missing libmpv JNI libraries for $abi"
            }
            libraries.forEach { library ->
                RandomAccessFile(library, "r").use { elf ->
                    val header = ByteArray(20)
                    elf.readFully(header)
                    check(header[0] == 0x7f.toByte() && header[1] == 69.toByte() &&
                        header[2] == 76.toByte() && header[3] == 70.toByte()) {
                        "Invalid ELF native library: \${library.name}"
                    }
                    val elfClass = header[4].toInt() and 0xff
                    val machine = (header[18].toInt() and 0xff) or ((header[19].toInt() and 0xff) shl 8)
                    check(elfClass == signature.first && machine == signature.second) {
                        "Wrong ELF ABI for \${library.name} in $abi (class=$elfClass, machine=$machine)"
                    }
                }
            }
        }
    }
}
android.sourceSets["main"].jniLibs.srcDir("src/main/jniLibs")

val verifyMpvReleaseLicense by tasks.registering {
    doLast {
        val noticeDir = file("src/main/native-license")
        val notice = File(noticeDir, "THIRD_PARTY_NOTICES.md")
        val metadata = File(noticeDir, "native-build-metadata.json")
        val sbom = File(noticeDir, "SBOM.spdx.json")
        val binarySbom = File(noticeDir, "native-binaries.spdx.json")
        val sourceBundle = File(noticeDir, "native-source-bundle.tar.gz")
        check(notice.isFile && metadata.isFile && sbom.isFile && binarySbom.isFile && sourceBundle.isFile) {
            "Release blocked: missing LGPL native source/notice/SBOM bundle. Run scripts/build_lgpl_native.sh."
        }
        val manifest = metadata.readText()
        check(manifest.contains("\"licenseProfile\": \"LGPL-only\"") &&
            manifest.contains("\"mpvGpl\": false") && manifest.contains("\"ffmpegGpl\": false") &&
            manifest.contains("\"ffmpegNonfree\": false") && manifest.contains("\"ffmpegMediaCodec\": true")) {
            "Release blocked: native build metadata does not prove the LGPL-only MediaCodec profile."
        }
    }
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach {
    dependsOn(verifyMpvReleaseLicense)
}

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
