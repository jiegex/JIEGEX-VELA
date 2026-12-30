package com.jiegex.vela.tv

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.util.Base64
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.KeyPair
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Collections
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

sealed class TransferPayload {
    data class Subscription(
        val destination: String,
        val name: String,
        val kind: String,
        val url: String,
        val allowLanHttp: Boolean
    ) : TransferPayload()

    data class Cloud(
        val name: String,
        val url: String,
        val username: String,
        val password: String,
        val allowLanHttp: Boolean,
        val rememberCredentials: Boolean
    ) : TransferPayload()
}

/**
 * Five-minute LAN pairing receiver. The QR pins an ephemeral P-256 public key in its URL
 * fragment; the private key never leaves this process. The browser bundle is served locally.
 */
class QrSourceTransferServer(
    private val context: Context,
    private val onPayload: (TransferPayload) -> Boolean
) {
    companion object {
        private const val SESSION_MS = 5 * 60 * 1000L
        private const val MAX_BODY = 24 * 1024
        private const val MAX_REQUESTS = 240
        private const val MAX_ACCEPTED_IDS = MAX_REQUESTS
    }

    private fun newExecutor() = ThreadPoolExecutor(
        4, 4, 0L, TimeUnit.MILLISECONDS, ArrayBlockingQueue<Runnable>(16),
        ThreadPoolExecutor.AbortPolicy()
    )

    private var executor = newExecutor()
    private val activeSockets = Collections.synchronizedSet(mutableSetOf<Socket>())
    private val acceptedRequestIds = LinkedHashMap<String, Pair<String, String>>()
    @Volatile private var acceptThread: Thread? = null
    @Volatile private var running = false
    private var server: ServerSocket? = null
    private var token: String = ""
    private var sessionKeyPair: KeyPair? = null
    private var startedAt = 0L
    private var requestCount = 0

    var pairingUrl: String = ""
        private set

    @Synchronized fun start(): String {
        stop()
        executor = newExecutor()
        val ip = localIpv4() ?: error("未找到局域网 IPv4 地址，请确认电视已连接 Wi-Fi 或网线")
        val secret = ByteArray(24).also { SecureRandom().nextBytes(it) }
        token = Base64.encodeToString(
            secret, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
        secret.fill(0)
        val keyPair = QrTransferCrypto.createSessionKeyPair()
        sessionKeyPair = keyPair
        val publicKey = Base64.encodeToString(
            QrTransferCrypto.encodePublicKey(keyPair.public),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING
        )
        val socket = ServerSocket(0, 8, java.net.InetAddress.getByName("0.0.0.0"))
        socket.soTimeout = 1000
        server = socket
        startedAt = System.currentTimeMillis()
        requestCount = 0
        acceptedRequestIds.clear()
        running = true
        // The public key is pinned in the scanned QR URL fragment and is never sent to the HTTP server.
        pairingUrl = "http://$ip:${socket.localPort}/$token/#k=$publicKey&e=${startedAt + SESSION_MS}"
        acceptThread = Thread({ acceptLoop(socket) }, "VELA-QR-Acceptor").apply {
            isDaemon = true
            start()
        }
        return pairingUrl
    }

    @Synchronized fun stop() {
        running = false
        token = ""
        pairingUrl = ""
        sessionKeyPair = null
        acceptedRequestIds.clear()
        runCatching { server?.close() }
        server = null
        acceptThread?.interrupt()
        acceptThread = null
        synchronized(activeSockets) {
            activeSockets.toList().forEach { runCatching { it.close() } }
            activeSockets.clear()
        }
        executor.shutdownNow()
    }

    fun qrBitmap(size: Int = 640): Bitmap {
        check(pairingUrl.isNotBlank()) { "请先开启扫码配对" }
        val matrix = QRCodeWriter().encode(
            pairingUrl, BarcodeFormat.QR_CODE, size, size,
            mapOf(EncodeHintType.MARGIN to 4)
        )
        return Bitmap.createBitmap(size, size, Bitmap.Config.RGB_565).also { bitmap ->
            for (y in 0 until size) for (x in 0 until size) {
                bitmap.setPixel(x, y, if (matrix[x, y]) Color.BLACK else Color.WHITE)
            }
        }
    }

    private fun acceptLoop(listener: ServerSocket) {
        while (running && !listener.isClosed) {
            if (System.currentTimeMillis() - startedAt > SESSION_MS) {
                stop()
                break
            }
            try {
                val client = listener.accept()
                activeSockets.add(client)
                runCatching {
                    executor.execute {
                        try {
                            handle(client)
                        } finally {
                            activeSockets.remove(client)
                        }
                    }
                }.onFailure {
                    activeSockets.remove(client)
                    runCatching { client.close() }
                }
            } catch (_: java.net.SocketTimeoutException) {
                // Recheck the short pairing expiry.
            } catch (_: Exception) {
                if (running) stop()
            }
        }
    }

    private fun handle(socket: Socket) {
        socket.use { client ->
            client.soTimeout = 5000
            val remote = client.inetAddress
            if ((!remote.isSiteLocalAddress && !remote.isLoopbackAddress) || remote.isLinkLocalAddress) {
                respond(client, 403, "Forbidden", "{\"ok\":false,\"message\":\"配对设备不在允许的局域网范围内\"}", "application/json; charset=utf-8")
                return
            }
            if (!running || System.currentTimeMillis() - startedAt > SESSION_MS) {
                respond(client, 410, "Gone", "{\"ok\":false,\"message\":\"配对已过期，请重新扫码\"}", "application/json; charset=utf-8")
                return
            }

            val input = BufferedInputStream(client.getInputStream())
            val requestLine = readLine(input, 2048) ?: return
            val parts = requestLine.split(" ")
            if (parts.size != 3) {
                respond(client, 400, "Bad Request", "{\"ok\":false,\"message\":\"请求无效\"}", "application/json; charset=utf-8")
                return
            }
            val method = parts[0]
            val target = parts[1].substringBefore("?")
            val headers = linkedMapOf<String, String>()
            var totalHeaderBytes = 0
            while (true) {
                val line = readLine(input, 4096) ?: return
                totalHeaderBytes += line.length
                if (totalHeaderBytes > 12 * 1024) {
                    respond(client, 431, "Request Header Fields Too Large", "请求头过大", "text/plain; charset=utf-8")
                    return
                }
                if (line.isEmpty()) break
                val split = line.indexOf(':')
                if (split > 0) headers[line.substring(0, split).trim().lowercase()] =
                    line.substring(split + 1).trim()
            }

            val expectedPrefix = "/$token"
            if (token.isBlank() || !(target == expectedPrefix || target.startsWith("$expectedPrefix/"))) {
                respond(client, 403, "Forbidden", "{\"ok\":false,\"message\":\"配对二维码无效或已过期\"}", "application/json; charset=utf-8")
                return
            }
            synchronized(this) {
                requestCount++
                if (requestCount > MAX_REQUESTS) {
                    respond(client, 429, "Too Many Requests", "{\"ok\":false,\"message\":\"请求过于频繁，请重新扫码\"}", "application/json; charset=utf-8")
                    return
                }
            }

            if (method == "GET" && (target == expectedPrefix || target == "$expectedPrefix/")) {
                respond(client, 200, "OK", htmlPage(), "text/html; charset=utf-8")
                return
            }
            if (method == "GET" && target == "$expectedPrefix/qr-transfer-page.js") {
                val script = runCatching {
                    context.assets.open("qr-transfer-page.js").use { it.readBytes() }
                }.getOrNull()
                if (script == null) {
                    respond(client, 503, "Service Unavailable", "安全加密模块暂不可用", "text/plain; charset=utf-8")
                } else {
                    respondBytes(client, 200, "OK", script, "application/javascript; charset=utf-8")
                }
                return
            }
            if (method != "POST" || target != "$expectedPrefix/api/transfer") {
                respond(client, 404, "Not Found", "{\"ok\":false,\"message\":\"页面不存在\"}", "application/json; charset=utf-8")
                return
            }
            if (!headers["content-type"].orEmpty().lowercase().startsWith("application/json")) {
                respond(client, 415, "Unsupported Media Type", "{\"ok\":false,\"message\":\"请求格式无效\"}", "application/json; charset=utf-8")
                return
            }
            val length = headers["content-length"]?.toIntOrNull()
            if (length == null || length !in 1..MAX_BODY) {
                respond(client, 413, "Payload Too Large", "{\"ok\":false,\"message\":\"请求大小无效\"}", "application/json; charset=utf-8")
                return
            }
            val body = ByteArray(length)
            var offset = 0
            while (offset < length) {
                val count = input.read(body, offset, length - offset)
                if (count <= 0) {
                    respond(client, 400, "Bad Request", "{\"ok\":false,\"message\":\"请求内容不完整\"}", "application/json; charset=utf-8")
                    return
                }
                offset += count
            }

            val requestDigest = MessageDigest.getInstance("SHA-256").digest(body)
                .joinToString("") { "%02x".format(it) }
            val decoded = runCatching { decryptAndValidate(String(body, Charsets.UTF_8)) }.getOrNull()
            body.fill(0)
            if (decoded == null) {
                respond(client, 400, "Bad Request", "{\"ok\":false,\"message\":\"请求未通过安全校验，未保存\"}", "application/json; charset=utf-8")
                return
            }

            if (!running || System.currentTimeMillis() - startedAt > SESSION_MS) {
                respond(client, 410, "Gone", "{\"ok\":false,\"message\":\"配对已过期，请重新扫码\"}", "application/json; charset=utf-8")
                return
            }

            // Same request ID + same ciphertext is an idempotent retry; a changed envelope is rejected.
            val acceptedDestination = synchronized(this) {
                val previous = acceptedRequestIds[decoded.first]
                if (previous != null) {
                    if (previous.second == requestDigest) previous.first else null
                } else {
                    val saved = runCatching { onPayload(decoded.second) }.getOrDefault(false)
                    if (saved) {
                        val destination = when (val payload = decoded.second) {
                            is TransferPayload.Subscription -> payload.destination
                            is TransferPayload.Cloud -> "cloud"
                        }
                        acceptedRequestIds[decoded.first] = destination to requestDigest
                        while (acceptedRequestIds.size > MAX_ACCEPTED_IDS) {
                            acceptedRequestIds.remove(acceptedRequestIds.keys.first())
                        }
                        destination
                    } else null
                }
            }
            if (acceptedDestination == null) {
                respond(client, 422, "Unprocessable Entity", "{\"ok\":false,\"message\":\"未完成安全归位，内容未保存；请检查地址与授权\"}", "application/json; charset=utf-8")
                return
            }
            val message = when (acceptedDestination) {
                "live" -> "已安全归位到电视直播资源"
                "vod" -> "已安全归位到影视点播资源"
                else -> "已安全归位到 设置 → 我的资源 → 云盘"
            }
            respond(client, 200, "OK", JSONObject().put("ok", true).put("message", message).toString(), "application/json; charset=utf-8")
        }
    }

    private fun decryptAndValidate(rawEnvelope: String): Pair<String, TransferPayload> {
        val envelope = JSONObject(rawEnvelope)
        val envelopeKeys = setOf(
            "schemaVersion", "requestId", "expiresAt", "ephemeralPublicKey", "salt", "nonce", "ciphertext"
        )
        require(envelope.keys().asSequence().all { it in envelopeKeys } &&
            envelope.keys().asSequence().toSet() == envelopeKeys)
        require(envelope.getInt("schemaVersion") == 1)
        val requestId = envelope.getString("requestId")
        require(requestId.matches(Regex("^[a-f0-9]{32}$")))
        val expiresAt = envelope.getLong("expiresAt")
        val now = System.currentTimeMillis()
        require(expiresAt > now && expiresAt <= startedAt + SESSION_MS)

        fun decode(name: String): ByteArray {
            val value = envelope.getString(name)
            require(value.length <= 32768 && value.matches(Regex("^[A-Za-z0-9_-]+$")))
            return Base64.decode(value, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        }

        val privateKey = checkNotNull(sessionKeyPair?.private)
        val aad = "VELA-QR-TRANSFER|1|$token|$requestId|$expiresAt".toByteArray(Charsets.UTF_8)
        val plaintext = QrTransferCrypto.decrypt(
            privateKey, decode("ephemeralPublicKey"), decode("salt"),
            decode("nonce"), decode("ciphertext"), aad
        )
        return try {
            val payload = JSONObject(String(plaintext, Charsets.UTF_8))
            val keys = payload.keys().asSequence().toSet()
            val required = setOf(
                "schemaVersion", "requestId", "createdAt", "expiresAt", "destination",
                "name", "kind", "url", "allowLanHttp"
            )
            val optional = setOf("username", "password", "rememberCredentials")
            require(keys.containsAll(required) && keys.all { it in required || it in optional })
            require(payload.getInt("schemaVersion") == 1)
            require(payload.getString("requestId") == requestId)
            require(payload.getLong("expiresAt") == expiresAt)
            val createdAt = payload.getLong("createdAt")
            require(createdAt >= startedAt - 30_000L && createdAt <= now + 30_000L)
            require(expiresAt > now && expiresAt - createdAt in 1..SESSION_MS)

            val destination = payload.getString("destination")
            val name = payload.getString("name").trim().take(80)
            val url = QrTransferPolicy.validateUrl(payload.getString("url"))
            val allowLanHttp = payload.getBoolean("allowLanHttp")
            val kind = payload.getString("kind")

            val transfer = when (destination) {
                "live", "vod" -> {
                    require(kind == if (destination == "live") "M3U" else "CMS_JSON")
                    require(optional.none { payload.has(it) })
                    TransferPayload.Subscription(
                        destination, name.ifBlank { if (destination == "live") "扫码直播源" else "扫码影视源" },
                        kind, url, allowLanHttp
                    )
                }
                "cloud" -> {
                    require(kind == "WEBDAV")
                    val username = payload.optString("username", "")
                    val password = payload.optString("password", "")
                    require(username.toByteArray(Charsets.UTF_8).size <= 128)
                    require(password.toByteArray(Charsets.UTF_8).size <= 128)
                    val remember = payload.getBoolean("rememberCredentials")
                    TransferPayload.Cloud(
                        name.ifBlank { "我的网盘" }, url, username, password, allowLanHttp, remember
                    )
                }
                else -> error("Unsupported destination")
            }
            requestId to transfer
        } finally {
            plaintext.fill(0)
        }
    }

    private fun readLine(input: BufferedInputStream, limit: Int): String? {
        val bytes = java.io.ByteArrayOutputStream()
        while (bytes.size() <= limit) {
            val value = input.read()
            if (value < 0) return if (bytes.size() == 0) null else bytes.toString("UTF-8")
            if (value == 10) break
            if (value != 13) bytes.write(value)
        }
        if (bytes.size() > limit) error("HTTP line too long")
        return bytes.toString("UTF-8")
    }

    private fun respond(
        socket: Socket, status: Int, reason: String, body: String, type: String
    ) = respondBytes(socket, status, reason, body.toByteArray(Charsets.UTF_8), type)

    private fun respondBytes(
        socket: Socket, status: Int, reason: String, bytes: ByteArray, type: String
    ) {
        val output = BufferedOutputStream(socket.getOutputStream())
        val header = "HTTP/1.1 $status $reason\r\n" +
            "Content-Type: $type\r\nContent-Length: ${bytes.size}\r\n" +
            "Connection: close\r\nCache-Control: no-store\r\nPragma: no-cache\r\n" +
            "Referrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\n" +
            "X-Frame-Options: DENY\r\nCross-Origin-Resource-Policy: same-origin\r\n" +
            "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n\r\n"
        output.write(header.toByteArray(Charsets.US_ASCII))
        output.write(bytes)
        output.flush()
    }

    private fun localIpv4(): String? = runCatching {
        Collections.list(NetworkInterface.getNetworkInterfaces()).asSequence()
            .filter { it.isUp && !it.isLoopback }
            .flatMap { Collections.list(it.inetAddresses).asSequence() }
            .filterIsInstance<Inet4Address>()
            .firstOrNull { it.isSiteLocalAddress && !it.isLoopbackAddress && !it.isLinkLocalAddress }
            ?.hostAddress
    }.getOrNull()

    private fun htmlPage() = """
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="dark">
<meta name="referrer" content="no-referrer">
<title>VELA · 安全归位</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;width:100%;overflow-x:hidden}
body{min-height:100svh;padding:clamp(12px,3vw,24px);background:#0b111b;color:#f3f6fb;font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(100%,560px);margin:0 auto}
.brand{font-size:12px;font-weight:800;letter-spacing:.22em;color:#8ee5d8}
h1{font-size:clamp(22px,5vw,29px);line-height:1.15;margin:8px 0}
.intro{margin:0;color:#bdc9d8;font-size:13px}
.card{margin-top:16px;padding:clamp(14px,3vw,20px);border:1px solid #33445a;border-radius:18px;background:#151f2d;box-shadow:0 16px 42px #0005}
.tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 14px}
button{font:inherit;cursor:pointer}
.tab{min-width:0;min-height:44px;padding:9px 5px;border:1px solid #4a5c73;border-radius:11px;background:#202d3e;color:#eaf0f8;font-weight:700}
.tab.active{background:#164c61;border-color:#7de0d1;color:#fff;box-shadow:inset 0 0 0 1px #7de0d1}
label{display:block;margin:11px 0 5px;color:#c5d0de;font-size:12px;font-weight:650}
input,select{display:block;width:100%;max-width:100%;min-width:0;height:44px;padding:10px 12px;border:1px solid #52647a;border-radius:10px;background:#0d1622;color:#fff;font:inherit}
input:focus-visible,select:focus-visible,button:focus-visible{outline:2px solid #ffd36b;outline-offset:2px}
.check{display:flex;align-items:flex-start;gap:9px;margin:12px 0 0;color:#c7d2df;font-size:12px;line-height:1.4}
.check input{width:18px;height:18px;flex:0 0 18px;margin:0;accent-color:#65d5c7}
.primary{width:100%;min-height:48px;margin-top:16px;border:0;border-radius:12px;background:#75e1d2;color:#08212a;font-size:15px;font-weight:800}
.primary:disabled{opacity:.55;cursor:wait}
.status{margin-top:12px;padding:11px 12px;border:1px solid #315e5a;border-radius:10px;background:#102b2a;color:#a8f0e3;font-size:13px;overflow-wrap:anywhere}
.status[data-state=error]{border-color:#79534b;background:#2c1c1c;color:#ffd1c6}
.foot{margin:12px 2px 0;color:#8494a8;font-size:11px}
[hidden]{display:none!important}
@media(max-height:760px){body{padding-top:10px;padding-bottom:10px}.card{margin-top:10px;padding:12px}.tabs{margin-bottom:8px}label{margin-top:8px}.primary{margin-top:10px;min-height:42px}.foot{margin-top:8px}}
</style>
</head>
<body>
<main>
  <div class="brand">VELA · LOCAL TRANSFER</div>
  <h1>安全归位到电视</h1>
  <p class="intro">选择归位位置并提交。内容在本机浏览器内加密，电视验证并保存成功后才会显示完成。</p>
  <section class="card">
    <nav class="tabs" aria-label="归位位置">
      <button class="tab active" type="button" data-destination="live" aria-pressed="true">电视直播</button>
      <button class="tab" type="button" data-destination="vod" aria-pressed="false">影视点播</button>
      <button class="tab" type="button" data-destination="cloud" aria-pressed="false">我的云盘</button>
    </nav>
    <form id="transfer-form" autocomplete="off">
      <label for="source-name">名称（可选）</label>
      <input id="source-name" name="name" maxlength="80" placeholder="例如：家庭直播源">
      <div id="source-fields">
        <label id="source-kind-label" for="source-kind">M3U / TXT 直播订阅</label>
        <select id="source-kind" name="kind" aria-label="订阅格式">
          <option value="M3U">M3U / TXT</option>
          <option value="CMS_JSON">CMS JSON</option>
        </select>
      </div>
      <label for="source-url">地址</label>
      <input id="source-url" name="url" type="url" inputmode="url" required maxlength="4096" placeholder="https://example.com/live.m3u">
      <div id="cloud-fields" hidden>
        <label for="cloud-username">NAS / OpenList 用户名（可留空）</label>
        <input id="cloud-username" name="username" maxlength="128" autocomplete="off">
        <label for="cloud-password">NAS / OpenList 密码（可留空）</label>
        <input id="cloud-password" name="password" type="password" maxlength="128" autocomplete="new-password">
        <label class="check"><input name="rememberCredentials" type="checkbox">记住凭据（电视端 Android Keystore 加密；默认仅当前会话）</label>
      </div>
      <label class="check"><input name="allowLanHttp" type="checkbox">我确认这是自己管理的局域网地址，并允许按此授权访问（本机、链路本地和云 metadata 地址仍会被拒绝）</label>
      <button id="transfer-submit" class="primary" type="submit">本地加密并归位</button>
      <div id="transfer-status" class="status" role="status" aria-live="polite" hidden></div>
    </form>
  </section>
  <p class="foot">二维码仅在本次电视配对期间有效。加密模块由电视本地提供，不连接外部 CDN；加密不可用时会直接拒绝发送，不会降级明文。仅在可信家庭 Wi-Fi 使用，不要在公共或访客 Wi-Fi 上输入凭据。</p>
</main>
<script src="./qr-transfer-page.js" defer></script>
</body>
</html>
    """.trimIndent()
}
