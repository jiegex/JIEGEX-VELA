export const ASPECT_RATIO_ORDER = Object.freeze(['original','fit','fill','stretch'])
export const ASPECT_RATIO_MODES = Object.freeze({
  original: Object.freeze({ label: '原始比例', shortLabel: '原始', objectFit: 'contain' }),
  fit: Object.freeze({ label: '适应屏幕', shortLabel: '适应', objectFit: 'contain' }),
  fill: Object.freeze({ label: '铺满屏幕', shortLabel: '铺满', objectFit: 'cover' }),
  stretch: Object.freeze({ label: '拉伸画面', shortLabel: '拉伸', objectFit: 'fill' }),
})
export function normalizeAspectRatioMode(value) {
  const mode = String(value || '')
  if (mode === 'cover') return 'fill'
  if (mode === 'contain') return 'fit'
  return Object.prototype.hasOwnProperty.call(ASPECT_RATIO_MODES, mode) ? mode : 'fit'
}
export function applyBrowserAspectRatio(video, value) {
  if (!video) return normalizeAspectRatioMode(value)
  const mode = normalizeAspectRatioMode(value)
  video.dataset.aspectRatio = mode
  video.style.objectFit = ASPECT_RATIO_MODES[mode].objectFit
  video.style.objectPosition = 'center center'
  if (mode === 'original') {
    video.style.width = 'auto'; video.style.height = 'auto'; video.style.maxWidth = '100%'; video.style.maxHeight = '70vh'; video.style.aspectRatio = 'auto'
  } else if (mode === 'stretch') {
    video.style.width = '100%'; video.style.height = '70vh'; video.style.maxWidth = '100%'; video.style.maxHeight = '70vh'; video.style.aspectRatio = 'auto'
  } else {
    video.style.width = '100%'; video.style.height = 'auto'; video.style.maxWidth = '100%'; video.style.maxHeight = '70vh'; video.style.aspectRatio = '16 / 9'
  }
  return mode
}
