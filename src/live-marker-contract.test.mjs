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

test('live marker stays 18px inside the S-curve and remains distinct from gold focus',()=>{
  assert.match(css,/\.channel-card\.is-playing::after\{right:18px!important/)
  assert.match(css,/\.channel-card\.is-playing-loading::after\{opacity:\.58!important/)
  assert.match(css,/\.channel-card\.is-playing-playing::after\{opacity:1!important/)
  assert.match(css,/\.channel-card\.is-playing:focus-within\{border-color:rgba\(240,210,154/)
})
