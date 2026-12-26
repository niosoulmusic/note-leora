const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { createStore } = require('./store');

let mainWindow;
let store;

// Un link incollato non deve poter aprire file o programmi del Mac: solo web e posta.
function openLink(url) {
  if (/^(https?:\/\/|mailto:)/i.test(url)) shell.openExternal(url);
}

function menuTemplate() {
  const mac = process.platform === 'darwin';
  return [
    ...(mac ? [{ label: 'Note Leora', submenu: [{ role: 'about', label: 'Informazioni su Note Leora' }, { type: 'separator' }, { role: 'quit', label: 'Esci da Note Leora' }] }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Nuovo appunto', accelerator: 'CmdOrCtrl+N', click: () => mainWindow?.webContents.send('new-note') },
        { type: 'separator' },
        { label: 'Esporta come testo…', click: () => mainWindow?.webContents.send('export-note', 'txt') },
        { label: 'Esporta come PDF…', click: () => mainWindow?.webContents.send('export-note', 'pdf') },
        { type: 'separator' },
        mac ? { role: 'close', label: 'Chiudi finestra' } : { role: 'quit', label: 'Esci' }
      ]
    },
    {
      label: 'Modifica',
      submenu: [
        { role: 'undo', label: 'Annulla' }, { role: 'redo', label: 'Ripeti' },
        { type: 'separator' }, { role: 'cut', label: 'Taglia' }, { role: 'copy', label: 'Copia' },
        { role: 'paste', label: 'Incolla' }, { role: 'selectAll', label: 'Seleziona tutto' },
        { type: 'separator' }, { label: 'Cerca appunti', accelerator: 'CmdOrCtrl+F', click: () => mainWindow?.webContents.send('focus-search') }
      ]
    },
    { label: 'Vista', submenu: [{ role: 'reload', label: 'Ricarica' }, { role: 'toggleDevTools', label: 'Strumenti sviluppatore' }, { type: 'separator' }, { role: 'resetZoom', label: 'Dimensione reale' }, { role: 'zoomIn', label: 'Ingrandisci' }, { role: 'zoomOut', label: 'Rimpicciolisci' }] },
    { label: 'Finestra', submenu: [{ role: 'minimize', label: 'Minimizza' }, { role: 'zoom', label: 'Zoom' }, ...(mac ? [{ role: 'front', label: 'Porta tutto in primo piano' }] : [])] }
  ];
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240, height: 800, minWidth: 850, minHeight: 560,
    title: 'Note Leora',
    backgroundColor: '#f5f5f3',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });
  mainWindow.loadFile('index.html');
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openLink(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', event => {
    if (event.url !== mainWindow.webContents.getURL()) { event.preventDefault(); openLink(event.url); }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

function atomicExport(filePath, data) {
  const temp = filePath + '.tmp';
  const fd = fs.openSync(temp, 'w', 0o600);
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(temp, filePath);
}

app.whenReady().then(() => {
  store = createStore(path.join(app.getPath('userData'), 'note-leora.json'));
  ipcMain.on('store:saveSync', (event, data) => {
    try { store.save(data); event.returnValue = { ok: true }; }
    catch (error) { event.returnValue = { ok: false, error: error.message }; }
  });
  ipcMain.handle('store:saveAsync', (_event, data) => {
    try { store.save(data); return { ok: true }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
  ipcMain.handle('store:load', () => store.load());
  ipcMain.handle('image:save', (_event, dataUrl) => {
    const match = /^data:image\/(png|jpeg|gif|webp);base64,(.+)$/.exec(dataUrl || '');
    if (!match) return null;
    const dir = path.join(app.getPath('userData'), 'images');
    fs.mkdirSync(dir, { recursive: true });
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const file = path.join(dir, require('node:crypto').randomUUID() + '.' + ext);
    fs.writeFileSync(file, Buffer.from(match[2], 'base64'));
    return 'file://' + file;
  });
  ipcMain.handle('open-external', (_event, url) => openLink(url));
  ipcMain.handle('export:note', async (_event, { kind, title, html, text }) => {
    const extension = kind === 'pdf' ? 'pdf' : 'txt';
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Esporta appunto', defaultPath: (title || 'Appunto') + '.' + extension,
      filters: [{ name: kind === 'pdf' ? 'Documento PDF' : 'Documento di testo', extensions: [extension] }]
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    if (kind === 'txt') {
      atomicExport(result.filePath, text);
      return { canceled: false };
    }
    const printWindow = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const printable = '<!doctype html><meta charset="utf-8"><style>body{font:16px -apple-system,BlinkMacSystemFont,sans-serif;line-height:1.55;max-width:760px;margin:48px auto}h1{font-size:28px}img{max-width:100%}table{border-collapse:collapse}td,th{border:1px solid #999;padding:6px}</style><h1>' + escapeHtml(title || 'Appunto') + '</h1><article>' + html + '</article>';
    try {
      const tmpHtml = path.join(require('node:os').tmpdir(), 'note-leora-print-' + process.pid + '.html');
      fs.writeFileSync(tmpHtml, printable);
      await printWindow.loadFile(tmpHtml);
      fs.unlinkSync(tmpHtml);
      const pdf = await printWindow.webContents.printToPDF({ printBackground: true });
      atomicExport(result.filePath, pdf);
    } finally { printWindow.destroy(); }
    return { canceled: false };
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate()));
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}
