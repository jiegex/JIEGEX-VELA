import test from 'node:test'
import assert from 'node:assert/strict'
import { extractTvBoxDataConfig } from './tvbox-data-import.mjs'

test('TVBox import extracts only type=0 XML and type=1 JSON data sites, preferring JSON per domain', () => {
  const result = extractTvBoxDataConfig({
    sites: [
      { name:'XML site', type:0, api:'https://same.example/xml' },
      { name:'JSON site', type:1, api:'https://same.example/api.php/provide/vod' },
      { name:'XML only', type:0, api:'https://xml.example/api' },
      { name:'Spider', type:3, api:'csp_Spider' },
      { name:'Remote JS', type:1, api:'https://js.example/provider.js' },
      { name:'JAR', type:1, api:'https://jar.example/api', jar:'https://jar.example/spider.jar' },
      { name:'Cookie', type:1, api:'https://cookie.example/api', cookie:'not-stored' },
      { name:'JS field', type:1, api:'https://jsfield.example/api', js:'remote-code-placeholder' },
      { name:'Unknown type', type:2, api:'https://unknown.example/api' },
    ],
  })
  assert.deepEqual(result.jsonSites.map(site => site.name), ['JSON site'])
  assert.deepEqual(result.xmlCandidates.map(site => site.name), ['XML only'])
  assert.equal(result.skipped, 6)
  assert.equal(result.deduplicatedSites, 1)
})

test('TVBox live feeds are extracted as M3U candidates and deduplicated by domain', () => {
  const result = extractTvBoxDataConfig({
    lives: [
      { name:'Main', url:'https://live.example/main.m3u' },
      { name:'Duplicate', url:'https://live.example/backup.m3u' },
      { name:'Other', url:'https://other.example/live.m3u' },
      { name:'Plugin', url:'https://other.example/live.js' },
    ],
  })
  assert.deepEqual(result.liveFeeds.map(feed => feed.name), ['Main','Other'])
  assert.equal(result.deduplicatedLiveFeeds, 1)
  assert.equal(result.skipped, 1)
})

test('relative data endpoints resolve against the imported config URL without retaining credentials', () => {
  const result = extractTvBoxDataConfig({
    sites:[{name:'Relative JSON',type:1,api:'/api.php/provide/vod'},{name:'Credential URL',type:1,api:'https://user:pass@example.com/api'},{name:'Token URL',type:1,api:'https://token.example/api?access_token=do-not-store'}],
  }, 'https://config.example/tvbox/config.json')
  assert.equal(result.jsonSites.length,1)
  assert.equal(result.jsonSites[0].api,'https://config.example/api.php/provide/vod')
  assert.equal(result.skipped,2)
})
