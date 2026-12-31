const test=require('node:test')
const assert=require('node:assert/strict')
const {isBlockedAddress,isAllowedExternalTarget,collectPosterImageHosts,normalizeAllowedHost,createExternalProxyServer}=require('./external-proxy.cjs')
test('packaged channel logo host is a trusted image origin',()=>{
 const proxy=createExternalProxyServer({trustedImageHosts:['https://live.fanmingming.com']})
 assert.equal(proxy.diagnostics().allowedImageHostCount,1)
})
test('renderer telemetry accepts only the fixed proxy failure enum',()=>{
 const proxy=createExternalProxyServer()
 const before=proxy.diagnostics().failures.decode_error
 assert.equal(proxy.recordFailure('decode_error'),true)
 assert.equal(proxy.diagnostics().failures.decode_error,before+1)
 assert.equal(proxy.recordFailure('arbitrary'),false)
})
test('blocks private, loopback, link-local, reserved and IPv4-mapped IPv6',()=>{
 for(const ip of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.1.1','169.254.1.1','100.64.0.1','224.0.0.1','0.0.0.0','::1','fc00::1','fe80::1','ff02::1','::ffff:192.168.1.1','::ffff:127.0.0.1','2001:1::1','2001:db8::1','2002::1'])assert.equal(isBlockedAddress(ip),true,ip)
})
test('allows representative globally routable IPv4 and IPv6',()=>{
 for(const ip of ['1.1.1.1','8.8.8.8','203.0.114.1','2606:4700:4700::1111','2001:4860:4860::8888'])assert.equal(isBlockedAddress(ip),false,ip)
})

test('proxy source allowlist is exact and rejects unconfigured or lookalike hosts',()=>{
 const sources=new Set(['api.example.test'])
 const images=new Set(['api.example.test','img.example-cdn.test'])
 assert.equal(isAllowedExternalTarget('https://api.example.test/api/vod','json',sources,images),true)
 assert.equal(isAllowedExternalTarget('https://unconfigured.example.test/api/vod','json',sources,images),false)
 assert.equal(isAllowedExternalTarget('https://api.example.test.attacker.test/api/vod','json',sources,images),false)
 assert.equal(isAllowedExternalTarget('https://api.example.test/api/vod','image',sources,images),true)
 assert.equal(isAllowedExternalTarget('https://img.example-cdn.test/poster.jpg','image',sources,images),true)
 assert.equal(isAllowedExternalTarget('https://untrusted.example.test/poster.jpg','image',sources,images),false)
 assert.equal(isAllowedExternalTarget('https://user:pass@api.example.test/api/vod','json',sources,images),false)
 assert.equal(isAllowedExternalTarget('file:///etc/passwd','image',sources,images),false)
})
test('only poster fields from an allowed source response register image CDN hosts',()=>{
 const body=JSON.stringify({list:[{vod_pic:'https://img.example-cdn.test/a.jpg',vod_pic_slide:'//img2.example-cdn.test/b.jpg',vod_play_url:'https://media.example.test/a.m3u8'}]})
 assert.deepEqual([...collectPosterImageHosts(body,'https://api.example.test/api/vod')].sort(),['img.example-cdn.test','img2.example-cdn.test'])
})
test('M3U tvg-logo image hosts are discovered without trusting media URLs',()=>{
 const body='#EXTM3U\n#EXTINF:-1 tvg-logo="https://logos.example-cdn.test/a.png",CCTV-1\nhttps://media.example.test/live.m3u8'
 assert.deepEqual([...collectPosterImageHosts(body,'https://playlist.example.test/live.m3u')],['logos.example-cdn.test'])
})
test('allowlist host normalization rejects credentials, fragments and unsupported schemes',()=>{
 assert.equal(normalizeAllowedHost('https://API.Example.test/path'),'api.example.test')
 assert.equal(normalizeAllowedHost('ftp://api.example.test/path'),'')
 assert.equal(normalizeAllowedHost('https://user:pass@api.example.test/path'),'')
 assert.equal(normalizeAllowedHost('https://api.example.test/path#fragment'),'')
})
