import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'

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
  assert.match(crypto, /@noble\/ciphers\/aes/)
  assert.match(crypto, /@noble\/hashes\/hkdf\.js/)
  assert.doesNotMatch(crypto, /crypto\.subtle/)
  assert.match(crypto, /getRandomValues/)
  const packageJson = JSON.parse(packageText)
  assert.equal(packageJson.dependencies['@noble/curves'], '1.9.7')
  assert.equal(packageJson.dependencies['@noble/hashes'], '1.8.0')
  assert.equal(packageJson.dependencies['@noble/ciphers'], '1.2.1')
  assert.equal(packageJson.dependencies.esbuild, '0.24.2')
  assert.equal(packageJson.devDependencies.playwright, '1.55.0')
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

test('QR page fits real browser viewports without excess scrolling or contrast regression', async () => {
  const [server, builder, workflow, lgplWorkflow] = await Promise.all([
    read('../android/app/src/main/java/com/jiegex/vela/tv/QrSourceTransferServer.kt'),
    read('../scripts/build-qr-transfer-crypto.mjs'),
    read('../.github/workflows/quality-and-android.yml'),
    read('../.github/workflows/lgpl-native.yml')
  ])
  assert.match(server, /overflow-x:hidden/)
  assert.match(server, /min-height:100svh/)
  assert.match(server, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/)
  assert.match(server, /@media\(max-height:760px\)/)
  assert.match(builder, /bundle: true/)
  assert.match(builder, /platform: 'browser'/)
  assert.match(builder, /legalComments: 'inline'/)
  assert.match(builder, /QR-CRYPTO-LICENSES\.txt/)
  assert.match(workflow, /npm install --omit=dev --no-audit --no-fund && npm run build:qr-transfer-crypto/)
  assert.match(workflow, /npx playwright install --with-deps chromium/)
  assert.match(lgplWorkflow, /npm install --omit=dev --no-audit --no-fund && npm run build:qr-transfer-crypto/)
  assert.match(lgplWorkflow, /assets\/qr-transfer-page\.js/)
  assert.match(lgplWorkflow, /assets\/QR-CRYPTO-LICENSES\.txt/)
  assert.doesNotMatch(server, /cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare/)

  const htmlMatch = server.match(/private fun htmlPage\(\) = """([\s\S]*?)"""\.trimIndent\(\)/)
  assert.ok(htmlMatch, 'QR HTML template must remain available for real viewport verification')
  const html = htmlMatch[1].replace(/<script src="\.\/qr-transfer-page\.js" defer><\/script>/, '')
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.setContent(html)
    const viewports = [
      { width: 320, height: 568 },
      { width: 375, height: 667 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
      { width: 1920, height: 1080 }
    ]
    for (const viewport of viewports) {
      await page.setViewportSize(viewport)
      const metrics = await page.evaluate(() => {
        const root = document.documentElement
        const body = document.body
        const rgb = value => value.match(/[\d.]+/g).slice(0, 3).map(Number)
        const luminance = color => color.map(channel => {
          const value = channel / 255
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
        }).reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0)
        const contrast = (foreground, background) => {
          const a = luminance(rgb(foreground))
          const b = luminance(rgb(background))
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
        }
        const background = getComputedStyle(body).backgroundColor
        return {
          viewport: { width: innerWidth, height: innerHeight },
          root: { clientWidth: root.clientWidth, scrollWidth: root.scrollWidth, clientHeight: root.clientHeight, scrollHeight: root.scrollHeight },
          body: { clientWidth: body.clientWidth, scrollWidth: body.scrollWidth, scrollHeight: body.scrollHeight },
          bodyContrast: contrast(getComputedStyle(body).color, background),
          introContrast: contrast(getComputedStyle(document.querySelector('.intro')).color, background),
          footContrast: contrast(getComputedStyle(document.querySelector('.foot')).color, background)
        }
      })
      assert.ok(metrics.root.scrollWidth <= metrics.root.clientWidth, `Root has horizontal overflow at ${viewport.width}x${viewport.height}: ${JSON.stringify(metrics)}`)
      assert.ok(metrics.body.scrollWidth <= metrics.root.clientWidth, `Body has horizontal overflow at ${viewport.width}x${viewport.height}: ${JSON.stringify(metrics)}`)
      if (viewport.width >= 768 && viewport.height >= 800) {
        assert.ok(metrics.root.scrollHeight <= metrics.root.clientHeight, `Root has unnecessary vertical overflow at ${viewport.width}x${viewport.height}: ${JSON.stringify(metrics)}`)
        assert.ok(metrics.body.scrollHeight <= metrics.root.clientHeight, `Body has unnecessary vertical overflow at ${viewport.width}x${viewport.height}: ${JSON.stringify(metrics)}`)
      }
      assert.ok(metrics.bodyContrast >= 7, `Body text contrast regressed: ${JSON.stringify(metrics)}`)
      assert.ok(metrics.introContrast >= 7, `Intro text contrast regressed: ${JSON.stringify(metrics)}`)
      assert.ok(metrics.footContrast >= 4.5, `Footnote text contrast regressed: ${JSON.stringify(metrics)}`)
    }
  } finally {
    await browser.close()
  }
})
