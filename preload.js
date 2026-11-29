const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  validateFolder: (p) => ipcRenderer.invoke('validate-folder', p),
  openFolder: (p) => ipcRenderer.invoke('open-folder', p),
  start: (folder, dryRun, mode) => ipcRenderer.invoke('start', { folder, dryRun, mode }),
  cancel: () => ipcRenderer.invoke('cancel'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onProgress: (cb) => ipcRenderer.on('progress', (_e, p) => cb(p)),
  platform: process.platform,
});
