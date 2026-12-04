const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cardForgeNative', {
  chooseExportDirectory: () => ipcRenderer.invoke('cardforge:choose-export-directory'),
  writeExportFile: (directory, filename, data) => ipcRenderer.invoke(
    'cardforge:write-export-file',
    directory,
    filename,
    data,
  ),
});
