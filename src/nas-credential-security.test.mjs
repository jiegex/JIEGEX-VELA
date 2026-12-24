import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const read = file => readFile(new URL(file, import.meta.url), 'utf8')

test('Android NAS credentials are opt-in, session-only by default, and bound to the NAS address', async () => {
  const [store, activity] = await Promise.all([
    read('../android/app/src/main/java/com/jiegex/vela/tv/SourceManager.kt'),
    read('../android/app/src/main/java/com/jiegex/vela/tv/MainActivity.kt')
  ])
  assert.match(store, /SecureCredentialStore\.encrypt\(appContext/)
  assert.match(store, /sessionCredentials\[sourceId\] = username to password/)
  assert.match(store, /credentialAddressHash/)
  assert.match(store, /NetworkCompat\.isUrlAllowed/)
  assert.match(activity, /记住此 NAS 凭据/)
  assert.match(activity, /清除授权/)
  assert.match(activity, /重新授权 NAS/)
})

test('Windows NAS credentials use the current-user DPAPI backend and encrypted-only persistence', async () => {
  const [main, preload, renderer] = await Promise.all([
    read('../electron/main.cjs'),
    read('../electron/preload.cjs'),
    read('./main.js')
  ])
  assert.match(main, /safeStorage\.encryptString/)
  assert.match(main, /safeStorage\.decryptString/)
  assert.match(main, /getSelectedStorageBackend\(\) !== 'dpapi'/)
  assert.match(main, /assertLanUrl\(String\(value \|\| ''\)\.trim\(\)\)/)
  assert.match(main, /nas-credentials\.dpapi\.json/)
  assert.match(preload, /webDavCredentialLoad/)
  assert.match(preload, /webDavCredentialSave/)
  assert.match(preload, /webDavCredentialClear/)
  assert.match(renderer, /cloud-remember-credentials/)
  assert.match(renderer, /webDavCredentialSave\(\{url,username:user,password,remember\}\)/)
  assert.match(renderer, /cloud-clear-credentials/)
})
