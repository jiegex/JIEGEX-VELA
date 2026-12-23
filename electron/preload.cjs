const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('velaWindow', {
  enterPlayback: () => ipcRenderer.invoke('vela:enter-playback'),
  restoreWindow: state => ipcRenderer.invoke('vela:restore-window', state),
  startLanSourceTransfer: () => ipcRenderer.invoke('vela:start-lan-source-transfer'),
  stopLanSourceTransfer: () => ipcRenderer.invoke('vela:stop-lan-source-transfer'),
  onLanSourceImported: callback => {
    const handler = (_event, payload) => callback(payload)
    ipcRenderer.on('vela:lan-source-imported', handler)
    return () => ipcRenderer.removeListener('vela:lan-source-imported', handler)
  }
})
