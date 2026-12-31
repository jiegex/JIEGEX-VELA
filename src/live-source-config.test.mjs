import test from 'node:test'
import assert from 'node:assert/strict'
import {DEFAULT_PUBLIC_LIVE_URL,DEFAULT_LIVE_FALLBACK_URL,DEFAULT_SPORTS_URL,buildLiveSourceUrls} from './live-source-config.mjs'

test('default live subscription starts with the original VELA Worker feed',()=>{
 assert.equal(DEFAULT_PUBLIC_LIVE_URL,'https://velatv.jiegex.workers.dev/live.m3u')
 assert.equal(DEFAULT_LIVE_FALLBACK_URL,DEFAULT_PUBLIC_LIVE_URL)
 assert.deepEqual(buildLiveSourceUrls(),[DEFAULT_PUBLIC_LIVE_URL,DEFAULT_SPORTS_URL])
})

test('custom live overrides retain the VELA Worker feed as fallback and custom feeds stay last',()=>{
 assert.deepEqual(buildLiveSourceUrls({liveOverride:'https://custom.example/live.m3u',customSources:[{url:'https://device.example/custom.m3u'}]}),['https://custom.example/live.m3u',DEFAULT_LIVE_FALLBACK_URL,DEFAULT_SPORTS_URL,'https://device.example/custom.m3u'])
})
