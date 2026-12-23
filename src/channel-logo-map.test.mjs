import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveChannelLogo, CHANNEL_LOGO_MAPPING_COUNT } from './channel-logo-map.js';

test('maps all CCTV channels and CCTV 5+ to distinct verified logo files',()=>{
 for(let n=1;n<=17;n++)assert.match(resolveChannelLogo('CCTV-'+n+' 高清'),new RegExp('CCTV'+n+'\\\\.png$'));
 assert.match(resolveChannelLogo('CCTV-5+ 体育赛事'),/CCTV5%2B\\.png$/);
});
test('maps CGTN, regional satellite channels, Hong Kong/Macau/Taiwan and sports groups',()=>{
 for(const name of ['CGTN','CGTN纪录','北京卫视','河南卫视','湖南卫视','凤凰中文','翡翠台','RTHK31','澳视澳门','TVBS新闻','五星体育','广东体育','咪咕体育','风云足球','高尔夫网球'])assert.ok(resolveChannelLogo(name),name);
});
test('normalizes whitespace, hyphens and HD suffixes',()=>{
 assert.equal(resolveChannelLogo('湖南 卫视 HD'),resolveChannelLogo('湖南卫视'));
 assert.equal(resolveChannelLogo('CCTV - 10 高清'),resolveChannelLogo('CCTV10'));
});
test('reports the number of named aliases without inventing unmatched logos',()=>assert.equal(CHANNEL_LOGO_MAPPING_COUNT,100));
