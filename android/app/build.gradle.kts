plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.jiegex.vela.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.jiegex.vela.tv"
        minSdk = 21
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
        ndk {
            abiFilters += listOf("arm64-v8a", "armeabi-v7a")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.media3:media3-exoplayer:1.6.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.6.1")
    implementation("androidx.media3:media3-ui:1.6.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    // Pure-Java QR encoder; no Google Play Services dependency (Android 5.0+).
    implementation("com.google.zxing:core:3.5.3")
    // NewPipe Extractor v0.27.1 is Java 17 based and does not depend on Google Play Services.
    implementation("com.github.teamnewpipe:NewPipeExtractor:v0.27.1")
    // NewPipe uses java.nio APIs; NIO desugaring keeps API 21 devices supported.
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs_nio:2.1.5")
}
