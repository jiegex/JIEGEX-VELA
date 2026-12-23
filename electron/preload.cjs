const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('velaWindow', {
  enterPlayback: () => ipcRenderer.invoke('vela:enter-playback'),
  restoreWindow: state => ipcRenderer.invoke('vela:restore-window', state)
})
