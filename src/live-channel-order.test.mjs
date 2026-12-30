import test from 'node:test'
import assert from 'node:assert/strict'
import { sortLiveChannels, liveGroupOrder } from './live-channel-order.mjs'
const rows=names=>names.map(name=>({name}))
test('five live groups stay in approved order',()=>assert.deepEqual(liveGroupOrder(),['央视频道','卫视频道','国际频道','体育频道','赛事']))
test('satellite first five are fixed and later stations remain in tail',()=>assert.deepEqual(sortLiveChannels(rows(['河南梨园','湖南卫视','河南都市','北京卫视','河南卫视','浙江卫视','东方卫视','江苏卫视']),'卫视频道').map(x=>x.name),['北京卫视','东方卫视','湖南卫视','浙江卫视','河南卫视','河南梨园','河南都市','江苏卫视']))
test('Phoenix News and Chinese are separate pinned channels',()=>assert.deepEqual(sortLiveChannels(rows(['翡翠台北美版','凤凰中文','凤凰资讯','翡翠台','凤凰卫视']),'国际频道').slice(0,2).map(x=>x.name),['凤凰资讯','凤凰中文']))
test('football and basketball lead the unified event list',()=>assert.deepEqual(sortLiveChannels(rows(['网球赛事','NBA赛事','足球赛事','CBA篮球','英超足球']),'赛事').map(x=>x.name),['足球赛事','英超足球','NBA赛事','CBA篮球','网球赛事']))
test('Hong Kong variants remain distinct and no channel is synthesized',()=>{const input=rows(['凤凰中文','翡翠台','翡翠台北美版','凤凰资讯']);const sorted=sortLiveChannels(input,'国际频道');assert.equal(sorted.length,4);assert.ok(sorted.some(x=>x.name==='翡翠台'));assert.ok(sorted.some(x=>x.name==='翡翠台北美版'))})
