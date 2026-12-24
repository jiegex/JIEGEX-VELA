import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const baseURL = process.env.VELA_PREVIEW_URL || 'http://127.0.0.1:4173'
const output = process.env.VELA_SCREENSHOT_DIR || 'artifacts/ui-screenshots'
await mkdir(output, { recursive: true })
let server
if (!process.env.VELA_PREVIEW_URL) {
  server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'], { stdio: 'inherit', shell: process.platform === 'win32' })
  let ready = false
  for (let i = 0; i < 60; i++) {
    try { const response = await fetch(baseURL); if (response.ok) { ready = true; break } } catch {}
    await delay(1000)
  }
  assert.ok(ready, 'Vite preview server did not become ready')
}
const browser = await chromium.launch({ headless: true })
const viewports = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1280x720', width: 1280, height: 720 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '390x844', width: 390, height: 844 },
]
const pages = [
  { name: 'home', nav: null },
  { name: 'live', nav: '电视直播' },
  { name: 'sports', nav: '体育赛事' },
  { name: 'vod', nav: '影视点播' },
  { name: 'cloud', nav: '家庭云港' },
]
const failures = []
try {
  for (const viewport of viewports) {
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1 })
    const consoleErrors = []
    page.on('pageerror', error => consoleErrors.push(error.message))
    
    await page.route('https://**/*', route => route.abort())
    await page.goto(baseURL, { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(900)
    const brandBox = await page.locator('.topbar .brand').boundingBox()
    const toolsBox = await page.locator('.home-tools').boundingBox()
    assert.ok(brandBox && toolsBox, 'Home brand and utility controls must be present')
    assert.ok(brandBox.x + brandBox.width <= toolsBox.x + 1, 'Home brand must not overlap search/settings controls')
    if (viewport.width <= 620) assert.ok(brandBox.width <= 150, 'Mobile wordmark must stay within its compact header lane')
    await page.screenshot({ path: `${output}/${viewport.name}-home.png`, fullPage: true })
    for (const target of pages.slice(1)) {
      await page.locator(`.floating-dock [data-home-page="${target.nav}"]`).evaluate(el => el.click())
      await page.waitForTimeout(350)
      if (target.name === 'vod') {
        const catalog = page.locator('#catalog-content')
        await catalog.waitFor({ state: 'visible' })
        const text = await catalog.innerText()
        assert.ok(!text.includes('${renderSourceHealthPanel()}'), 'VOD source-health template expression leaked into the page')
        assert.equal(await page.locator('#catalog-view h2:visible').count(), 1, 'VOD page must have exactly one visible H2 title')
        assert.equal(await page.locator('#catalog-view h1:visible').count(), 0, 'VOD page must not add a second top-level H1')
        const actionButtons = await catalog.locator('.vod-source-toolbar [data-vod-open-import]').count()
        assert.equal(actionButtons, 1, 'VOD toolbar must expose one add-source entry')
        assert.equal(await catalog.locator('.vod-empty-guide [data-vod-open-import],.vod-empty-guide [data-vod-open-qr]').count(), 0, 'VOD empty guide must not duplicate import/QR actions')
        const searchBox = await catalog.locator('.vod-search-box').boundingBox()
        const sourceBox = await catalog.locator('.vod-source-switch-wrap').boundingBox()
        if (searchBox && sourceBox && viewport.width >= 900) assert.ok(searchBox.x + searchBox.width <= sourceBox.x + 1, 'VOD search and source selector overlap')
        const title = catalog.locator('.vod-card-title').first()
        if (await title.count()) assert.equal(await title.evaluate(el => getComputedStyle(el).whiteSpace), 'nowrap', 'Poster title must remain one line')
        for (const category of ['短剧', '戏曲']) {
          await page.locator(`[data-catalog-subcategory="${category}"]`).click()
          await page.waitForTimeout(180)
          await page.screenshot({ path: `${output}/${viewport.name}-${category}.png`, fullPage: true })
        }
      }
      await page.screenshot({ path: `${output}/${viewport.name}-${target.name}.png`, fullPage: true })
    }
    // More / extension is intentionally secondary; capture its real page container without changing application data.
    await page.locator('#more-view').evaluate(el => { el.hidden = false; el.style.display = 'block' })
    await page.screenshot({ path: `${output}/${viewport.name}-more.png`, fullPage: true })
    await page.locator('#more-view').evaluate(el => { el.hidden = true; el.style.display = '' })
    const bodyText = await page.locator('body').innerText()
    assert.ok(!bodyText.includes('${renderSourceHealthPanel()}'), 'Template expression leaked into rendered document')
    assert.equal(consoleErrors.length, 0, `Browser console errors: ${consoleErrors.join(' | ')}`)
    await page.close()
  }
} finally {
  await browser.close()
  if (server) server.kill()
}
console.log(`VELA UI audit passed. Screenshots saved under ${output}`)
