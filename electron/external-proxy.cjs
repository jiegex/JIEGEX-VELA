const http = require('node:http')
const https = require('node:https')
const dns = require('node:dns').promises
const net = require('node:net')

const failures = Object.fromEntries(['ssrf_blocked','timeout','http_4xx','http_5xx','bad_mime','too_large','decode_error'].map(key=>[key,0]))
const FAILURE_REASONS = new Set(Object.keys(failures))
const statuses = {}
const statusesByKind = {json:{},image:{}}
const JSON_LIMIT = 5 * 1024 * 1024
const IMAGE_LIMIT = 4 * 1024 * 1024
const JSON_TIMEOUT = 12000
const IMAGE_TIMEOUT = 10000

const POSTER_FIELDS = new Set(['vod_pic','vod_pic_slide','vod_pic_thumb','pic','poster','cover','thumb','image','logo','tvg-logo','vod_actor_pic','backdrop'])
function normalizeAllowedHost(value) {
  try {
    const raw=String(value||'').trim()
    const url=new URL(raw.includes('://')?raw:'https://'+raw)
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)return ''
    return url.hostname.toLowerCase()
  } catch { return '' }
}
function isAllowedExternalTarget(urlValue,kind,sourceHosts=new Set(),imageHosts=new Set()) {
  try {
    const url=new URL(String(urlValue||''))
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)return false
    const host=url.hostname.toLowerCase()
    if(kind==='json')return sourceHosts.has(host)
    if(kind==='image')return imageHosts.has(host)
    return false
  } catch { return false }
}
function collectPosterImageHosts(payload,responseUrl) {
  const found=new Set()
  const add=value=>{
    if(Array.isArray(value)){value.forEach(add);return}
    if(typeof value!=='string'||!value.trim())return
    try {
      const url=new URL(value.trim(),responseUrl)
      if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password&&!url.hash)found.add(url.hostname.toLowerCase())
    } catch {}
  }
  const walk=value=>{
    if(Array.isArray(value)){value.forEach(walk);return}
    if(!value||typeof value!=='object')return
    for(const [key,child] of Object.entries(value)){
      if(POSTER_FIELDS.has(key.toLowerCase()))add(child)
      else if(child&&typeof child==='object')walk(child)
    }
  }
  if(typeof payload==='string'){
    try { walk(JSON.parse(payload)); return found } catch {}
    for(const match of payload.matchAll(/tvg-logo\s*=\s*["']([^"']+)["']/gi))add(match[1])
    return found
  }
  walk(payload)
  return found
}

