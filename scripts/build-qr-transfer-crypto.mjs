import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const output = resolve(root, 'android/app/src/main/assets/qr-transfer-page.js')
await mkdir(dirname(output), { recursive: true })
await build({
  absWorkingDir: root,
  entryPoints: ['src/qr-transfer-page.js'],
  outfile: output,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  legalComments: 'inline',
  sourcemap: false,
  charset: 'utf8'
})
const notices = await readFile(resolve(root, 'docs/QR-CRYPTO-LICENSES.txt'))
await writeFile(resolve(root, 'android/app/src/main/assets/QR-CRYPTO-LICENSES.txt'), notices)
console.log('Built local-only QR crypto bundle: android/app/src/main/assets/qr-transfer-page.js')
