const { contextBridge, ipcRenderer } = require('electron')
const externalProxyOrigin = ipcRenderer.sendSync('vela:external-proxy-origin')
contextBridge.exposeInMainWorld('velaWindow', {
  externalProxyOrigin,
  setExternalProxyAllowlist: urls => ipcRenderer.invoke('vela:external-proxy-allowlist', urls),
  recordExternalProxyFailure: reason => ipcRenderer.invoke('vela:external-proxy-record-failure', reason),
  enterPlayback: () => ipcRenderer.invoke('vela:enter-playback'),
  youtubePublicSearch: params => ipcRenderer.invoke('vela:youtube-public-search', params),
  restoreWindow: state => ipcRenderer.invoke('vela:restore-window', state),
  startLanSourceTransfer: () => ipcRenderer.invoke('vela:start-lan-source-transfer'),
  stopLanSourceTransfer: () => ipcRenderer.invoke('vela:stop-lan-source-transfer'),
  webDavConnect: options => ipcRenderer.invoke('vela:webdav-connect', options),
  webDavList: options => ipcRenderer.invoke('vela:webdav-list', options),
  webDavPlay: options => ipcRenderer.invoke('vela:webdav-play', options),
  webDavClose: options => ipcRenderer.invoke('vela:webdav-close', options),
  webDavCredentialLoad: options => ipcRenderer.invoke('vela:webdav-credential-load', options),
  webDavCredentialSave: options => ipcRenderer.invoke('vela:webdav-credential-save', options),
  webDavCredentialClear: options => ipcRenderer.invoke('vela:webdav-credential-clear', options),
  onLanSourceImported: callback => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('vela:lan-source-imported', handler)
    return () => ipcRenderer.removeListener('vela:lan-source-imported', handler)
  }
})
