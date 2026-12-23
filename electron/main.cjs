const { app, BrowserWindow, shell, ipcMain } = require('electron')
const path = require('node:path')
const http = require('node:http')
const crypto = require('node:crypto')
const os = require('node:os')
const QRCode = require('qrcode')

const allowedExternalProtocols = new Set(['https:', 'http:'])
const lanSessions = new Map()
const LAN_SESSION_MS = 5 * 60 * 1000
const LAN_MAX_BODY = 5 * 1024 * 1024

function isPrivateAddress(value) {
  const ip = String(value || '').replace(/^::ffff:/, '')
  return ip === '::1' || ip === '127.0.0.1' || /^10\./.test(ip) ||
    /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^169\.254\./.test(ip)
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
function openWindow() {
  const window = new BrowserWindow({
    width:1440,height:900,minWidth:960,minHeight:600,show:false,autoHideMenuBar:true,backgroundColor:'#080d16',title:'VELA',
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
  window.on('closed',()=>stopLanSession(window.id))
  window.loadFile(path.join(__dirname,'..','dist','index.html'))
}
app.whenReady().then(()=>{
  openWindow()
  app.on('activate',()=>{if(BrowserWindow.getAllWindows().length===0)openWindow()})
})
app.on('window-all-closed',()=>{
  for(const id of lanSessions.keys()) stopLanSession(id)
  if(process.platform!=='darwin') app.quit()
})
