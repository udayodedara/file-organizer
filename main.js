const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { organize } = require('./src/organizer');

let win;
let running = false;
let stopRequested = false;
let lastRun = null; // full nerd-mode data of the latest run, for export

function createWindow() {
  win = new BrowserWindow({
    width: 760,
    height: 760,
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

// Nerd mode shows a details panel on the right, so widen the window (and shrink it back when turned off).
const NARROW = { width: 760, minWidth: 620 };
const WIDE = { width: 1320, minWidth: 980 };
ipcMain.handle('set-nerd-layout', (_e, on) => {
  if (!win || win.isDestroyed() || win.isFullScreen() || win.isMaximized()) return;
  const [w, h] = win.getSize();
  const target = on ? WIDE : NARROW;
  win.setMinimumSize(target.minWidth, 560);
  const width = on ? Math.max(w, target.width) : Math.min(w, target.width);
  if (width === w) return;
  const { workArea } = require('electron').screen.getDisplayMatching(win.getBounds());
  const finalW = Math.min(width, workArea.width);
  const [x, y] = win.getPosition();
  const newX = Math.max(workArea.x, Math.min(x - Math.round((finalW - w) / 2), workArea.x + workArea.width - finalW));
  win.setBounds({ x: newX, y, width: finalW, height: h }, true);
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

  // Nerd mode: per-file records and log lines, batched so huge folders don't flood IPC.
  const run = { folder, mode: mode === 'type' ? 'type' : 'year', dryRun: !!dryRun, startedAt: new Date().toISOString(), files: [], log: [] };
  lastRun = run;
  let batch = { files: [], log: [] };
  const flush = () => {
    if (!batch.files.length && !batch.log.length) return;
    if (win && !win.isDestroyed()) win.webContents.send('nerd', batch);
    batch = { files: [], log: [] };
  };
  const timer = setInterval(flush, 150);
  const onLog = (l) => { run.log.push(l); batch.log.push(l); };
  const onFile = (f) => { run.files.push(f); batch.files.push(f); };

  try {
    const result = await organize(folder, { onProgress, shouldStop: () => stopRequested, dryRun, mode: run.mode, onLog, onFile });
    if (pending) send(pending);
    run.result = { ...result, errors: result.errors.length };
    return result;
  } catch (err) {
    onLog({ t: Date.now(), level: 'error', msg: `Fatal: ${err.message}` });
    throw err;
  } finally {
    clearInterval(timer);
    flush();
    running = false;
  }
});

const csvCell = (v) => {
  const str = v == null ? '' : String(v);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

ipcMain.handle('export-report', async () => {
  if (!lastRun) return null;
  const stamp = lastRun.startedAt.replace(/[:.]/g, '-').slice(0, 19);
  const res = await dialog.showSaveDialog(win, {
    defaultPath: `organizer-report-${stamp}.csv`,
    filters: [
      { name: 'File list (CSV)', extensions: ['csv'] },
      { name: 'Process log (TXT)', extensions: ['txt', 'log'] },
      { name: 'Everything (JSON)', extensions: ['json'] },
    ],
  });
  if (res.canceled || !res.filePath) return null;
  const ext = path.extname(res.filePath).toLowerCase();
  let out;
  if (ext === '.json') {
    out = JSON.stringify(lastRun, null, 2);
  } else if (ext === '.txt' || ext === '.log') {
    out = lastRun.log.map((l) => `${new Date(l.t).toISOString()} [${l.level.toUpperCase()}] ${l.msg}`).join('\n') + '\n';
  } else {
    const cols = ['name', 'ext', 'type', 'size', 'group', 'source', 'date', 'status', 'src', 'dest', 'ms', 'error'];
    out = [cols.join(','), ...lastRun.files.map((f) => cols.map((c) => csvCell(f[c])).join(','))].join('\n') + '\n';
  }
  await fs.promises.writeFile(res.filePath, out);
  return res.filePath;
});
