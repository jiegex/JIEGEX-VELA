# VELA 扫码安全归位（第一阶段）

## 目标与归位位置

手机或电脑浏览器扫描电视临时二维码后，可把资源直接归位到现有 Android TV 资源管理，不弹电视端二次确认，不调用播放器：

- `destination=live`：只接受 M3U / TXT，写入现有 `SourceManager`，归入电视直播源。
- `destination=vod`：只接受 CMS JSON，写入现有 `SourceManager`，归入影视点播源。
- `destination=cloud`：只接受 WebDAV / OpenList 挂载，写入现有 WebDAV 资源模型，归入「设置 → 我的资源 → 云盘」。

导入成功只更新资源管理，不会自动加载、播放、重建播放器或改变当前播放会话。电视只显示约 3 秒的非焦点轻提示，不抢遥控器焦点。

## 配对生命周期

1. 用户在电视端主动开启扫码归位。
2. 接收服务只在本次会话运行；生成 192-bit 随机 token、临时 P-256 ECDH 密钥对和 5 分钟绝对到期时间。
3. 二维码 URL fragment 携带电视临时公钥与会话到期时间。fragment 不会随 HTTP 请求发送给电视服务端。
4. 手机浏览器只访问电视本地页面与电视本地 JS bundle；不请求 CDN、第三方脚本、云端中转或公网 relay。
5. 手机本地 JS 使用临时 P-256 ECDH → HKDF-SHA256 → AES-256-GCM 加密完整 payload。请求 ID、到期时间、配对 token 绑定在 AEAD AAD 中。相同 requestId 与相同密文的网络重试返回原归位结果而不重复写入；同 requestId 携带不同密文则拒绝。
6. 电视验证外层 schema、TTL、请求 ID、密文认证标签和 payload allowlist，解密后执行分轨准入。
7. 只有现有资源管理写入成功，电视才返回 HTTP 200 和归位成功提示。任何失败都不保存、不明文重试。
8. 退出、Activity 销毁或会话到期后，服务停止、token 与临时私钥引用清除；旧二维码不可继续写入。

## 统一协议

外层只允许以下字段：

- `schemaVersion`：固定为 1。
- `requestId`：32 位小写十六进制随机 ID；仅在当前配对会话内做幂等去重；电视只保存 requestId、目标类别和密文摘要，不保存明文 payload 作为幂等记录。
- `expiresAt`：绝对毫秒时间戳，必须等于当前配对会话到期时间。
- `ephemeralPublicKey`：手机临时 P-256 公钥，Base64URL。
- `salt`：16 字节 HKDF salt。
- `nonce`：12 字节 AES-GCM nonce。
- `ciphertext`：AES-GCM 密文与认证标签，Base64URL。

AAD 固定为：

`VELA-QR-TRANSFER|1|{pairingToken}|{requestId}|{expiresAt}`

解密后的 payload 必须包含 `schemaVersion`、`requestId`、`createdAt`、`expiresAt`、`destination`、`name`、`kind`、`url`、`allowLanHttp`。未知字段拒绝。

## 普通订阅 URL / NAS 凭据分轨准入

### 普通订阅（live / vod）

- 只允许 `http://` 或 `https://` URL，禁止 URL userinfo，也禁止在 query 中嵌入 username/user/password/passwd/pwd 等账号密码字段。
- live 只允许 `kind=M3U`；vod 只允许 `kind=CMS_JSON`。
- payload 不允许出现 `username`、`password` 或 `rememberCredentials` 字段。
- 公网只允许 HTTPS；HTTP 公网地址拒绝。
- 指向客户私有 LAN 的地址必须勾选显式授权；loopback、link-local 和 cloud metadata 目标始终拒绝。
- DNS 结果若混合公网与私网地址则拒绝；私网授权只绑定导入时的源主机，后续解析必须继续全部属于私网；公网源主机若变为私网、私网源主机若变为公网，均拒绝。请求时再次检查解析结果，普通源不跟随重定向；其他主机即使出现在播放列表中，也不能借用源主机的私网授权。

### NAS / OpenList 凭据（cloud）

