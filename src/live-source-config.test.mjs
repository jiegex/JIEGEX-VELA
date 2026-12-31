import test from 'node:test'
import assert from 'node:assert/strict'
import {DEFAULT_PUBLIC_LIVE_URL,DEFAULT_LIVE_FALLBACK_URL,DEFAULT_SPORTS_URL,buildLiveSourceUrls} from './live-source-config.mjs'

test('default public live subscription is IPv4-first with VELA as the following feed',()=>{
 assert.equal(DEFAULT_PUBLIC_LIVE_URL,'https://raw.githubusercontent.com/Guovin/iptv-api/gd/output/ipv4/result.m3u')
 assert.equal(DEFAULT_PUBLIC_LIVE_URL.includes('/ipv6/'),false)
 assert.deepEqual(buildLiveSourceUrls(),[DEFAULT_PUBLIC_LIVE_URL,DEFAULT_LIVE_FALLBACK_URL,DEFAULT_SPORTS_URL])
})

test('custom live overrides do not remove the VELA fallback and custom feeds stay last',()=>{
 assert.deepEqual(buildLiveSourceUrls({liveOverride:'https://custom.example/live.m3u',customSources:[{url:'https://device.example/custom.m3u'}]}),['https://custom.example/live.m3u',DEFAULT_LIVE_FALLBACK_URL,DEFAULT_SPORTS_URL,'https://device.example/custom.m3u'])
})
