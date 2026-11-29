const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { organize } = require('./src/organizer');

let win;
let running = false;
let stopRequested = false;

function createWindow() {
  win = new BrowserWindow({
    width: 760,
    height: 640,
    minWidth: 620,
    minHeight: 560,
    title: 'File Year Organizer',
    backgroundColor: '#0f1115',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu?.();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('select-folder', async () => {
  const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return res.canceled ? null : res.filePaths[0];
});

ipcMain.handle('validate-folder', async (_e, p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
});

ipcMain.handle('open-folder', (_e, p) => shell.openPath(p));

ipcMain.handle('cancel', () => {
  stopRequested = true;
});

ipcMain.handle('start', async (_e, { folder, dryRun, mode }) => {
  if (running) throw new Error('Already running');
  running = true;
  stopRequested = false;

  // Throttle progress updates to keep the UI smooth on huge folders.
  let last = 0;
  let pending = null;
  const send = (p) => win && !win.isDestroyed() && win.webContents.send('progress', p);
  const onProgress = (p) => {
    const now = Date.now();
    if (now - last >= 50) {
      last = now;
      send(p);
      pending = null;
    } else {
      pending = p;
    }
  };

  try {
    const result = await organize(folder, { onProgress, shouldStop: () => stopRequested, dryRun, mode: mode === 'type' ? 'type' : 'year' });
    if (pending) send(pending);
    return result;
  } finally {
    running = false;
  }
});
