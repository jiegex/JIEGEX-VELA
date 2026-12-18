package com.jiegex.vela.tv

import android.content.Context
import android.os.Build
import android.net.Uri
import okhttp3.ConnectionSpec
import okhttp3.OkHttpClient
import okhttp3.TlsVersion
import okhttp3.HttpUrl
import java.security.KeyStore
import java.io.IOException
import java.security.SecureRandom
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/**
 * Enables TLS 1.2 on legacy Android providers while retaining the platform's
 * default certificate-chain and hostname verification.
 */
object NetworkCompat {
    @Volatile private var client: OkHttpClient? = null
    @Volatile private var applicationContext: Context? = null
    private var platformSocketFactory: SSLSocketFactory? = null
    @Volatile var legacyTlsEnabled: Boolean = true
        private set

    @Synchronized fun install(context: Context, enabled: Boolean = true) {
        applicationContext = context.applicationContext
        if (platformSocketFactory == null) platformSocketFactory = HttpsURLConnection.getDefaultSSLSocketFactory()
        configure(context, enabled)
    }

    @Synchronized fun configure(context: Context, enabled: Boolean) {
        legacyTlsEnabled = enabled
        if (!enabled) {
            if (Build.VERSION.SDK_INT < 26) platformSocketFactory?.let(HttpsURLConnection::setDefaultSSLSocketFactory)
            client = OkHttpClient.Builder()
                .addNetworkInterceptor { chain -> enforceHttpPolicy(chain.request().url); chain.proceed(chain.request()) }
                .build()
            return
        }

        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(null as KeyStore?)
        val trustManager = factory.trustManagers.filterIsInstance<X509TrustManager>().first()
        val tls12 = SSLContext.getInstance("TLSv1.2").apply {
            init(null, arrayOf(trustManager), SecureRandom())
        }
        if (Build.VERSION.SDK_INT < 26) HttpsURLConnection.setDefaultSSLSocketFactory(tls12.socketFactory)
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
            .addNetworkInterceptor { chain -> enforceHttpPolicy(chain.request().url); chain.proceed(chain.request()) }
            .build()
    }

    private fun isAllowedCleartextHost(host: String, port: Int): Boolean =
        (host.equals("192.168.50.220", ignoreCase = true) && port == 5244) ||
            host.equals("127.0.0.1", ignoreCase = true) ||
            host.equals("localhost", ignoreCase = true)

    private fun enforceHttpPolicy(url: HttpUrl) {
        if (!url.isHttps && !isAllowedCleartextHost(url.host, url.port)) {
            throw IOException("已阻止非 X220 NAS:5244/loopback 的明文 HTTP 地址")
        }
    }

    fun isUrlAllowed(url: String): Boolean = runCatching {
        val uri = Uri.parse(url)
        val port = if (uri.port >= 0) uri.port else 80
        uri.scheme.equals("https", ignoreCase = true) ||
            (uri.scheme.equals("http", ignoreCase = true) && uri.host?.let { isAllowedCleartextHost(it, port) } == true)
    }.getOrDefault(false)

    fun sourceCacheFile(key: String): java.io.File? {
        val context = applicationContext ?: return null
        val digest = java.security.MessageDigest.getInstance("SHA-256")
            .digest(key.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        val directory = java.io.File(context.filesDir, "vela-source-cache")
        if (!directory.exists() && !directory.mkdirs()) return null
        return java.io.File(directory, digest + ".txt")
    }

    fun httpClient(): OkHttpClient =
        checkNotNull(client) { "NetworkCompat.install() 尚未初始化" }
}
