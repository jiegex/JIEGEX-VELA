import test from 'node:test'
import assert from 'node:assert/strict'
import { isSportsChannel, sportsCategory, sportsGroups } from './sports-view.js'
test('sports shelf only aggregates real sports channels',()=>{
 assert.equal(isSportsChannel({name:'CCTV-5',originalGroup:'央视频道'}),true)
 assert.equal(isSportsChannel({name:'CCTV-5+',originalGroup:'央视频道'}),true)
 assert.equal(isSportsChannel({name:'英超赛事直播',originalGroup:'赛事'}),true)
 assert.equal(isSportsChannel({name:'NBA赛事直播',originalGroup:'体育频道'}),true)
 assert.equal(isSportsChannel({name:'CCTV-1',originalGroup:'央视频道'}),false)
 assert.equal(isSportsChannel({name:'电影频道',originalGroup:'影视'}),false)
})
test('sports categories are truthful and stable',()=>{
 assert.deepEqual(sportsGroups.map(row=>row[0]),['足球','篮球','其他赛事'])
 assert.equal(sportsCategory({name:'NBA赛事直播',originalGroup:'体育频道'}),'篮球')
 assert.equal(sportsCategory({name:'CCTV-5',originalGroup:'央视频道'}),'其他赛事')
 assert.equal(sportsCategory({name:'英超赛事直播',originalGroup:'赛事'}),'足球')
})
