import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('QR transfer is one strict encrypted protocol for live, VOD and cloud destinations', async () => {
  const [server, activity, page, crypto, packageText] = await Promise.all([
    read('../android/app/src/main/java/com/jiegex/vela/tv/QrSourceTransferServer.kt'),
    read('../android/app/src/main/java/com/jiegex/vela/tv/MainActivity.kt'),
    read('./qr-transfer-page.js'),
    read('./qr-transfer-crypto.js'),
    read('../package.json')
  ])
  assert.match(server, /"live", "vod" ->/)
  assert.match(server, /"cloud" ->/)
  assert.match(server, /QrTransferCrypto\.decrypt/)
  assert.match(server, /"ephemeralPublicKey", "salt", "nonce", "ciphertext"/)
  assert.match(server, /acceptedRequestIds/)
  assert.match(server, /previous\.second == requestDigest/)
  assert.match(server, /acceptedRequestIds\[decoded\.first\] = destination to requestDigest/)
  assert.match(server, /expiresAt > now && expiresAt <= startedAt \+ SESSION_MS/)
  assert.match(server, /script-src 'self'/)
  assert.match(server, /context\.assets\.open\("qr-transfer-page\.js"\)/)
  assert.match(server, /qr-transfer-page\.js/)
  assert.match(server, /#k=\$publicKey&e=\$\{startedAt \+ SESSION_MS\}/)
  assert.doesNotMatch(server, /api\/quick-play|api\/danmaku|QuickPlay|TransferPayload\.Danmaku/)
  assert.match(crypto, /@noble\/curves\/nist\.js/)
  assert.match(crypto, /@noble\/ciphers\/aes\.js/)
  assert.match(crypto, /@noble\/hashes\/hkdf\.js/)
  assert.doesNotMatch(crypto, /crypto\.subtle/)
  assert.match(crypto, /getRandomValues/)
  const packageJson = JSON.parse(packageText)
  assert.equal(packageJson.dependencies['@noble/curves'], '1.9.7')
  assert.equal(packageJson.dependencies['@noble/hashes'], '1.8.0')
  assert.equal(packageJson.dependencies['@noble/ciphers'], '1.2.1')
  assert.equal(packageJson.dependencies.esbuild, '0.24.2')
  assert.match(page, /encryptQrPayload\(payload, publicKey, token\)/)
  assert.match(page, /Never retry with plaintext/)
  assert.match(page, /pendingEnvelope/)
  assert.match(page, /pendingFingerprint/)
  assert.match(page, /credentialKeys/)
  assert.doesNotMatch(page, /https?:\/\//)
  assert.match(activity, /sourceManager\.add\(/)
  assert.match(activity, /sourceManager\.addWebDav\(/)
  assert.match(activity, /showNonFocusQrTransferHint/)
  assert.match(activity, /}, 3000L\)/)
  assert.match(activity, /5 \* 60 \* 1000L/)
  assert.doesNotMatch(activity, /handleIncomingTransfer|beginPlayback\(payload\.name\)/)
})

test('ordinary subscription and NAS credential admission are separated and fail closed', async () => {
  const [server, sourceManager, network, policy] = await Promise.all([
    read('../android/app/src/main/java/com/jiegex/vela/tv/QrSourceTransferServer.kt'),
    read('../android/app/src/main/java/com/jiegex/vela/tv/SourceManager.kt'),
    read('../android/app/src/main/java/com/jiegex/vela/tv/NetworkCompat.kt'),
    read('../android/app/src/main/java/com/jiegex/vela/tv/QrTransferPolicy.kt')
  ])
  assert.match(server, /optional\.none \{ payload\.has\(it\) \}/)
  assert.match(server, /payload\.getBoolean\("rememberCredentials"\)/)
  assert.match(server, /username\.toByteArray/)
  assert.match(policy, /credentialQueryKeys/)
  assert.match(policy, /parsed\.rawUserInfo == null/)
  assert.match(sourceManager, /NetworkCompat\.isSubscriptionUrlAllowed\(url, allowLanHttp\)/)
  assert.match(sourceManager, /NetworkCompat\.isWebDavUrlAllowed\(normalizedUrl, allowLanHttp\)/)
  assert.match(sourceManager, /SecureCredentialStore\.encrypt\(appContext/)
  const cloudAddStart = sourceManager.indexOf('fun addWebDav(')
  const cloudAddEnd = sourceManager.indexOf('fun saveWebDavCredentials', cloudAddStart)
  const cloudAdd = sourceManager.slice(cloudAddStart, cloudAddEnd)
  assert.ok(cloudAdd.indexOf('SecureCredentialStore.encrypt') < cloudAdd.indexOf('persist(all(true) + source)'))
  assert.match(sourceManager, /sessionCredentials\[sourceId\] = username to password/)
  assert.match(network, /isForbiddenMetadataHost/)
  assert.match(network, /hasEmbeddedCredentials/)
  assert.match(network, /isAuthorizedLanSourceHost/)
  assert.match(network, /DNS 解析包含未授权、跨主机或混合的局域网目标/)
  assert.match(network, /isAnyLocalAddress \|\| it\.isLoopbackAddress/)
})

test('QR page fits mobile viewports and has no external runtime dependency', async () => {
  const [server, builder, workflow] = await Promise.all([
    read('../android/app/src/main/java/com/jiegex/vela/tv/QrSourceTransferServer.kt'),
    read('../scripts/build-qr-transfer-crypto.mjs'),
    read('../.github/workflows/quality-and-android.yml')
  ])
  assert.match(server, /overflow-x:hidden/)
  assert.match(server, /min-height:100svh/)
  assert.match(server, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
  assert.match(server, /max-width:560px/)
  assert.match(server, /@media\(max-height:760px\)/)
  assert.match(builder, /bundle: true/)
  assert.match(builder, /platform: 'browser'/)
  assert.match(builder, /legalComments: 'inline'/)
  assert.match(builder, /QR-CRYPTO-LICENSES\.txt/)
  assert.match(workflow, /npm install --omit=dev --no-audit --no-fund && npm run build:qr-transfer-crypto/)
  assert.doesNotMatch(server, /cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare/)
})
