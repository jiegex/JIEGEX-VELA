package com.jiegex.vela.tv

import android.content.Context
import android.os.Build
import okhttp3.ConnectionSpec
import okhttp3.OkHttpClient
import okhttp3.TlsVersion
import java.security.KeyStore
import java.security.SecureRandom
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/**
 * Enables TLS 1.2 on legacy Android providers without disabling hostname or
 * certificate-chain validation. Expired/untrusted certificates remain errors.
 */
object NetworkCompat {
    @Volatile private var installed = false
    @Volatile private var client: OkHttpClient? = null

    @Synchronized fun install(context: Context) {
        if (installed) return
        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(null as KeyStore?)
        val trustManager = factory.trustManagers.filterIsInstance<X509TrustManager>().first()
        val tls12 = SSLContext.getInstance("TLSv1.2").apply {
            init(null, arrayOf(trustManager), SecureRandom())
        }
        if (Build.VERSION.SDK_INT < 26) {
            HttpsURLConnection.setDefaultSSLSocketFactory(tls12.socketFactory)
        }
        client = OkHttpClient.Builder()
            .sslSocketFactory(tls12.socketFactory, trustManager)
            .connectionSpecs(listOf(
                ConnectionSpec.Builder(ConnectionSpec.MODERN_TLS)
                    .tlsVersions(TlsVersion.TLS_1_2)
                    .allEnabledCipherSuites()
                    .build(),
                ConnectionSpec.CLEARTEXT
            ))
            .connectTimeout(12, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(18, java.util.concurrent.TimeUnit.SECONDS)
            .build()
        installed = true
    }

    fun httpClient(): OkHttpClient =
        checkNotNull(client) { "NetworkCompat.install() 尚未初始化" }
}