- 只允许现有 WebDAV / OpenList 模型；禁止把用户名或密码放进 URL path/userinfo/query。
- 用户名、密码只存在于 AES-GCM 加密 payload 中，普通订阅分支不能携带凭据字段。
- 默认 session-only；只有用户主动勾选「记住凭据」时，才调用现有 Android Keystore 加密存储。
- WebDAV 目标必须属于客户自己的私有 LAN，且后续 DNS 结果必须全部留在私网；重定向必须留在原主机、端口与挂载目录范围内。
- 公网 WebDAV、loopback、link-local、metadata、混合 DNS 结果拒绝。
- 私人 NAS 配置不会写入公开源文件、Worker、Git、CI 日志或 APK 默认配置。

## 静默拦截规则

- 不接受未知 schema 字段、未知 destination/kind、重复 requestId、过期请求或错误认证标签。
- 拒绝 URL userinfo、危险协议、`type=3` 查询参数，以及以 `.jar`、`.js`、`.mjs`、`.dex`、`.apk` 结尾的资源。
- 不执行、下载或安装 spider / JAR / 远程 JavaScript。
- 错误响应不回显完整 URL、用户名、密码、token、密文或内部异常；不记录敏感 payload。
- 加密模块缺失、浏览器不支持所需算法或加密失败时直接拒绝，不存在明文 fallback。

## 页面与兼容性

- 二维码高对比、quiet zone 为 4；手机页宽度自适应，常规视口不产生横向溢出。
- 页面仅加载电视本地构建的 `qr-transfer-page.js`；CSP 限制脚本与连接为同源，禁止外部 CDN。
- 使用 pinned MIT 许可的 `@noble/curves 1.9.7`、`@noble/hashes 1.8.0`、`@noble/ciphers 1.2.1`，由 esbuild 打包；MIT 第三方版权与许可文本同步放入 APK assets。
- 构建命令：`npm run build:qr-transfer-crypto`。Android CI 在 Gradle 构建前生成 `android/app/src/main/assets/qr-transfer-page.js`。
- 不支持 BigInt / 安全随机数 / P-256 的浏览器直接失败关闭；不回退 WebCrypto 或明文。
- 电视 Android 5.0+（minSdk 21），保留现有 arm64-v8a 与 armeabi-v7a ABI。

## 网络安全边界

该功能仅用于用户控制的可信家庭局域网；页面也会明确提醒，不得在公共或访客 Wi-Fi 上输入凭据。加密信封保护 payload 的机密性与完整性，但配对页面本身通过局域网 HTTP 提供；如果攻击者能够主动篡改不可信 Wi-Fi 上的 HTML/JS 引导页面，单靠浏览器端加密无法阻止其替换脚本。因此不得在公共 Wi-Fi、访客网络或不可信热点上使用。二维码会话不开放公网监听入口、不使用公网 relay，也不把 X220 或任何用户私有 NAS 作为公共服务前提。

## 验收标准

- 同一可信 LAN 内，手机/电脑浏览器可打开本地页面并完成 live、vod、cloud 三种归位。
- 不出现电视端确认弹窗；不触发 `play()`；当前播放画面与遥控器焦点保持不变。
- 电视端保存成功后才返回成功；失败不落盘、不回显敏感字段。
- NAS 凭据仅走加密 envelope；默认 session-only；勾选后才进入 Keystore 加密存储。
- 验证 HKDF RFC5869 向量、P-256 跨运行时 ECDH、AES-GCM tamper rejection、AAD 绑定、requestId 重放、TTL、字段 allowlist、红线 URL、DNS 混合目标和无外部 CDN。
- 二维码与手机页在常规视口无右侧/底部多余滚动条。
- Android 5.0+、32 位和 64 位 ABI 构建通过；设备实际扫码与网络环境验收仍需真实设备完成。

## 本阶段不包含

- 自动播放单条直链、弹幕传送、云端同步、公网中转或账号体系。
- 自动导入 TVBox spider / JAR / 远程 JS / `type=3` 插件。
- 改动播放器内核、直播源、公开 VOD 源或任何个人 NAS 配置。
