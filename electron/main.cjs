const { app, BrowserWindow, shell, ipcMain } = require('electron')
const path = require('node:path')

const allowedExternalProtocols = new Set(['https:', 'http:'])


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
  if ([bounds.x,bounds.y,bounds.width,bounds.height].every(Number.isFinite)) {
    window.setBounds({ x:bounds.x, y:bounds.y, width:Math.max(960,bounds.width), height:Math.max(600,bounds.height) })
  }
  return true
})

function openWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#080d16',
    title: 'VELA',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  })

  window.once('ready-to-show', () => window.show())
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url)
      if (allowedExternalProtocols.has(parsed.protocol)) {
        shell.openExternal(parsed.href)
      }
    } catch {}
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file:')) return
    event.preventDefault()
    try {
      const parsed = new URL(url)
      if (allowedExternalProtocols.has(parsed.protocol)) shell.openExternal(parsed.href)
    } catch {}
  })

  window.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

app.whenReady().then(() => {
  openWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
