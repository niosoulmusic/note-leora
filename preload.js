const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('noteLeora', {
  load: () => ipcRenderer.invoke('store:load'),
  save: data => {
    const result = ipcRenderer.sendSync('store:saveSync', data);
    if (!result?.ok) throw new Error(result?.error || 'Salvataggio non riuscito');
  },
  saveAsync: data => ipcRenderer.invoke('store:saveAsync', data),
  exportNote: data => ipcRenderer.invoke('export:note', data),
  openExternal: url => ipcRenderer.invoke('open-external', url),
  saveImage: dataUrl => ipcRenderer.invoke('image:save', dataUrl),
  onNewNote: callback => ipcRenderer.on('new-note', callback),
  onFocusSearch: callback => ipcRenderer.on('focus-search', callback),
  onExportNote: callback => ipcRenderer.on('export-note', (_event, kind) => callback(kind))
});
