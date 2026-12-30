import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

test('static playback engine boundary rejects competing player stacks', () => {
  const output = execFileSync(process.execPath, ['scripts/playback-engine-boundary.mjs'], {
    cwd: process.cwd(),
    encoding: 'utf8'
  })
  assert.match(output, /\[playback-engine-boundary\] PASS/)
})
