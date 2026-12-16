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
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.media3:media3-exoplayer:1.6.1")
    implementation("androidx.media3:media3-exoplayer-hls:1.6.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")\n    // Pure-Java QR encoder; no Google Play Services dependency (Android 5.0+).\n    implementation("com.google.zxing:core:3.5.3")
}
