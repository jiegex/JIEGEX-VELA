import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveChannelLogo } from './channel-logo-map.js'
test('event football and basketball names resolve to local packaged PNG icons',()=>{
 assert.match(resolveChannelLogo('足球赛事'),/icons\/sport-football\.png$/)
 assert.match(resolveChannelLogo('英超直播'),/icons\/sport-football\.png$/)
 assert.match(resolveChannelLogo('NBA赛事'),/icons\/sport-basketball\.png$/)
 assert.match(resolveChannelLogo('CBA篮球'),/icons\/sport-basketball\.png$/)
})
