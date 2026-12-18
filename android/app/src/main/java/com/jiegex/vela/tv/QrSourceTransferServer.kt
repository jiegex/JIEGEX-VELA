package com.jiegex.vela.tv

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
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
import java.net.URL
import java.security.SecureRandom
import android.util.Base64
import java.util.Collections
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

sealed class TransferPayload {
    data class Subscription(val name: String, val kind: String, val url: String) : TransferPayload()
    data class QuickPlay(val name: String, val url: String, val userAgent: String, val referer: String) : TransferPayload()
    data class Danmaku(val text: String) : TransferPayload()
}

/**
 * Short-lived, LAN-only pairing receiver. It is started only after an explicit TV action.
 * The token is memory-only, 192-bit, expires after five minutes and is invalidated on stop.
 */
class QrSourceTransferServer(
    private val context: Context,
    private val onPayload: (TransferPayload) -> Unit
) {
    companion object {
        private const val SESSION_MS = 5 * 60 * 1000L
        private const val MAX_BODY = 16 * 1024
        private const val MAX_REQUESTS = 240
    }

    private fun newExecutor() = ThreadPoolExecutor(4, 4, 0L, TimeUnit.MILLISECONDS,
        ArrayBlockingQueue<Runnable>(16), ThreadPoolExecutor.AbortPolicy())
    private var executor = newExecutor()
    private val activeSockets = Collections.synchronizedSet(mutableSetOf<Socket>())
    @Volatile private var acceptThread: Thread? = null
    @Volatile private var running = false
    @Volatile private var submitted = false
    private var server: ServerSocket? = null
    private var token: String = ""
    private var startedAt = 0L
    private var requestCount = 0
    var pairingUrl: String = ""
        private set

    @Synchronized fun start(): String {
        stop()
        executor = newExecutor()
        val ip = localIpv4() ?: error("未找到局域网 IPv4 地址，请确认电视已连接 Wi-Fi 或网线")
        val secret = ByteArray(24).also { SecureRandom().nextBytes(it) }
        token = Base64.encodeToString(secret, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        val socket = ServerSocket(0, 8, java.net.InetAddress.getByName("0.0.0.0"))
        socket.soTimeout = 1000
        server = socket
        startedAt = System.currentTimeMillis()
        requestCount = 0
        submitted = false
        running = true
        pairingUrl = "http://$ip:${socket.localPort}/$token/"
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
        runCatching { server?.close() }
        server = null
        acceptThread?.interrupt()
        acceptThread = null
        synchronized(activeSockets) {
            activeSockets.toList().forEach { runCatching { it.close() } }
            activeSockets.clear()
        }
        executor.shutdownNow()
        submitted = false
    }

    fun qrBitmap(size: Int = 640): Bitmap {
        check(pairingUrl.isNotBlank()) { "请先开启扫码配对" }
        val matrix = QRCodeWriter().encode(pairingUrl, BarcodeFormat.QR_CODE, size, size,
            mapOf(EncodeHintType.MARGIN to 1))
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
                // Periodically check expiry.
            } catch (_: Exception) {
                if (running) stop()
            }
        }
    }

    private fun handle(socket: Socket) {
        socket.use { client ->
            client.soTimeout = 5000
            val remote = client.inetAddress
            if (!remote.isSiteLocalAddress && !remote.isLoopbackAddress) {
                respond(client, 403, "Forbidden", "仅允许局域网设备访问", "text/plain; charset=utf-8")
                return
            }
            if (!running || System.currentTimeMillis() - startedAt > SESSION_MS) {
                respond(client, 410, "Gone", "配对已过期，请在电视上重新生成二维码", "text/plain; charset=utf-8")
                return
            }
            val input = BufferedInputStream(client.getInputStream())
            val requestLine = readLine(input, 2048) ?: return
            val parts = requestLine.split(" ")
            if (parts.size != 3) {
                respond(client, 400, "Bad Request", "请求格式错误", "text/plain; charset=utf-8")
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
                if (split > 0) headers[line.substring(0, split).trim().lowercase()] = line.substring(split + 1).trim()
            }
            val expectedPrefix = "/$token"
            if (token.isBlank() || !(target == expectedPrefix || target.startsWith("$expectedPrefix/"))) {
                respond(client, 403, "Forbidden", "二维码无效或已过期", "text/plain; charset=utf-8")
                return
            }
            synchronized(this) {
                requestCount++
                if (requestCount > MAX_REQUESTS) {
                    respond(client, 429, "Too Many Requests", "请求过于频繁，请重新扫码", "text/plain; charset=utf-8")
                    return
                }
            }
            if (method == "GET" && (target == expectedPrefix || target == "$expectedPrefix/")) {
                respond(client, 200, "OK", htmlPage(), "text/html; charset=utf-8")
                return
            }
            if (method != "POST" || target !in setOf("$expectedPrefix/api/source", "$expectedPrefix/api/quick-play", "$expectedPrefix/api/danmaku")) {
                respond(client, 404, "Not Found", "页面不存在", "text/plain; charset=utf-8")
                return
            }
            if (!headers["content-type"].orEmpty().lowercase().startsWith("application/json")) {
                respond(client, 415, "Unsupported Media Type", "仅接受 JSON 请求", "text/plain; charset=utf-8")
                return
            }
            val length = headers["content-length"]?.toIntOrNull()
            if (length == null || length !in 1..MAX_BODY) {
                respond(client, 413, "Payload Too Large", "提交内容为空或超过 16 KB", "text/plain; charset=utf-8")
                return
            }
            val body = ByteArray(length)
            var offset = 0
            while (offset < length) {
                val count = input.read(body, offset, length - offset)
                if (count <= 0) {
                    respond(client, 400, "Bad Request", "请求内容不完整", "text/plain; charset=utf-8")
                    return
                }
                offset += count
            }
            val payload = runCatching {
                val json = JSONObject(String(body, Charsets.UTF_8))
                when {
                    target.endsWith("/source") -> {
                        val name = json.optString("name").trim().take(80)
                        val kind = json.optString("kind")
                        val url = validateUrl(json.optString("url"))
                        require(kind == "M3U" || kind == "CMS_JSON") { "订阅类型仅支持 M3U 或 CMS JSON" }
                        TransferPayload.Subscription(name, kind, url)
                    }
                    target.endsWith("/danmaku") -> {
                        val text = json.optString("text").trim()
                        require(text.isNotBlank() && text.length <= 140) { "弹幕内容须为 1–140 个字符" }
                        require(text.none { it.isISOControl() }) { "弹幕包含不支持的控制字符" }
                        TransferPayload.Danmaku(text)
                    }
                    else -> {
                        val name = json.optString("name").trim().take(80).ifBlank { "手机推送直链" }
                        val url = validateUrl(json.optString("url"))
                        val ua = json.optString("userAgent").trim().take(512)
                        val referer = json.optString("referer").trim().take(2048)
                        require(ua.none { it == '\r' || it == '\n' } && referer.none { it == '\r' || it == '\n' }) {
                            "User-Agent / Referer 格式不正确"
                        }
                        TransferPayload.QuickPlay(name, url, ua, referer)
                    }
                }
            }
            payload.onSuccess { value ->
                if (value !is TransferPayload.Danmaku) {
                    synchronized(this) {
                        if (submitted) {
                            respond(client, 409, "Conflict", "电视已有一条待确认请求，请先处理", "text/plain; charset=utf-8")
                            return
                        }
                        submitted = true
                    }
                }
                respond(client, 202, "Accepted", "{\"ok\":true,\"message\":\"已发送到电视。\"}", "application/json; charset=utf-8")
                onPayload(value)
            }.onFailure {
                respond(client, 400, "Bad Request", it.message ?: "提交内容无效", "text/plain; charset=utf-8")
            }
        }
    }

    private fun validateUrl(value: String): String {
        val raw = value.trim()
        require(raw.length in 8..4096) { "播放地址长度不正确" }
        val parsed = URL(raw)
        require(parsed.protocol == "http" || parsed.protocol == "https") { "只支持 HTTP(S) 地址" }
        require(parsed.host.isNotBlank() && parsed.userInfo == null) { "地址格式不正确，不接受内嵌账号密码" }
        return raw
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

    private fun respond(socket: Socket, status: Int, reason: String, body: String, type: String) {
        val bytes = body.toByteArray(Charsets.UTF_8)
        val output = BufferedOutputStream(socket.getOutputStream())
        val header = "HTTP/1.1 $status $reason\r\nContent-Type: $type\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'\r\n\r\n"
        output.write(header.toByteArray(Charsets.US_ASCII))
        output.write(bytes)
        output.flush()
    }

    private fun localIpv4(): String? = runCatching {
        Collections.list(NetworkInterface.getNetworkInterfaces()).asSequence()
            .filter { it.isUp && !it.isLoopback }
            .flatMap { Collections.list(it.inetAddresses).asSequence() }
            .filterIsInstance<Inet4Address>()
            .firstOrNull { it.isSiteLocalAddress && !it.isLoopbackAddress }
            ?.hostAddress
    }.getOrNull()

    private fun htmlPage() = """
<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>VELA 手机传源</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#10151d;color:#eef3fa;font:16px system-ui,-apple-system,"Segoe UI",sans-serif;padding:24px 16px 40px}.wrap{max-width:560px;margin:auto}.brand{color:#65d5c7;font-size:13px;letter-spacing:3px;font-weight:700}.card{background:#1a2230;border:1px solid #2a3748;border-radius:18px;padding:20px;margin-top:18px}h1{font-size:25px;margin:8px 0}p{color:#aeb9c8;line-height:1.6}.tabs{display:flex;gap:8px;margin:18px 0}.tabs button,button{border:0;border-radius:10px;padding:12px 15px;background:#2b394c;color:#eaf1f8;font-weight:650}.tabs button.active{background:#1E88E5;color:#fff;outline:2px solid #ffd54f}.primary{background:#65d5c7;color:#102029}.tabs button{flex:1}label{display:block;font-size:13px;color:#b8c4d3;margin:14px 0 6px}input,select{width:100%;border:1px solid #35465c;background:#111a26;color:white;border-radius:10px;padding:13px;font-size:16px}button.primary{width:100%;margin-top:18px;font-size:16px}.hint{font-size:12px;color:#8291a4}.status{padding:12px;border-radius:10px;background:#142c30;color:#83e5d8;margin-top:14px;display:none}.form{display:none}.form.active{display:block}
</style></head><body><main class="wrap"><div class="brand">JIEGEX · VELA</div><h1>手机传送到电视</h1><p>请确认手机与电视连接同一 Wi-Fi。提交后请在电视上确认操作。</p>
<div class="tabs"><button class="active" data-tab="source">添加订阅源</button><button data-tab="play">单条直链试播</button><button data-tab="danmaku">发送弹幕</button></div>
<section class="card"><form id="source" class="form active"><h2>添加订阅源</h2><label>订阅类型</label><select name="kind"><option value="M3U">M3U / TXT 直播源</option><option value="CMS_JSON">CMS JSON 点播接口</option></select><label>源名称（可选）</label><input name="name" maxlength="80" placeholder="例如：我的直播源"><label>订阅地址</label><input name="url" type="url" required maxlength="4096" placeholder="https://example.com/live.m3u"><button class="primary">发送到电视</button></form>
<form id="play" class="form"><h2>单条直链快速试播</h2><label>显示名称（可选）</label><input name="name" maxlength="80" placeholder="例如：足球赛事直播"><label>播放地址</label><input name="url" type="url" required maxlength="4096" placeholder="https://example.com/live.m3u8"><label>User-Agent（可选）</label><input name="userAgent" maxlength="512" placeholder="留空使用播放器默认值"><label>Referer（可选）</label><input name="referer" maxlength="2048" placeholder="https://example.com/"><button class="primary">推送到电视试播</button></form><form id="danmaku" class="form"><h2>发送实时弹幕</h2><label>弹幕内容（最多 140 字）</label><input name="text" required maxlength="140" placeholder="文明发言，电视端实时显示"><button class="primary">发送弹幕</button></form><div class="status" id="status" role="status"></div></section><p class="hint">安全提示：本次二维码为临时配对凭证，5 分钟后自动失效。请勿向他人转发二维码。</p></main>
<script>
const tabs=[...document.querySelectorAll('[data-tab]')];tabs.forEach(b=>b.onclick=()=>{tabs.forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.form').forEach(f=>f.classList.toggle('active',f.id===b.dataset.tab));document.getElementById('status').style.display='none'});
for(const form of document.querySelectorAll('form'))form.addEventListener('submit',async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(form));const status=document.getElementById('status');status.style.display='block';status.textContent='正在发送…';try{const r=await fetch(location.pathname+'api/'+(form.id==='source'?'source':(form.id==='danmaku'?'danmaku':'quick-play')),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.message||'发送失败（HTTP '+r.status+'）');status.textContent=j.message||'已发送。';if(form.id==='danmaku'){form.elements.text.value=''}else{form.querySelector('button').disabled=true}}catch(err){status.textContent=err.message}});
</script></body></html>
    """.trimIndent()
}
