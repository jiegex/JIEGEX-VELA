const test=require('node:test')
const assert=require('node:assert/strict')
const {isBlockedAddress}=require('./external-proxy.cjs')
test('blocks private, loopback, link-local, reserved and IPv4-mapped IPv6',()=>{
 for(const ip of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.1.1','169.254.1.1','100.64.0.1','224.0.0.1','0.0.0.0','::1','fc00::1','fe80::1','ff02::1','::ffff:192.168.1.1','::ffff:127.0.0.1','2001:db8::1','2002::1'])assert.equal(isBlockedAddress(ip),true,ip)
})
test('allows representative globally routable IPv4 and IPv6',()=>{
 for(const ip of ['1.1.1.1','8.8.8.8','203.0.114.1','2606:4700:4700::1111','2001:4860:4860::8888'])assert.equal(isBlockedAddress(ip),false,ip)
})
