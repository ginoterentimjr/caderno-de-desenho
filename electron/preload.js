const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('caderno', {
  isApp: true,
  setMode: m => ipcRenderer.send('set-mode', m),
  setIgnore: v => ipcRenderer.send('set-ignore', v),
  nextDisplay: () => ipcRenderer.send('next-display'),
  hide: () => ipcRenderer.send('hide-overlay'),
  quit: () => ipcRenderer.send('quit-overlay'),
  quitApp: () => ipcRenderer.send('quit-app'),
  openNotebook: () => ipcRenderer.send('open-notebook'),
  startOverlay: () => ipcRenderer.send('start-overlay'),
  onCommand: cb => ipcRenderer.on('command', (_e, c) => cb(c))
});
