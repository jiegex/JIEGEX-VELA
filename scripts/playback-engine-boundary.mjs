import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const root = process.cwd()
const sourceRoots = ['src', 'electron', 'android/app/src/main']
const sourceExtensions = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.kt', '.java'])
const failures = []

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await walk(absolute))
    else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) files.push(absolute)
  }
  return files
}

const sourceFiles = []
for (const directory of sourceRoots) sourceFiles.push(...await walk(path.join(root, directory)))
const runtimeFiles = sourceFiles.filter(file => !/\.test\.[^.]+$/.test(file) && !file.includes('/__tests__/'))
const manifestPaths = ['package.json', 'android/app/build.gradle.kts']
const scanPaths = [...runtimeFiles, ...manifestPaths.map(file => path.join(root, file))]
const sources = await Promise.all(scanPaths.map(async file => ({
  file: path.relative(root, file).replaceAll(path.sep, '/'),
  content: await readFile(file, 'utf8')
})))

const forbidden = [
  ['VLC / libVLC', /\b(?:VLC|libVLC|org\.videolan|vlcplayer)\b/i],
  ['IjkPlayer', /\b(?:IjkPlayer|ijkplayer|tv\.danmaku\.ijk)\b/i],
  ['GSYVideoPlayer', /\b(?:GSYVideoPlayer|com\.shuyu)\b/i],
  ['legacy ExoPlayer 2', /com\.google\.android\.exoplayer2/],
  ['Shaka Player', /\bShaka(?:Player)?\b|shaka-player/i],
  ['Video.js', /\bvideo\.js\b|\bvideojs\b/i]
]
for (const source of sources) {
  for (const [name, pattern] of forbidden) {
    if (pattern.test(source.content)) failures.push(name + ' reference in ' + source.file)
  }
}

const gradle = sources.find(source => source.file === 'android/app/build.gradle.kts')?.content ?? ''
const packageJson = JSON.parse(sources.find(source => source.file === 'package.json')?.content ?? '{}')
const mainActivity = sources.find(source => source.file.endsWith('/MainActivity.kt'))?.content ?? ''
const mpvFallback = sources.find(source => source.file.endsWith('/MpvFallbackView.kt'))?.content ?? ''
const webMain = sources.find(source => source.file === 'src/main.js')?.content ?? ''

if (!gradle.includes('androidx.media3:media3-exoplayer:')) failures.push('Android Media3 ExoPlayer dependency is missing')
if (!mainActivity.includes('ExoPlayer.Builder(')) failures.push('Android Media3 ExoPlayer is not the primary player')
if (!mpvFallback.includes('xyz.mpv.MPVLib')) failures.push('The approved libmpv fallback wrapper is missing')
if (!/import\(['"]hls\.js['"]\)|from ['"]hls\.js['"]/.test(webMain)) failures.push('Web playback must retain the HTML5 video + hls.js path')
if (!webMain.includes('id="video"') || !webMain.includes('<video')) failures.push('Web playback must use the native HTMLVideoElement')
if (packageJson.dependencies?.['hls.js'] === undefined) failures.push('hls.js must remain the HLS protocol adapter dependency')

const fallbackDefinitions = sources.filter(source => /\bclass\s+MpvFallbackView\b/.test(source.content))
if (fallbackDefinitions.length !== 1) failures.push('Expected one MpvFallbackView definition, found ' + fallbackDefinitions.length)
const fallbackInstantiations = sources.flatMap(source => {
  if (!source.file.endsWith('.kt') || source.file.endsWith('/MpvFallbackView.kt')) return []
  return [...source.content.matchAll(/\bMpvFallbackView\s*\(/g)].map(() => source.file)
})
if (fallbackInstantiations.length !== 1) {
  failures.push('Expected exactly one MpvFallbackView instantiation, found ' + fallbackInstantiations.length + ': ' + (fallbackInstantiations.join(', ') || 'none'))
}

if (failures.length) {
  console.error('[playback-engine-boundary] FAIL')
  for (const failure of failures) console.error(' - ' + failure)
  process.exitCode = 1
} else {
  console.log('[playback-engine-boundary] PASS: Android Media3 primary + single libmpv fallback; Web/Windows HTML5 video + hls.js; no competing playback engines.')
}
