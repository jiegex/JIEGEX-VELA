import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const [main, css] = await Promise.all([
  readFile(new URL('./main.js', import.meta.url), 'utf8'),
  readFile(new URL('./styles/obsidian-cinema.css', import.meta.url), 'utf8')
])

test('live marker has loading and first-frame states tied to the current playback session',()=>{
  assert.match(main,/playbackMarkerState=mode==='live'&&currentPage==='电视直播'\?'loading':null/)
  assert.match(main,/if\(!playbackSession\.isCurrent\(sessionToken\)\|\|firstFrameSeen\)return/)
  assert.match(main,/playbackMarkerState='playing';render\(\)/)
  assert.match(main,/playbackMarkerState=null;render\(\)/)
  assert.match(main,/currentPlaybackMeta=null;\$\('#live-dock-channel'\)\.textContent='';\$\('#route-bar'\)\.replaceChildren\(\);playbackMarkerState=null/)
})

test('live marker is a single explicit dot with dim loading and bright first-frame states',()=>{
  assert.match(main,/class="vela-live-active-dot/)
  assert.match(css,/\.vela-live-active-dot \{[^}]*right:14px/)
  assert.match(css,/\.vela-live-active-dot \{[^}]*top:50%[^}]*translateY\(-50%\)/)
  assert.match(css,/\.vela-live-active-dot \{[^}]*background:rgba\(255,86,86,\.58\)/)
  assert.match(css,/\.vela-live-active-dot\.is-playing \{[^}]*background:#ff4d4f/)
  assert.doesNotMatch(css,/\.channel-card\.is-playing::after/)
  assert.match(css,/\.vela-live-channel-row\.is-focused, \.vela-live-channel-row:focus-within/)
})
