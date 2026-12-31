import test from 'node:test'
import assert from 'node:assert/strict'
import { sortLiveChannels, liveGroupOrder, cleanLiveDisplayName, classifyLiveM3uDiscard } from './live-channel-order.mjs'
const rows=names=>names.map(name=>({name}))
test('five live groups stay in approved order',()=>assert.deepEqual(liveGroupOrder(),['央视频道','卫视频道','国际频道','体育频道','赛事']))
test('satellite first five fixed and tail preserves input order',()=>assert.deepEqual(sortLiveChannels(rows(['河南梨园','湖南卫视','河南都市','北京卫视','河南卫视','浙江卫视','东方卫视','江苏卫视']),'卫视频道').map(x=>x.name),['北京卫视','东方卫视','湖南卫视','浙江卫视','河南卫视','河南梨园','河南都市','江苏卫视']))
test('Phoenix News and Chinese stay separate and prioritized',()=>assert.deepEqual(sortLiveChannels(rows(['翡翠台北美版','凤凰中文','凤凰资讯','翡翠台','凤凰卫视']),'国际频道').slice(0,2).map(x=>x.name),['凤凰资讯','凤凰中文']))
test('first event entries are real football and basketball channels; remaining rows keep upstream priority',()=>{
 const ordered=sortLiveChannels(rows(['网球赛事','NBA赛事','足球赛事','CBA篮球','英超足球','田径赛事']),'赛事').map(x=>x.name)
 assert.deepEqual(ordered,['足球赛事','NBA赛事','网球赛事','CBA篮球','英超足球','田径赛事'])
 assert.notEqual(ordered[0],'足球')
 assert.notEqual(ordered[1],'篮球')
})
test('official international channel suffixes are retained',()=>{
 for(const name of ['翡翠台','翡翠台北美版','明珠台','TVB星河台','香港31台','香港32台','TVB娱乐新闻台','无线新闻台','TVBS新闻台']) assert.equal(cleanLiveDisplayName(name,'international'),name)
})
test('international suffixes and parenthetical notes are cleaned only for international category',()=>{
 assert.equal(cleanLiveDisplayName('凤凰卫视台 HD（高清）','international'),'凤凰卫视')
 assert.equal(cleanLiveDisplayName('凤凰卫视台','international'),'凤凰卫视')
 assert.equal(cleanLiveDisplayName('凤凰资讯 4K 备用','international'),'凤凰资讯')
 assert.equal(cleanLiveDisplayName('凤凰卫视资讯台 HD','international'),'凤凰资讯')
 assert.equal(cleanLiveDisplayName('凤凰卫视中文台 4K','international'),'凤凰中文')
 assert.equal(cleanLiveDisplayName('凤凰资讯台 HD','international'),'凤凰资讯')
 assert.equal(cleanLiveDisplayName('凤凰中文台 4K','international'),'凤凰中文')
 assert.equal(cleanLiveDisplayName('河南卫视台 HD','satellite'),'河南卫视台 HD')
})
test('M3U unsafe rows have deterministic discard buckets',()=>{
 assert.equal(classifyLiveM3uDiscard({groupTitle:'更新时间 2026-12-30',url:'https://x.example/a.m3u8'}),'updated_group')
 assert.equal(classifyLiveM3uDiscard({groupTitle:'影视',url:'https://x.example/live?mac=aa'}),'private_path')
 assert.equal(classifyLiveM3uDiscard({groupTitle:'影视',url:'https://x.example/vip/abc.m3u8'}),'private_path')
 assert.equal(classifyLiveM3uDiscard({groupTitle:'影视',url:'https://x.example/go.php'}),'dynamic_php')
 assert.equal(classifyLiveM3uDiscard({groupTitle:'影视',url:'https://x.example/go.php/redirect/42'}),'dynamic_php')
 assert.equal(classifyLiveM3uDiscard({groupTitle:'影视',url:'https://x.example/watch?redirect=https%3A%2F%2Fevil.example'}),'dynamic_redirect')
 assert.equal(classifyLiveM3uDiscard({groupTitle:'影视',url:'https://x.example/live/mac=aa/stream.m3u8'}),'private_path')
 assert.equal(classifyLiveM3uDiscard({groupTitle:'影视',url:'https://x.example/live.m3u8'}),null)
})

test('CCTV and satellite labels pass through unchanged while ordering uses a comparison key',()=>{
 const satellites=rows(['江苏卫视','湖南卫视 HD','北京卫视（高清）','东方卫视 4K','河南卫视'])
 assert.deepEqual(sortLiveChannels(satellites,'卫视频道').map(row=>row.name),['北京卫视（高清）','东方卫视 4K','湖南卫视 HD','河南卫视','江苏卫视'])
 assert.equal(cleanLiveDisplayName('湖南卫视 HD','satellite'),'湖南卫视 HD')
 const cctv=rows(['CCTV-2 HD','CCTV-1 高清','CCTV-5+ 4K'])
 assert.deepEqual(sortLiveChannels(cctv,'央视频道').map(row=>row.name),['CCTV-1 高清','CCTV-2 HD','CCTV-5+ 4K'])
 assert.equal(cleanLiveDisplayName('CCTV-1 高清','cctv'),'CCTV-1 高清')
})

test('Jade Channel North America parenthetical alias remains separate from Jade Channel',()=>{
 assert.equal(cleanLiveDisplayName('翡翠台（北美版） HD','international'),'翡翠台北美版')
 assert.equal(cleanLiveDisplayName('翡翠台 (北美版)','international'),'翡翠台北美版')
 assert.equal(cleanLiveDisplayName('翡翠台 HD','international'),'翡翠台')
})


test('FIFA+ and Serie A count as football when pinning event channels',()=>{
 const events=rows(['NBA TV','FIFA+','CCTV-5','Serie A','beIN Sports'])
 assert.deepEqual(sortLiveChannels(events,'赛事').map(row=>row.name),['FIFA+','NBA TV','CCTV-5','Serie A','beIN Sports'])
})
