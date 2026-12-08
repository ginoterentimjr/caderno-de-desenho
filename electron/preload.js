const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('caderno', {
  isApp: true,
  setMode: m => ipcRenderer.send('set-mode', m),
  setIgnore: v => ipcRenderer.send('set-ignore', v),
  nextDisplay: () => ipcRenderer.send('next-display'),
  hide: () => ipcRenderer.send('hide-overlay'),
  quit: () => ipcRenderer.send('quit-overlay'),
  quitApp: () => ipcRenderer.send('quit-app'),
  checkUpdate: () => ipcRenderer.invoke('check-update'),
  appVersion: () => ipcRenderer.invoke('app-version'),
  reloadAll: () => ipcRenderer.send('reload-all'),
  installUpdate: url => ipcRenderer.invoke('install-update', url),
  onUpdateProgress: cb => ipcRenderer.on('update-progress', (_e, p) => cb(p)),
  downloadInstaller: url => ipcRenderer.send('download-installer', url),
  openNotebook: () => ipcRenderer.send('open-notebook'),
  startOverlay: () => ipcRenderer.send('start-overlay'),
  onCommand: cb => ipcRenderer.on('command', (_e, c) => cb(c))
});
