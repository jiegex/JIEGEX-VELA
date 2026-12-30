import test from 'node:test'
import assert from 'node:assert/strict'
import { createECDH, createDecipheriv, hkdfSync } from 'node:crypto'
import {
  buildAssociatedData,
  createRequestId,
  encryptQrPayload,
  fromBase64Url,
  toBase64Url
} from './qr-transfer-crypto.js'

function decryptWithNode(envelope, receiver, token) {
  const shared = receiver.computeSecret(Buffer.from(fromBase64Url(envelope.ephemeralPublicKey)))
  const key = Buffer.from(hkdfSync(
    'sha256',
    shared,
    Buffer.from(fromBase64Url(envelope.salt)),
    Buffer.from('VELA QR transfer v1'),
    32
  ))
  const nonce = Buffer.from(fromBase64Url(envelope.nonce))
  const ciphertext = Buffer.from(fromBase64Url(envelope.ciphertext))
  const decipher = createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAAD(Buffer.from(buildAssociatedData(token, envelope.requestId, envelope.expiresAt)))
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16))
  return Buffer.concat([
    decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
    decipher.final()
  ])
}

test('QR envelope uses P-256 ECDH, HKDF-SHA256 and AES-256-GCM and decrypts cross-runtime', () => {
  const receiver = createECDH('prime256v1')
  receiver.generateKeys()
  const token = 'local-pairing-token-never-persisted'
  const payload = {
    schemaVersion: 1,
    requestId: createRequestId(),
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000,
    destination: 'cloud',
    name: '家庭云盘',
    kind: 'WEBDAV',
    url: 'https://192.168.50.20:5244/dav/',
    username: 'private-user',
    password: 'private-password',
    rememberCredentials: false,
    allowLanHttp: false
  }
  const envelope = encryptQrPayload(payload, toBase64Url(receiver.getPublicKey(undefined, 'uncompressed')), token)
  assert.equal(envelope.schemaVersion, 1)
  assert.equal(envelope.requestId, payload.requestId)
  assert.equal(envelope.expiresAt, payload.expiresAt)
  assert.equal(JSON.stringify(envelope).includes(payload.url), false)
  assert.equal(JSON.stringify(envelope).includes(payload.password), false)
  assert.deepEqual(JSON.parse(decryptWithNode(envelope, receiver, token).toString('utf8')), payload)
})

test('AES-GCM tampering and wrong pairing token are rejected', () => {
  const receiver = createECDH('prime256v1')
  receiver.generateKeys()
  const token = 'correct-token'
  const payload = {
    schemaVersion: 1,
    requestId: createRequestId(),
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000,
    destination: 'live',
    name: '家庭直播',
    kind: 'M3U',
    url: 'https://example.invalid/live.m3u',
    allowLanHttp: false
  }
  const envelope = encryptQrPayload(payload, toBase64Url(receiver.getPublicKey(undefined, 'uncompressed')), token)
  const ciphertext = fromBase64Url(envelope.ciphertext)
  ciphertext[0] ^= 1
  const tampered = { ...envelope, ciphertext: toBase64Url(ciphertext) }
  assert.throws(() => decryptWithNode(tampered, receiver, token))
  assert.throws(() => decryptWithNode(envelope, receiver, 'wrong-token'))
})

test('base64url decoder rejects non-canonical input and AAD binds token, request id and expiry', () => {
  assert.throws(() => fromBase64Url('https://not-base64'))
  const a = buildAssociatedData('token-a', 'a'.repeat(32), 1234)
  const b = buildAssociatedData('token-b', 'a'.repeat(32), 1234)
  const c = buildAssociatedData('token-a', 'b'.repeat(32), 1234)
  const d = buildAssociatedData('token-a', 'a'.repeat(32), 1235)
  assert.notDeepEqual(a, b)
  assert.notDeepEqual(a, c)
  assert.notDeepEqual(a, d)
})
