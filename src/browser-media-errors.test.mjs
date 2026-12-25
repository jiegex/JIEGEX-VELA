import test from 'node:test'
import assert from 'node:assert/strict'
import { isCrossOriginUrl, describeBrowserFetchFailure, describeBrowserPlaybackFailure } from './browser-media-errors.js'
test('cross-origin browser fetch failures are not misreported as dead media sources',()=>{
 const error=new TypeError('Failed to fetch')
 assert.equal(isCrossOriginUrl('https://media.example.test/list.json','https://vela.example.test'),true)
 assert.match(describeBrowserFetchFailure(error,'https://media.example.test/list.json','https://vela.example.test'),/可能是跨域策略/)
 assert.match(describeBrowserFetchFailure(error,'https://vela.example.test/list.json','https://vela.example.test'),/网络请求异常|网络/)
})
test('cross-origin media errors explain browser and native verification boundaries',()=>{
 const message=describeBrowserPlaybackFailure({url:'https://media.example.test/video.m3u8',origin:'https://vela.example.test',status:0,details:'manifestLoadError'})
 assert.match(message,/不能据此判定源已失效/)
 assert.match(message,/原生端直连需在目标设备单独验证/)
 assert.match(describeBrowserPlaybackFailure({error:{code:2},url:'https://media.example.test/video.m3u8',origin:'https://vela.example.test'}),/不能据此判定源已失效/)
})
test('autoplay permission errors are not labelled as network failures',()=>{
 assert.match(describeBrowserPlaybackFailure({error:{name:'NotAllowedError'},url:'https://media.example.test/a.m3u8',origin:'https://vela.example.test'}),/手动确认播放/)
})
