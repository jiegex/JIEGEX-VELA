import { createRequestId, encryptQrPayload } from './qr-transfer-crypto.js'

const form = document.getElementById('transfer-form')
const statusNode = document.getElementById('transfer-status')
const submitButton = document.getElementById('transfer-submit')
const destinationButtons = [...document.querySelectorAll('[data-destination]')]
const cloudFields = document.getElementById('cloud-fields')
const sourceFields = document.getElementById('source-fields')
const kindField = document.getElementById('source-kind')
let destination = 'live'
let pendingFingerprint = ''
let pendingEnvelope = null

function showStatus(message, failed = false) {
  statusNode.textContent = message
  statusNode.hidden = false
  statusNode.dataset.state = failed ? 'error' : 'ok'
}

function selectDestination(next) {
  destination = next
  destinationButtons.forEach(button => {
    const selected = button.dataset.destination === destination
    button.classList.toggle('active', selected)
    button.setAttribute('aria-pressed', String(selected))
  })
  const cloud = destination === 'cloud'
  cloudFields.hidden = !cloud
  sourceFields.hidden = cloud
  if (!cloud) {
    form.elements.username.value = ''
    form.elements.password.value = ''
    form.elements.rememberCredentials.checked = false
  }
  kindField.value = destination === 'live' ? 'M3U' : 'CMS_JSON'
  document.getElementById('source-kind-label').textContent =
    destination === 'live' ? 'M3U / TXT 直播订阅' : 'CMS JSON 点播接口'
}

destinationButtons.forEach(button => button.addEventListener('click', () => {
  selectDestination(button.dataset.destination)
  statusNode.hidden = true
}))

function assertSafeUrl(value) {
  const parsed = new URL(value)
  if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error('仅接受不含账号密码的 HTTP(S) 地址')
  }
  const credentialKeys = new Set(['username', 'user', 'password', 'passwd', 'pwd'])
  if ([...parsed.searchParams.keys()].some(key => credentialKeys.has(key.toLowerCase()))) {
    throw new Error('账号密码必须走独立加密凭据通道，不能放在 URL 中')
  }
  if (['.jar', '.js', '.mjs', '.dex', '.apk'].some(ext => parsed.pathname.toLowerCase().endsWith(ext)) || parsed.searchParams.get('type') === '3') {
    throw new Error('该资源类型不在安全导入范围内')
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  submitButton.disabled = true
  try {
    const token = location.pathname.split('/').filter(Boolean)[0]
    const hash = new URLSearchParams(location.hash.slice(1))
    const publicKey = hash.get('k')
    const sessionExpiresAt = Number(hash.get('e'))
    if (!token || !publicKey || !Number.isSafeInteger(sessionExpiresAt) || sessionExpiresAt <= Date.now()) throw new Error('配对信息缺失或已过期，请重新扫描电视二维码')
    const url = form.elements.url.value.trim()
    assertSafeUrl(url)
    const draft = {
      destination,
      name: form.elements.name.value.trim(),
      kind: destination === 'cloud' ? 'WEBDAV' : kindField.value,
      url,
      allowLanHttp: form.elements.allowLanHttp.checked
    }
    if (destination === 'cloud') {
      draft.username = form.elements.username.value
      draft.password = form.elements.password.value
      draft.rememberCredentials = form.elements.rememberCredentials.checked
    }
    const fingerprint = JSON.stringify(draft)
    let envelope = pendingEnvelope
    if (!envelope || fingerprint !== pendingFingerprint) {
      const payload = {
        schemaVersion: 1,
        requestId: createRequestId(),
        createdAt: Date.now(),
        expiresAt: sessionExpiresAt,
        ...draft
      }
      showStatus('正在本地加密并提交…')
      envelope = encryptQrPayload(payload, publicKey, token)
      // Keep only the ciphertext envelope for exact idempotent retries after a lost response.
      pendingEnvelope = envelope
      pendingFingerprint = fingerprint
    } else {
      showStatus('使用同一加密请求安全重试…')
    }
    const response = await fetch(location.pathname + 'api/transfer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      body: JSON.stringify(envelope)
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok || result.ok !== true) {
      throw new Error(result.message || '未完成安全归位，请检查地址后重试')
    }
    showStatus(result.message || '已安全归位到电视资源管理。')
    pendingEnvelope = null
    pendingFingerprint = ''
    if (destination === 'cloud') {
      form.elements.username.value = ''
      form.elements.password.value = ''
    }
  } catch (error) {
    // Never retry with plaintext. Do not echo submitted URLs or credential values.
    showStatus(error?.message || '安全加密失败，内容未发送。', true)
  } finally {
    submitButton.disabled = false
  }
})

window.addEventListener('pagehide', () => {
  if (form.elements.password) form.elements.password.value = ''
  if (form.elements.username) form.elements.username.value = ''
  pendingEnvelope = null
  pendingFingerprint = ''
})

selectDestination('live')
