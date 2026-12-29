import test from 'node:test'
import assert from 'node:assert/strict'
import { ASPECT_RATIO_ORDER, ASPECT_RATIO_MODES, normalizeAspectRatioMode, applyBrowserAspectRatio } from './playback-presentation.js'

test('aspect ratio modes are complete and ordered', () => {
  assert.deepEqual(ASPECT_RATIO_ORDER, ['original','fit','fill','stretch'])
  assert.deepEqual(Object.keys(ASPECT_RATIO_MODES), ASPECT_RATIO_ORDER)
  assert.equal(normalizeAspectRatioMode('unknown'), 'fit')
})

test('browser aspect ratio mapping changes presentation only', () => {
  const video = { dataset: {}, style: {} }
  for (const mode of ASPECT_RATIO_ORDER) {
    assert.equal(applyBrowserAspectRatio(video, mode), mode)
    assert.equal(video.dataset.aspectRatio, mode)
    assert.ok(video.style.objectFit)
  }
  assert.equal(video.dataset.aspectRatio, 'stretch')
})
