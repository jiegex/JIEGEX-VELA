const { app, BrowserWindow, shell, ipcMain, safeStorage } = require('electron')
const { createExternalProxyServer } = require('./external-proxy.cjs')
let externalProxy = null
let externalProxyOrigin = ''
const path = require('node:path')
const fs = require('node:fs/promises')
const http = require('node:http')
const https = require('node:https')
const dns = require('node:dns').promises
const net = require('node:net')
const crypto = require('node:crypto')
const os = require('node:os')
const QRCode = require('qrcode')

const allowedExternalProtocols = new Set(['https:', 'http:'])
const lanSessions = new Map()
const webDavSessions = new Map()
const webDavStreams = new Map()
let webDavProxyServer = null
let webDavProxyPort = null
const LAN_SESSION_MS = 5 * 60 * 1000
const LAN_MAX_BODY = 5 * 1024 * 1024

function assertWindowsDpapiAvailable() {
  if (process.platform !== 'win32') throw new Error('NAS 凭据持久化仅在 Windows 当前用户 DPAPI 下启用')
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows DPAPI 安全存储当前不可用')
  if (typeof safeStorage.getSelectedStorageBackend === 'function' && safeStorage.getSelectedStorageBackend() !== 'dpapi') throw new Error('当前 Electron 安全后端不是 Windows DPAPI，已拒绝保存凭据')
}
function nasCredentialKey(url) {
  const port = url.port || (url.protocol === 'https:' ? '443' : '80')
  const normalized = url.protocol.toLowerCase() + '//' + url.hostname.toLowerCase() + ':' + port + url.pathname.replace(/\/+$/,'')
  return crypto.createHash('sha256').update(normalized).digest('hex')
}
function nasCredentialFile() {
  return path.join(app.getPath('userData'),'nas-credentials.dpapi.json')
}
async function readNasCredentialEntries() {
  try {
    const parsed = JSON.parse(await fs.readFile(nasCredentialFile(),'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch (error) {
    if (error && error.code === 'ENOENT') return {}
    throw new Error('无法读取本机 NAS 授权存储')
  }
}
async function writeNasCredentialEntries(entries) {
  const file = nasCredentialFile()
  const temp = file + '.tmp'
  await fs.writeFile(temp,JSON.stringify(entries),'utf8')
  await fs.rename(temp,file)
}
async function validatedNasCredentialKey(value) {
  const url = await assertLanUrl(String(value || '').trim())
  return {url,key:nasCredentialKey(url)}
}


function isPrivateAddress(value) {
  const ip = String(value || '').replace(/^\[|\]$/g, '').split('%')[0].toLowerCase()
  if (ip.startsWith('::ffff:')) return isPrivateAddress(ip.slice(7))
  if (net.isIP(ip) === 4) {
    const [a,b] = ip.split('.').map(Number)
    return a === 10 || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 169 && b === 254) || a === 127
  }
  if (net.isIP(ip) === 6) {
    return ip === '::1' || /^[fcfd]/.test(ip) || /^fe[89ab][0-9a-f]:/.test(ip)
  }
  return false
}
async function resolveLanAddresses(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').split('%')[0]
  const family = net.isIP(host)
  const addresses = family ? [{address:host,family}] : await dns.lookup(host,{all:true,verbatim:true})
  if (!addresses.length || addresses.some(item => !isPrivateAddress(item.address))) {
    throw new Error('NAS 主机解析结果包含非局域网地址，已阻止连接')
  }
  return addresses
}
async function assertLanUrl(value) {
  const url = value instanceof URL ? value : new URL(value)
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('WebDAV 仅允许不含内嵌凭据的 HTTP(S) 局域网地址')
  }
  await resolveLanAddresses(url.hostname)
  return url
}
function assertWebDavPath(session, url) {
  if (url.origin !== session.rootOrigin) throw new Error('WebDAV 跳转或目录目标跨越了原始 NAS 主机/端口，已拒绝')
  const rootPath = session.rootPath.endsWith('/') ? session.rootPath : session.rootPath + '/'
  if (url.pathname !== session.rootPath.replace(/\/$/,'') && !url.pathname.startsWith(rootPath)) {
    throw new Error('WebDAV 目标超出已授权的挂载目录')
  }
}
async function requestWebDav(session, value, method, headers = {}, body = null) {
  let current = await assertLanUrl(value)
  let currentMethod = method
  let currentBody = body
  for (let redirects = 0; redirects <= 5; redirects++) {
    assertWebDavPath(session,current)
    const addresses = await resolveLanAddresses(current.hostname)
    const requestHeaders = {...headers}
    if (current.origin === session.rootOrigin) {
      requestHeaders.Authorization = 'Basic ' + Buffer.from(session.username + ':' + session.password,'utf8').toString('base64')
    } else {
      delete requestHeaders.Authorization
      delete requestHeaders.authorization
    }
    const transport = current.protocol === 'https:' ? https : http
    const response = await new Promise((resolve,reject) => {
      const request = transport.request(current,{
        method:currentMethod,
        headers:requestHeaders,
        lookup:(_hostname,options,callback) => {
          if (options && options.all) callback(null,addresses)
          else callback(null,addresses[0].address,addresses[0].family)
        }
      },resolve)
      request.setTimeout(20000,()=>request.destroy(new Error('NAS 请求超时')))
      request.once('error',reject)
      if (currentBody) request.write(currentBody)
      request.end()
    })
    if ([301,302,303,307,308].includes(response.statusCode)) {
      const location = response.headers.location
      response.resume()
      if (!location) throw new Error('NAS 重定向缺少 Location')
      if (redirects === 5) throw new Error('NAS 重定向超过 5 次，已停止')
      const nextUrl = await assertLanUrl(new URL(location,current))
      assertWebDavPath(session,nextUrl)
      if (response.statusCode === 303) { currentMethod = 'GET'; currentBody = null }
      current = nextUrl
      continue
    }
    return {response,finalUrl:current.href}
  }
  throw new Error('NAS 重定向处理失败')
}
async function readWebDavXml(response) {
  const chunks = []
  let size = 0
  for await (const chunk of response) {
    size += chunk.length
    if (size > 5 * 1024 * 1024) throw new Error('WebDAV 目录响应超过 5 MiB 限制')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}
function getWebDavSession(event,token) {
  const owner = BrowserWindow.fromWebContents(event.sender)
  const session = webDavSessions.get(String(token || ''))
  if (!owner || !session || session.ownerWindowId !== owner.id) throw new Error('WebDAV 本机连接已失效，请重新连接')
  return session
}
function stopWebDavSessionsForWindow(windowId) {
  for (const [token,session] of webDavSessions) {
    if (session.ownerWindowId !== windowId) continue
    webDavSessions.delete(token)
    for (const [streamId,stream] of webDavStreams) if (stream.sessionToken === token) webDavStreams.delete(streamId)
  }
}
async function ensureWebDavProxy() {
  if (webDavProxyServer && webDavProxyPort) return webDavProxyPort
  webDavProxyServer = http.createServer(async (request,response) => {
    response.setHeader('Access-Control-Allow-Origin','*')
    response.setHeader('Access-Control-Allow-Methods','GET,HEAD,OPTIONS')
    response.setHeader('Access-Control-Allow-Headers','Range,If-Range,If-Modified-Since,If-None-Match')
    response.setHeader('Access-Control-Expose-Headers','Accept-Ranges,Content-Length,Content-Range,Content-Type,ETag,Last-Modified')
    response.setHeader('Cache-Control','no-store')
    if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return }
    if (!['GET','HEAD'].includes(request.method)) { response.writeHead(405); response.end(); return }
    if (!isPrivateAddress(request.socket.remoteAddress)) { response.writeHead(403); response.end('Loopback only'); return }
    try {
      const localUrl = new URL(request.url,'http://127.0.0.1')
      const match = localUrl.pathname.match(/^\/media\/([A-Za-z0-9_-]+)\/(.*)$/)
      if (!match) { response.writeHead(404); response.end('Not found'); return }
      const stream = webDavStreams.get(match[1])
      const session = stream && webDavSessions.get(stream.sessionToken)
      if (!stream || !session) { response.writeHead(410); response.end('Playback session expired'); return }
      const suffix = decodeURIComponent(match[2] || '')
      const remote = suffix ? new URL(suffix,stream.remoteUrl) : new URL(stream.remoteUrl)
      if (localUrl.search) remote.search = localUrl.search
      else if (!remote.search) remote.search = new URL(stream.remoteUrl).search
      assertWebDavPath(session,remote)
      const forwarded = {}
      for (const name of ['range','if-range','if-modified-since','if-none-match']) {
        if (request.headers[name]) forwarded[name] = request.headers[name]
      }
      const upstream = await requestWebDav(session,remote.href,request.method,forwarded)
      const source = upstream.response
      response.statusCode = source.statusCode || 502
      for (const name of ['content-type','content-length','content-range','accept-ranges','etag','last-modified']) {
        if (source.headers[name]) response.setHeader(name,source.headers[name])
      }
      response.once('close',()=>source.destroy())
      source.once('error',error=>{ if (!response.headersSent) response.writeHead(502); response.destroy(error) })
      source.pipe(response)
    } catch (error) {
      if (!response.headersSent) response.writeHead(502,{'Content-Type':'text/plain; charset=utf-8'})
      response.end(error.message || 'WebDAV proxy failed')
    }
  })
  await new Promise((resolve,reject)=>{
    webDavProxyServer.once('error',reject)
    webDavProxyServer.listen(0,'127.0.0.1',resolve)
  })
  webDavProxyPort = webDavProxyServer.address().port
  return webDavProxyPort
}
function localIpv4() {
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal && isPrivateAddress(entry.address)) return entry.address
    }
  }
  throw new Error('未找到局域网 IPv4 地址，请确认设备已连接 Wi-Fi 或网线')
}
function stopLanSession(windowId) {
  const session = lanSessions.get(windowId)
  if (!session) return
  clearTimeout(session.expiry)
  session.server.close()
  lanSessions.delete(windowId)
}
function lanReceivePage(token) {
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>VELA 本机传源</title>' +
  '<style>*{box-sizing:border-box}body{margin:0;padding:24px 16px 40px;background:linear-gradient(145deg,#f4faf9,#e4f0f2);color:#19384b;font:15px system-ui,sans-serif}.wrap{max-width:520px;margin:auto}.card{margin-top:18px;padding:22px;border:1px solid #a8c7ce;border-radius:18px;background:#ffffffd9;box-shadow:0 14px 42px #315c6a18}h1{font-size:24px;margin:8px 0}p{color:#587687;line-height:1.6}.brand{font-size:11px;letter-spacing:3px;color:#478a99;font-weight:700}label{display:block;margin:15px 0 6px;font-size:13px;color:#456574}input,button{width:100%;padding:13px;border-radius:10px;font:inherit}input{border:1px solid #b4cbd0;background:#fff;color:#19384b}button{margin-top:18px;border:0;background:linear-gradient(120deg,#438b9b,#6aaab3);color:white;font-weight:700}.hint{font-size:12px}.status{margin-top:14px;padding:12px;border-radius:10px;background:#e6f3f1;color:#326b68;display:none;overflow-wrap:anywhere}</style>' +
  '<main class="wrap"><div class="brand">VELA · LOCAL LAN ONLY</div><h1>手机传源到 VELA</h1><p>请确认手机与 VELA 设备连接同一局域网。提交的源配置仅发送到当前设备，不经过公网中转或云盘。</p><section class="card"><form id="form"><label>源地址（CMS / M3U / Xtream / UZ）</label><input name="url" type="url" maxlength="4096" placeholder="https://example.com/api.php/provide/vod/"><label>或选择配置文件（JSON / M3U / TXT / JS）</label><input name="file" type="file" accept=".json,.m3u,.m3u8,.txt,.js"><button type="submit">发送到当前设备</button></form><div class="status" id="status" role="status"></div></section><p class="hint">此二维码仅在本机临时开启，5 分钟自动失效，成功提交一次后立即关闭。请勿转发二维码。</p></main>' +
  '<script>document.getElementById("form").addEventListener("submit",async e=>{e.preventDefault();const form=e.currentTarget,button=form.querySelector("button"),status=document.getElementById("status"),file=form.elements.file.files[0],url=form.elements.url.value.trim();if(!url&&!file){status.style.display="block";status.textContent="请填写源地址或选择配置文件。";return}button.disabled=true;status.style.display="block";status.textContent="正在发送到本机…";try{const content=file?await file.text():"";const response=await fetch("/' + token + '/submit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url,content,filename:file?.name||"",name:file?.name||""})});const result=await response.json();if(!response.ok)throw new Error(result.message||"发送失败");status.textContent="已发送。请回到 VELA 确认来源已自动识别。"}catch(error){status.textContent=error.message;button.disabled=false}})</script></html>'
}
ipcMain.handle('vela:start-lan-source-transfer', async event => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window || window.isDestroyed()) throw new Error('VELA 窗口不可用')
  const windowId = window.id
  const ip = localIpv4()
  stopLanSession(windowId)
  const token = crypto.randomBytes(24).toString('base64url')
  let session
  const server = http.createServer((req, res) => {
    if (!isPrivateAddress(req.socket.remoteAddress)) { res.writeHead(403); res.end('LAN only'); return }
    const url = new URL(req.url, 'http://127.0.0.1')
    if (Date.now() > session.expiresAt) { res.writeHead(410); res.end('Expired'); stopLanSession(windowId); return }
    if (req.method === 'GET' && url.pathname === '/' + token + '/') {
      res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"})
      res.end(lanReceivePage(token)); return
    }
    if (req.method !== 'POST' || url.pathname !== '/' + token + '/submit') { res.writeHead(404); res.end('Not found'); return }
    let body = ''
    req.on('data', chunk => {
      body += chunk
      if (Buffer.byteLength(body) > LAN_MAX_BODY) { res.writeHead(413); res.end('Too large'); req.destroy() }
    })
    req.on('end', () => {
      if (session.submitted) { res.writeHead(409); res.end('Already submitted'); return }
      try {
        const payload = JSON.parse(body)
        if (!payload || typeof payload !== 'object' || (!String(payload.url || '').trim() && !String(payload.content || '').trim())) throw new Error('缺少源地址或文件内容')
        if (String(payload.url || '').length > 4096 || String(payload.content || '').length > LAN_MAX_BODY || String(payload.filename || '').length > 160) throw new Error('提交内容超出限制')
        if (payload.url) {
          const parsed = new URL(payload.url)
          if (!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('源地址仅接受不含内嵌凭据的 HTTP(S) 地址')
        }
        session.submitted = true
        res.writeHead(202, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
        res.end(JSON.stringify({ok:true}))
        window.webContents.send('vela:lan-source-imported', {url:String(payload.url||''),content:String(payload.content||''),filename:String(payload.filename||''),name:String(payload.name||'')})
        setTimeout(() => stopLanSession(windowId), 250)
      } catch (error) {
        res.writeHead(400, {'Content-Type':'application/json; charset=utf-8'})
        res.end(JSON.stringify({message:error.message || '提交格式无效'}))
      }
    })
  })
  session = {server, expiresAt:Date.now()+LAN_SESSION_MS, submitted:false, expiry:null}
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'0.0.0.0',resolve)})
  session.expiry = setTimeout(()=>stopLanSession(windowId),LAN_SESSION_MS)
  lanSessions.set(windowId,session)
  const address = 'http://' + ip + ':' + server.address().port + '/' + token + '/'
  try {
    const qrDataUrl = await QRCode.toDataURL(address,{width:300,margin:1,errorCorrectionLevel:'M'})
    return {address,qrDataUrl,expiresInMs:LAN_SESSION_MS}
  } catch (error) { stopLanSession(windowId); throw error }
})
ipcMain.handle('vela:stop-lan-source-transfer', event => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (window) stopLanSession(window.id)
  return true
})
ipcMain.handle('vela:webdav-credential-load', async (event,payload = {}) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  if (!owner || owner.isDestroyed()) throw new Error('VELA 窗口不可用')
  assertWindowsDpapiAvailable()
  const {key} = await validatedNasCredentialKey(payload.url)
  const entries = await readNasCredentialEntries()
  const encrypted = entries[key]
  if (typeof encrypted !== 'string' || !encrypted) return {found:false,invalidated:false}
  try {
    const value = JSON.parse(safeStorage.decryptString(Buffer.from(encrypted,'base64')))
    if (typeof value.username !== 'string' || typeof value.password !== 'string') throw new Error('凭据格式无效')
    return {found:true,username:value.username,password:value.password}
  } catch {
    delete entries[key]
    await writeNasCredentialEntries(entries)
    return {found:false,invalidated:true}
  }
})
ipcMain.handle('vela:webdav-credential-save', async (event,payload = {}) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  if (!owner || owner.isDestroyed()) throw new Error('VELA 窗口不可用')
  assertWindowsDpapiAvailable()
  const {key} = await validatedNasCredentialKey(payload.url)
  const entries = await readNasCredentialEntries()
  if (payload.remember === true) {
    const value = JSON.stringify({username:String(payload.username || ''),password:String(payload.password || '')})
    entries[key] = safeStorage.encryptString(value).toString('base64')
    await writeNasCredentialEntries(entries)
    return {saved:true}
  }
  delete entries[key]
  await writeNasCredentialEntries(entries)
  return {saved:false}
})
ipcMain.handle('vela:webdav-credential-clear', async (event,payload = {}) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  if (!owner || owner.isDestroyed()) throw new Error('VELA 窗口不可用')
  assertWindowsDpapiAvailable()
  const {key} = await validatedNasCredentialKey(payload.url)
  const entries = await readNasCredentialEntries()
  const existed = Object.prototype.hasOwnProperty.call(entries,key)
  delete entries[key]
  await writeNasCredentialEntries(entries)
  return {cleared:existed}
})
ipcMain.handle('vela:webdav-connect', async (event,payload = {}) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  if (!owner || owner.isDestroyed()) throw new Error('VELA 窗口不可用')
  const url = await assertLanUrl(String(payload.url || '').trim())
  const username = String(payload.username || '')
  const password = String(payload.password || '')
  const provisional = {ownerWindowId:owner.id,rootOrigin:url.origin,rootPath:url.pathname,username,password}
  const xmlBody = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>'
  const result = await requestWebDav(provisional,url.href,'PROPFIND',{Depth:'1','Content-Type':'application/xml; charset=utf-8',Accept:'application/xml'},xmlBody)
  if (![200,207].includes(result.response.statusCode)) {
    result.response.resume()
    throw new Error('WebDAV HTTP '+result.response.statusCode)
  }
  const xml = await readWebDavXml(result.response)
  const finalUrl = new URL(result.finalUrl)
  provisional.rootOrigin = finalUrl.origin
  provisional.rootPath = finalUrl.pathname
  provisional.rootUrl = finalUrl.href
  provisional.token = crypto.randomBytes(24).toString('base64url')
  webDavSessions.set(provisional.token,provisional)
  return {token:provisional.token,url:provisional.rootUrl,xml}
})
ipcMain.handle('vela:webdav-list', async (event,payload = {}) => {
  const session = getWebDavSession(event,payload.token)
  const target = await assertLanUrl(String(payload.url || session.rootUrl))
  assertWebDavPath(session,target)
  const xmlBody = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/></d:prop></d:propfind>'
  const result = await requestWebDav(session,target.href,'PROPFIND',{Depth:'1','Content-Type':'application/xml; charset=utf-8',Accept:'application/xml'},xmlBody)
  if (![200,207].includes(result.response.statusCode)) {
    result.response.resume()
    throw new Error('WebDAV HTTP '+result.response.statusCode)
  }
  return {url:result.finalUrl,xml:await readWebDavXml(result.response)}
})
ipcMain.handle('vela:webdav-play', async (event,payload = {}) => {
  const session = getWebDavSession(event,payload.token)
  const target = await assertLanUrl(String(payload.url || ''))
  assertWebDavPath(session,target)
  const streamId = crypto.randomBytes(18).toString('base64url')
  webDavStreams.set(streamId,{sessionToken:session.token,remoteUrl:target.href})
  const port = await ensureWebDavProxy()
  const filename = target.pathname.split('/').pop() || 'media'
  return {url:'http://127.0.0.1:'+port+'/media/'+streamId+'/'+filename+target.search}
})
ipcMain.handle('vela:webdav-close', (event,payload = {}) => {
  const session = getWebDavSession(event,payload.token)
  webDavSessions.delete(session.token)
  for (const [streamId,stream] of webDavStreams) if (stream.sessionToken === session.token) webDavStreams.delete(streamId)
  return true
})
ipcMain.handle('vela:youtube-public-search', async (event, payload = {}) => {
  const owner = BrowserWindow.fromWebContents(event.sender)
  if (!owner || owner.isDestroyed()) throw new Error('VELA 窗口不可用')
  const params = new URLSearchParams()
  const query = String(payload.q || '').trim().slice(0,160)
  const category = String(payload.category || '').trim()
  const pageToken = String(payload.pageToken || '').trim().slice(0,2048)
  if (query) params.set('q',query)
  else params.set('category',/^(popular|classic|documentary|music)$/.test(category)?category:'popular')
  if (pageToken) params.set('pageToken',pageToken)
  const controller = new AbortController(), timeout = setTimeout(()=>controller.abort(),12000)
  try {
    const response = await fetch('https://velatv.jiegex.workers.dev/youtube/public/search?'+params.toString(),{headers:{Accept:'application/json'},redirect:'error',signal:controller.signal})
    const body = await response.text()
    if (Buffer.byteLength(body,'utf8') > 3*1024*1024) throw new Error('公开视频目录响应超过 3 MiB 限制')
    let data;try{data=JSON.parse(body)}catch{throw new Error('公开视频目录返回格式暂不可用')}
    return {status:response.status,ok:response.ok,data}
  } catch(error) {
    if(error.name==='AbortError')throw new Error('连接公开视频目录超时，请检查网络或使用官方搜索')
    if(error.message.includes('超过 3 MiB')||error.message.includes('格式暂不可用'))throw error
    throw new Error('暂时无法连接公开视频目录，请检查网络或使用官方搜索')
  } finally {clearTimeout(timeout)}
})
ipcMain.handle('vela:enter-playback', event => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window || window.isDestroyed()) return null
  const state = { bounds: window.isFullScreen() ? window.getNormalBounds() : window.getBounds() }
  window.setFullScreen(true)
  return state
})
ipcMain.handle('vela:restore-window', (event, state) => {
  const window = BrowserWindow.fromWebContents(event.sender)
  if (!window || window.isDestroyed() || !state || !state.bounds) return false
  if (window.isFullScreen()) window.setFullScreen(false)
  const bounds = state.bounds
  if ([bounds.x,bounds.y,bounds.width,bounds.height].every(Number.isFinite)) window.setBounds({ x:bounds.x, y:bounds.y, width:Math.max(960,bounds.width), height:Math.max(600,bounds.height) })
  return true
})
ipcMain.on('vela:external-proxy-origin', event => { event.returnValue = externalProxyOrigin })
ipcMain.handle('vela:external-proxy-allowlist',(event,urls)=>{
  const owner=BrowserWindow.fromWebContents(event.sender)
  if(!owner||owner.isDestroyed()||!externalProxy)throw new Error('本机外部源代理当前不可用')
  return externalProxy.setAllowedSourceUrls(urls)
})
ipcMain.handle('vela:external-proxy-record-failure',(event,reason)=>{
  const owner=BrowserWindow.fromWebContents(event.sender)
  if(!owner||owner.isDestroyed()||!externalProxy)throw new Error('本机外部源代理当前不可用')
  return externalProxy.recordFailure(reason)
})
function openWindow() {
  const window = new BrowserWindow({
    width:1440,height:900,minWidth:960,minHeight:600,show:false,autoHideMenuBar:true,backgroundColor:'#080d16',title:'VELA',icon:path.join(__dirname,'..','build','icon.ico'),
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}
  })
  window.once('ready-to-show',()=>window.show())
  window.webContents.setWindowOpenHandler(({url})=>{
    try { const parsed=new URL(url); if(allowedExternalProtocols.has(parsed.protocol)) shell.openExternal(parsed.href) } catch {}
    return {action:'deny'}
  })
  window.webContents.on('will-navigate',(event,url)=>{
    if(url.startsWith('file:')) return
    event.preventDefault()
    try { const parsed=new URL(url); if(allowedExternalProtocols.has(parsed.protocol)) shell.openExternal(parsed.href) } catch {}
  })
  window.on('closed',()=>{stopLanSession(window.id);stopWebDavSessionsForWindow(window.id)})
  window.loadFile(path.join(__dirname,'..','dist','index.html'))
}
app.whenReady().then(async()=>{
  externalProxy = createExternalProxyServer({trustedImageHosts:['https://live.fanmingming.com']})
  externalProxyOrigin = await externalProxy.listen()
  openWindow()
  app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)openWindow()})
})
app.on('window-all-closed',()=>{
  for(const id of lanSessions.keys()) stopLanSession(id)
  webDavSessions.clear();webDavStreams.clear()
  if(webDavProxyServer){webDavProxyServer.close();webDavProxyServer=null;webDavProxyPort=null}
  if(externalProxy){void externalProxy.close();externalProxy=null;externalProxyOrigin=''}
  if(process.platform!=='darwin') app.quit()
})
