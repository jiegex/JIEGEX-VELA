const { app, BrowserWindow, shell } = require('electron')
const path = require('node:path')

const allowedExternalProtocols = new Set(['https:', 'http:'])

function openWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#080d16',
    icon: path.join(__dirname, 'assets', 'jiegex.ico'),
    title: 'JIEGEX VELA',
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
