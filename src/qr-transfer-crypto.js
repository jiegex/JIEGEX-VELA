import { p256 } from '@noble/curves/nist.js'
import { gcm } from '@noble/ciphers/aes.js'
import { hkdf } from '@noble/hashes/hkdf.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { randomBytes } from '@noble/hashes/utils.js'

const encoder = new TextEncoder()
const HKDF_INFO = 'VELA QR transfer v1'

export function toBase64Url(bytes) {
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary).replace(/=/g, '').split('+').join('-').split('/').join('_')
}

export function fromBase64Url(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('加密公钥格式无效')
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4))
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

export function createRequestId() {
  return Array.from(randomBytes(16), value => value.toString(16).padStart(2, '0')).join('')
}

export function buildAssociatedData(token, requestId, expiresAt) {
  return encoder.encode('VELA-QR-TRANSFER|1|' + token + '|' + requestId + '|' + expiresAt)
}

/**
 * Pure-JavaScript P-256 ECDH / HKDF-SHA256 / AES-256-GCM envelope.
 * All submitted payload fields, including ordinary source URLs, are encrypted.
 * Failure is terminal: callers must never retry by sending plaintext.
 */
export function encryptQrPayload(payload, serverPublicKeyBase64Url, token) {
  if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== 'function') {
    throw new Error('当前浏览器不支持安全随机数，请更新系统浏览器')
  }
  const serverPublicKey = fromBase64Url(serverPublicKeyBase64Url)
  if (serverPublicKey.length !== 65 || serverPublicKey[0] !== 4) throw new Error('电视会话公钥无效')

  const ephemeralSecret = p256.utils.randomSecretKey()
  let sharedSecret
  let aesKey
  try {
    const ephemeralPublicKey = p256.getPublicKey(ephemeralSecret, false)
    // JCA ECDH returns the fixed-width affine X coordinate (32 bytes).
    sharedSecret = p256.getSharedSecret(ephemeralSecret, serverPublicKey, false).slice(1, 33)
    const salt = randomBytes(16)
    const nonce = randomBytes(12)
    aesKey = hkdf(sha256, sharedSecret, salt, encoder.encode(HKDF_INFO), 32)
    const aad = buildAssociatedData(token, payload.requestId, payload.expiresAt)
    const plaintext = encoder.encode(JSON.stringify(payload))
    let ciphertext
    try {
      ciphertext = gcm(aesKey, nonce, aad).encrypt(plaintext)
    } finally {
      plaintext.fill(0)
    }
    return {
      schemaVersion: 1,
      requestId: payload.requestId,
      expiresAt: payload.expiresAt,
      ephemeralPublicKey: toBase64Url(ephemeralPublicKey),
      salt: toBase64Url(salt),
      nonce: toBase64Url(nonce),
      ciphertext: toBase64Url(ciphertext)
    }
  } finally {
    ephemeralSecret.fill(0)
    if (sharedSecret) sharedSecret.fill(0)
    if (aesKey) aesKey.fill(0)
  }
}
