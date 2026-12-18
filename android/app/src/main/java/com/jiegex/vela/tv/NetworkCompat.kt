package com.jiegex.vela.tv

import android.content.Context
import android.os.Build
import okhttp3.ConnectionSpec
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.TlsVersion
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
                .followRedirects(false)
                .followSslRedirects(false)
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
            .followRedirects(false)
            .followSslRedirects(false)
            .build()
    }

    private fun isRfc1918OrLocalHost(hostValue: String): Boolean {
        val host = hostValue.trim().trimEnd('.').lowercase(java.util.Locale.ROOT)
        if (host == "localhost" || host.endsWith(".local")) return true
        val octets = host.split(".")
        if (octets.size != 4) return false
        val ip = octets.map { part ->
            if (part.isEmpty() || part.length > 3 || (part.length > 1 && part.startsWith("0"))) return false
            part.toIntOrNull()?.takeIf { it in 0..255 } ?: return false
        }
        return ip[0] == 10 || (ip[0] == 172 && ip[1] in 16..31) || (ip[0] == 192 && ip[1] == 168)
    }

    private fun enforceHttpPolicy(url: HttpUrl, sourceId: String?) {
        // HTTPS is always allowed; cleartext HTTP remains restricted to explicitly authorized LAN sources.
        if (url.scheme != "http") return
        if (!isRfc1918OrLocalHost(url.host) ||
            !SourceManager(checkNotNull(applicationContext) { "NetworkCompat 尚未初始化" }).allowsLanHttp(sourceId)) {
            throw IOException("已阻止明文 HTTP：仅允许已明确授权源访问 RFC1918 私网或 .local 主机")
        }
    }

    fun isUrlAllowed(url: String, sourceId: String? = null): Boolean = runCatching {
        val parsed = url.toHttpUrlOrNull() ?: return false
        parsed.scheme == "https" || (parsed.scheme == "http" && isRfc1918OrLocalHost(parsed.host) &&
            SourceManager(checkNotNull(applicationContext) { "NetworkCompat 尚未初始化" }).allowsLanHttp(sourceId))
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

    fun httpClient(sourceId: String? = null): OkHttpClient =
        checkNotNull(client) { "NetworkCompat.install() 尚未初始化" }
            .newBuilder()
            .followRedirects(false)
            .followSslRedirects(false)
            .addNetworkInterceptor { chain ->
                enforceHttpPolicy(chain.request().url, sourceId)
                chain.proceed(chain.request())
            }
            .build()
}
