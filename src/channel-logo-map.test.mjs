import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveChannelLogo } from './channel-logo-map.js'
test('event football and basketball names resolve to local packaged PNG icons',()=>{
 assert.match(resolveChannelLogo('足球赛事'),/icons\/sport-football\.png$/)
 assert.match(resolveChannelLogo('英超直播'),/icons\/sport-football\.png$/)
 assert.match(resolveChannelLogo('NBA赛事'),/icons\/sport-basketball\.png$/)
 assert.match(resolveChannelLogo('CBA篮球'),/icons\/sport-basketball\.png$/)
 assert.match(resolveChannelLogo('香港31台'),/RTHK31\.png$/)
 assert.match(resolveChannelLogo('香港32台'),/RTHK32\.png$/)
 assert.match(resolveChannelLogo('TVBS新闻台'),/TVBS%E6%96%B0%E9%97%BB\.png$/)
})

test('mixed event programmes resolve to local project-specific PNG sport icons',()=>{
 assert.match(resolveChannelLogo('FIFA+','赛事'),/icons\/sport-football\.png$/)
 assert.match(resolveChannelLogo('FIFA+ French','赛事'),/icons\/sport-football\.png$/)
 assert.match(resolveChannelLogo('Radio TV Serie A','赛事'),/icons\/sport-football\.png$/)
 assert.match(resolveChannelLogo('NBA TV Canada','赛事'),/icons\/sport-basketball\.png$/)
 assert.match(resolveChannelLogo('Strongman Champions League','赛事'),/icons\/sport-strength\.png$/)
 assert.match(resolveChannelLogo('TNT Sports Premium Argentina','赛事'),/icons\/sport-multisport\.png$/)
 assert.match(resolveChannelLogo('TNT Sports SD','赛事'),/icons\/sport-multisport\.png$/)
 assert.match(resolveChannelLogo('Unclassified event','赛事'),/icons\/sport-multisport\.png$/)
})
