package com.jiegex.vela.tv

import android.content.Context
import android.os.Build
import okhttp3.ConnectionSpec
import okhttp3.Dns
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.TlsVersion
import java.security.KeyStore
import java.net.InetAddress
import java.net.UnknownHostException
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

    fun isWebDavSource(sourceId: String?): Boolean {
        if (sourceId.isNullOrBlank()) return false
        val context = applicationContext ?: return false
        return SourceManager(context).all(includeDeleted = true)
            .firstOrNull { it.id == sourceId && !it.isDeleted }?.kind == "WEBDAV"
    }

    private fun isLanAddress(address: InetAddress): Boolean {
        if (address.isLoopbackAddress || address.isLinkLocalAddress) return true
        val bytes = address.address
        if (bytes.size == 4) {
            val a = bytes[0].toInt() and 0xff
            val b = bytes[1].toInt() and 0xff
            return a == 10 || (a == 172 && b in 16..31) ||
                (a == 192 && b == 168) || (a == 169 && b == 254) || a == 127
        }
        if (bytes.size == 16) {
            // IPv6 unique-local (fc00::/7) and link-local (fe80::/10).
            if ((bytes[0].toInt() and 0xfe) == 0xfc ||
                ((bytes[0].toInt() and 0xff) == 0xfe && (bytes[1].toInt() and 0xc0) == 0x80) ||
                address.isLoopbackAddress) return true
            // IPv4-mapped IPv6 addresses are checked using the embedded IPv4 octets.
            val mapped = (0 until 10).all { bytes[it].toInt() == 0 } &&
                (bytes[10].toInt() and 0xff) == 0xff && (bytes[11].toInt() and 0xff) == 0xff
            if (mapped) {
                val a = bytes[12].toInt() and 0xff
                val b = bytes[13].toInt() and 0xff
                return a == 10 || (a == 172 && b in 16..31) ||
                    (a == 192 && b == 168) || (a == 169 && b == 254) || a == 127
            }
        }
        return false
    }

    private fun isLanHost(hostValue: String): Boolean {
        val host = hostValue.trim().trimEnd('.').lowercase(java.util.Locale.ROOT)
        if (host == "localhost" || host.endsWith(".local")) return true
        return runCatching { isLanAddress(InetAddress.getByName(host)) }.getOrDefault(false)
    }

    private fun webDavRoot(sourceId: String?): HttpUrl? {
        if (sourceId.isNullOrBlank()) return null
        val context = applicationContext ?: return null
        val source = SourceManager(context).all(includeDeleted = true)
            .firstOrNull { it.id == sourceId && !it.isDeleted && it.kind == "WEBDAV" } ?: return null
        return source.config.optString("url").toHttpUrlOrNull()
    }

    private fun isWithinWebDavScope(url: HttpUrl, sourceId: String?): Boolean {
        val root = webDavRoot(sourceId) ?: return false
        if (url.scheme != root.scheme || url.host != root.host || url.port != root.port) return false
        val rootPath = root.encodedPath.trimEnd('/')
        return url.encodedPath == rootPath || url.encodedPath.startsWith("$rootPath/")
    }

    private fun allowsLanHttp(sourceId: String?): Boolean {
        val context = applicationContext ?: return false
        return SourceManager(context).allowsLanHttp(sourceId)
    }

    private fun enforceHttpPolicy(url: HttpUrl, sourceId: String?) {
        val webDav = isWebDavSource(sourceId)
        if (webDav && (!isLanHost(url.host) || !isWithinWebDavScope(url, sourceId))) {
            throw IOException("WebDAV 请求或重定向已被阻止：目标必须留在客户 NAS 的原始主机、端口和挂载目录内")
        }
        if (url.scheme == "http" && (!isLanHost(url.host) || !allowsLanHttp(sourceId))) {
            throw IOException("已阻止明文 HTTP：仅允许明确授权的客户局域网 WebDAV 地址")
        }
    }

    fun isUrlAllowed(url: String, sourceId: String? = null): Boolean = runCatching {
        val parsed = url.toHttpUrlOrNull() ?: return false
        if (parsed.scheme !in setOf("http", "https")) return false
        if (isWebDavSource(sourceId)) {
            isLanHost(parsed.host) && isWithinWebDavScope(parsed, sourceId) &&
                (parsed.scheme == "https" || allowsLanHttp(sourceId))
        } else {
            parsed.scheme == "https" || (isLanHost(parsed.host) && allowsLanHttp(sourceId))
        }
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

    fun httpClient(sourceId: String? = null): OkHttpClient {
        val webDav = isWebDavSource(sourceId)
        val lanDns: Dns = if (webDav) object : Dns {
            override fun lookup(hostname: String): List<InetAddress> {
                val resolved = Dns.SYSTEM.lookup(hostname)
                if (resolved.isEmpty() || resolved.any { !isLanAddress(it) }) {
                    throw UnknownHostException("WebDAV DNS 解析结果不全属于客户局域网：$hostname")
                }
                return resolved
            }
        } else Dns.SYSTEM
        return checkNotNull(client) { "NetworkCompat.install() 尚未初始化" }
            .newBuilder()
            .dns(lanDns)
            // WebDAV redirects are followed only through the LAN-checking interceptor and LAN-only DNS.
            .followRedirects(webDav)
            .followSslRedirects(webDav)
            .addNetworkInterceptor { chain ->
                enforceHttpPolicy(chain.request().url, sourceId)
                chain.proceed(chain.request())
            }
            .build()
    }
}