function ipv4Number(value) {
  const parts=String(value).split('.')
  if(parts.length!==4||parts.some(part=>!/^\d{1,3}$/.test(part)||Number(part)>255))return null
  return parts.reduce((sum,part)=>(sum<<8n)|BigInt(Number(part)),0n)
}
function ipv6Number(value) {
  let text=String(value).split('%')[0].toLowerCase()
  if(text.includes('.')){
    const last=text.slice(text.lastIndexOf(':')+1),v4=ipv4Number(last)
    if(v4===null)return null
    text=text.slice(0,text.lastIndexOf(':')+1)+((Number(v4>>16n)).toString(16))+':'+(Number(v4&65535n).toString(16))
  }
  const halves=text.split('::')
  if(halves.length>2)return null
  const left=halves[0]?halves[0].split(':'):[]
  const right=halves.length===2&&halves[1]?halves[1].split(':'):[]
  const missing=8-left.length-right.length
  if((halves.length===1&&missing!==0)||(halves.length===2&&missing<1))return null
  const groups=[...left,...Array(missing).fill('0'),...right]
  if(groups.length!==8||groups.some(x=>! /^[0-9a-f]{1,4}$/.test(x)))return null
  return groups.reduce((sum,part)=>(sum<<16n)|BigInt(parseInt(part,16)),0n)
}
function inV6(value,base,prefix){return (value>>(128n-BigInt(prefix)))===(base>>(128n-BigInt(prefix)))}
function isBlockedAddress(address) {
  const family=net.isIP(address)
  if(family===4){
    const n=ipv4Number(address);if(n===null)return true
    const ranges=[
      ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],
      ['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],
      ['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],
      ['203.0.113.0',24],['224.0.0.0',4],['240.0.0.0',4]
    ]
    return ranges.some(([base,prefix])=>{const b=ipv4Number(base);return (n>>(32n-BigInt(prefix)))===(b>>(32n-BigInt(prefix)))})
  }
  if(family===6){
    const n=ipv6Number(address);if(n===null)return true
    if((n>>32n)===65535n)return isBlockedAddress([Number((n>>24n)&255n),Number((n>>16n)&255n),Number((n>>8n)&255n),Number(n&255n)].join('.'))
    const blocked=[['::',128],['::1',128],['fc00::',7],['fe80::',10],['ff00::',8],
      ['64:ff9b::',96],['64:ff9b:1::',48],['100::',64],['2001::',23],['2001::',32],['2001:2::',48],
      ['2001:10::',28],['2001:20::',28],['2001:db8::',32],['2002::',16],['3fff::',20]]
    return !inV6(n,ipv6Number('2000::'),3)||blocked.some(([base,prefix])=>inV6(n,ipv6Number(base),prefix))
  }
  return true
}
function loopback(address) {
  const value=String(address||'').toLowerCase()
  return value==='::1'||value==='127.0.0.1'||value.startsWith('127.')||value==='::ffff:127.0.0.1'
}
function fail(reason){failures[reason]=(failures[reason]||0)+1;const error=new Error(reason);error.reason=reason;throw error}
async function resolvePublic(hostname,timeoutMs) {
  const host=String(hostname||'').replace(/^\[|\]$/g,'').split('%')[0]
  const family=net.isIP(host)
  const task=family?Promise.resolve([{address:host,family}]):dns.lookup(host,{all:true,verbatim:true})
  let timer
  let rows
  try{rows=await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(new Error('DNS timeout'),{code:'ETIMEDOUT'})),Math.min(timeoutMs,3000))})])}
  catch(error){if(error.code==='ETIMEDOUT')fail('timeout');fail('ssrf_blocked')}
  finally{clearTimeout(timer)}
  if(!rows?.length||rows.some(row=>isBlockedAddress(row.address)))fail('ssrf_blocked')
  return rows
}
async function requestExternal(urlValue,kind,sourceHosts,imageHosts,trustPosterHosts) {
  const startedAt=Date.now()
  const image=kind==='image'
  const timeoutMs=image?IMAGE_TIMEOUT:JSON_TIMEOUT,limit=image?IMAGE_LIMIT:JSON_LIMIT
  let url
  try{url=new URL(String(urlValue||''))}catch{fail('ssrf_blocked')}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)fail('ssrf_blocked')
  if(!isAllowedExternalTarget(url.href,kind,sourceHosts,imageHosts))fail('ssrf_blocked')
  const addresses=await resolvePublic(url.hostname,timeoutMs)
  const remainingMs=timeoutMs-(Date.now()-startedAt)
  if(remainingMs<=0)fail('timeout')
  const transport=url.protocol==='https:'?https:http
  return await new Promise((resolve,reject)=>{
    let settled=false,total=0
    const chunks=[]
    const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(overall);error?reject(error):resolve(value)}
    const overall=setTimeout(()=>{request.destroy(new Error('proxy timeout'));const e=new Error('timeout');e.reason='timeout';finish(e)},remainingMs)
    const request=transport.request(url,{method:'GET',agent:false,headers:{Accept:image?'image/*':'application/json, text/plain, */*','User-Agent':'VELA-External-Source-Proxy/1.0'},lookup:(_host,options,callback)=>{if(options?.all)callback(null,addresses);else callback(null,addresses[0].address,addresses[0].family)}},response=>{
      const status=Number(response.statusCode||0);statuses[String(status)]=(statuses[String(status)]||0)+1;const kindStatuses=statusesByKind[kind]||(statusesByKind[kind]={});kindStatuses[String(status)]=(kindStatuses[String(status)]||0)+1
      if(status>=300&&status<400){response.resume();const e=new Error('ssrf_blocked');e.reason='ssrf_blocked';finish(e);return}
      if(status>=500){response.resume();const e=new Error('http_5xx');e.reason='http_5xx';e.status=status;finish(e);return}
      if(status>=400){response.resume();const e=new Error('http_4xx');e.reason='http_4xx';e.status=status;finish(e);return}
      const mime=String(response.headers['content-type']||'').split(';')[0].trim().toLowerCase()
      if(image&&!mime.startsWith('image/')){response.resume();const e=new Error('bad_mime');e.reason='bad_mime';finish(e);return}
      const declared=Number(response.headers['content-length']||0)
      if(declared>limit){response.destroy();const e=new Error('too_large');e.reason='too_large';finish(e);return}
      response.on('data',chunk=>{total+=chunk.length;if(total>limit){response.destroy();const e=new Error('too_large');e.reason='too_large';finish(e)}else chunks.push(chunk)})
      response.on('end',()=>{
        if(settled)return
        const body=Buffer.concat(chunks)
        if(!image){let decoded;try{decoded=new TextDecoder('utf-8',{fatal:true}).decode(body)}catch{const e=new Error('decode_error');e.reason='decode_error';finish(e);return}const trimmed=decoded.trimStart();if(mime.includes('json')||trimmed.startsWith('{')||trimmed.startsWith('[')){try{JSON.parse(decoded)}catch{const e=new Error('decode_error');e.reason='decode_error';finish(e);return}}trustPosterHosts(decoded,url.href)}
        const safeHeaders={};for(const name of ['etag','last-modified','x-vela-worker-version','x-vela-distribution-revision','x-vela-source','x-vela-upstream-revision','x-vela-content-sha256','x-vela-stale'])if(response.headers[name])safeHeaders[name]=response.headers[name]
        finish(null,{status,mime,body,headers:safeHeaders})
      })
      response.on('error',error=>{const e=new Error(error.code==='ETIMEDOUT'?'timeout':'decode_error');e.reason=error.code==='ETIMEDOUT'?'timeout':'decode_error';finish(e)})
    })
    request.on('error',error=>{const reason=error.code==='ETIMEDOUT'||/timeout/i.test(error.message)?'timeout':'decode_error';const e=new Error(reason);e.reason=reason;finish(e)})
    request.end()
  }).catch(error=>{const reason=error.reason||'decode_error';failures[reason]=(failures[reason]||0)+1;throw error})
}
function createExternalProxyServer({allowedSourceUrls=[],trustedImageHosts=[]}={}) {
  let sourceHosts=new Set()
  const trustedHosts=new Set(trustedImageHosts.map(normalizeAllowedHost).filter(Boolean))
  const discoveredImageOwners=new Map()
  let imageHosts=new Set(trustedHosts)
  function setAllowedSourceUrls(urls=[]) {
    if(!Array.isArray(urls)||urls.length>512)throw new Error('外部源白名单格式无效或数量超限')
    sourceHosts=new Set(urls.map(normalizeAllowedHost).filter(Boolean))
    imageHosts=new Set([...trustedHosts,...sourceHosts])
    for(const [host,owners] of discoveredImageOwners){
      for(const owner of [...owners])if(!sourceHosts.has(owner))owners.delete(owner)
      if(owners.size){imageHosts.add(host)}else discoveredImageOwners.delete(host)
    }
    return {sourceHostCount:sourceHosts.size,imageHostCount:imageHosts.size}
  }
  function trustPosterHosts(body,responseUrl) {
    const owner=new URL(responseUrl).hostname.toLowerCase()
    for(const host of collectPosterImageHosts(body,responseUrl)){
      const owners=discoveredImageOwners.get(host)||new Set()
      owners.add(owner)
      discoveredImageOwners.set(host,owners)
      imageHosts.add(host)
    }
  }
  setAllowedSourceUrls(allowedSourceUrls)
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*')
    res.setHeader('Access-Control-Allow-Methods','GET,HEAD,OPTIONS')
    res.setHeader('Access-Control-Allow-Headers','Content-Type')
    res.setHeader('Cache-Control','no-store')
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return}
    if(!loopback(req.socket.remoteAddress)){res.writeHead(403);res.end();return}
    const local=new URL(req.url,'http://127.0.0.1')
    if(local.pathname==='/diagnostics'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({statuses,statusesByKind,failures,allowedSourceHostCount:sourceHosts.size,allowedImageHostCount:imageHosts.size}));return}
    if(local.pathname!=='/proxy'){res.writeHead(404);res.end();return}
    try{
      const kind=local.searchParams.get('kind'),target=local.searchParams.get('url')
      if(!['json','image'].includes(kind)||!target)fail('ssrf_blocked')
      const result=await requestExternal(target,kind,sourceHosts,imageHosts,trustPosterHosts)
      res.writeHead(result.status,{'Content-Type':result.mime,'Content-Length':result.body.length,'X-VELA-Proxy':'1',...result.headers})
      if(req.method==='HEAD')res.end();else res.end(result.body)
    }catch(error){
      const reason=error.reason||'decode_error'
      res.writeHead(Number.isInteger(error.status)?error.status:reason==='too_large'?413:reason==='bad_mime'?415:reason==='timeout'?504:reason==='decode_error'?502:403,{'Content-Type':'application/json'})
      res.end(JSON.stringify({error:reason}))
    }
  })
  return {server,listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>resolve('http://127.0.0.1:'+server.address().port))}),close:()=>new Promise(resolve=>server.close(()=>resolve())),diagnostics:()=>({statuses:{...statuses},statusesByKind:{json:{...statusesByKind.json},image:{...statusesByKind.image}},failures:{...failures},allowedSourceHostCount:sourceHosts.size,allowedImageHostCount:imageHosts.size}),recordFailure:reason=>{if(!FAILURE_REASONS.has(reason))return false;failures[reason]++;return true},setAllowedSourceUrls}
}
module.exports={createExternalProxyServer,isBlockedAddress,normalizeAllowedHost,isAllowedExternalTarget,collectPosterImageHosts}
