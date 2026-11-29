const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile } = require('child_process');
const exifr = require('exifr');

const isYearDir = (name) => /^\d{4}$/.test(name);
const isValidYear = (y) => /^\d{4}$/.test(String(y)) && +y >= 1900 && +y <= new Date().getFullYear() + 1;

const TYPE_CATEGORIES = {
  Images: ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.tif', '.tiff', '.webp', '.heic', '.heif', '.avif', '.svg', '.ico',
    '.raw', '.dng', '.cr2', '.cr3', '.nef', '.arw', '.orf', '.rw2', '.raf', '.psd'],
  Videos: ['.mp4', '.mov', '.m4v', '.avi', '.mkv', '.wmv', '.flv', '.webm', '.mpg', '.mpeg', '.3gp', '.mts', '.m2ts'],
  Audio: ['.mp3', '.wav', '.aac', '.m4a', '.flac', '.ogg', '.wma', '.aiff', '.aif', '.opus'],
  Documents: ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt', '.rtf', '.odt', '.ods', '.odp',
    '.csv', '.md', '.pages', '.numbers', '.key', '.epub'],
  Archives: ['.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.tgz'],
  Code: ['.js', '.ts', '.jsx', '.tsx', '.py', '.java', '.c', '.cpp', '.h', '.cs', '.go', '.rs', '.rb', '.php',
    '.html', '.css', '.json', '.xml', '.yml', '.yaml', '.sh', '.sql'],
  Apps: ['.dmg', '.pkg', '.app', '.exe', '.msi', '.apk', '.deb', '.rpm', '.appimage'],
};
const OTHER_CATEGORY = 'Others';
const EXT_TO_CATEGORY = new Map(
  Object.entries(TYPE_CATEGORIES).flatMap(([cat, exts]) => exts.map((e) => [e, cat]))
);
const CATEGORY_NAMES = new Set([...Object.keys(TYPE_CATEGORIES), OTHER_CATEGORY]);

function detectType(file) {
  return EXT_TO_CATEGORY.get(path.extname(file).toLowerCase()) || OTHER_CATEGORY;
}

const EXIF_EXTS = new Set([
  '.jpg', '.jpeg', '.heic', '.heif', '.tif', '.tiff', '.png', '.webp', '.avif',
  '.dng', '.cr2', '.cr3', '.nef', '.arw', '.orf', '.rw2', '.raf',
]);

/**
 * Recursively collect files, skipping hidden files and folders the organizer itself creates:
 * - 'year' mode: any YYYY folder (at any depth, same as the Python version)
 * - 'type' mode: category folders (Images, Videos, ...) directly under the root
 */
async function scanFiles(root, mode, shouldStop, onScan) {
  const skipDir = (dir, name) =>
    mode === 'type' ? dir === root && CATEGORY_NAMES.has(name) : isYearDir(name);
  const files = [];
  const stack = [root];
  while (stack.length) {
    if (shouldStop()) break;
    const dir = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue; // unreadable directory
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!skipDir(dir, e.name)) stack.push(full);
      } else if (e.isFile()) {
        files.push(full);
      }
    }
    onScan(files.length, dir);
  }
  return files;
}

/** macOS only: Spotlight content creation date (works for photos and videos). */
function mdlsYear(file) {
  return new Promise((resolve) => {
    execFile('mdls', ['-raw', '-name', 'kMDItemContentCreationDate', file], (err, stdout) => {
      if (err) return resolve(null);
      const s = String(stdout).trim();
      if (!s || s === '(null)') return resolve(null);
      resolve(s.split('-')[0]);
    });
  });
}

async function exifYear(file) {
  if (!EXIF_EXTS.has(path.extname(file).toLowerCase())) return null;
  try {
    const data = await exifr.parse(file, { pick: ['DateTimeOriginal', 'CreateDate', 'ModifyDate'] });
    const d = data && (data.DateTimeOriginal || data.CreateDate || data.ModifyDate);
    if (d instanceof Date && !isNaN(d)) return String(d.getFullYear());
  } catch {
    /* not parseable */
  }
  return null;
}

async function detectYear(file) {
  let year = await exifYear(file);
  if (!isValidYear(year) && process.platform === 'darwin') year = await mdlsYear(file);
  if (!isValidYear(year)) {
    const st = await fsp.stat(file);
    year = String(st.mtime.getFullYear());
  }
  return year;
}

async function moveFile(src, dest) {
  try {
    await fsp.rename(src, dest);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fsp.copyFile(src, dest, fs.constants.COPYFILE_EXCL);
    await fsp.unlink(src);
  }
}

async function uniqueDest(dir, filename) {
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  let dest = path.join(dir, filename);
  let i = 1;
  while (true) {
    try {
      await fsp.access(dest);
      dest = path.join(dir, `${base}_${i++}${ext}`);
    } catch {
      return dest;
    }
  }
}

/**
 * Organize files under sourceDir into sourceDir/YYYY folders (mode 'year')
 * or sourceDir/<Category> folders (mode 'type').
 * @param {string} sourceDir
 * @param {{ onProgress: Function, shouldStop: Function, dryRun?: boolean, mode?: 'year'|'type' }} opts
 */
async function organize(sourceDir, { onProgress, shouldStop, dryRun = false, mode = 'year' }) {
  const startedAt = Date.now();
  onProgress({ phase: 'scanning', found: 0, current: sourceDir });

  const files = await scanFiles(sourceDir, mode, shouldStop, (found, dir) =>
    onProgress({ phase: 'scanning', found, current: dir })
  );

  const total = files.length;
  const years = {};
  const errors = [];
  let moved = 0;

  for (let i = 0; i < total; i++) {
    if (shouldStop()) {
      return { status: 'cancelled', total, moved, processed: i, years, errors, elapsedMs: Date.now() - startedAt };
    }
    const file = files[i];
    onProgress({ phase: 'processing', processed: i, total, moved, current: file, years, errorCount: errors.length });

    try {
      const group = mode === 'type' ? detectType(file) : await detectYear(file);
      years[group] = (years[group] || 0) + 1;
      if (!dryRun) {
        const groupDir = path.join(sourceDir, group);
        await fsp.mkdir(groupDir, { recursive: true });
        const dest = await uniqueDest(groupDir, path.basename(file));
        await moveFile(file, dest);
      }
      moved++;
    } catch (err) {
      errors.push({ file, message: err.message });
    }
  }

  onProgress({ phase: 'processing', processed: total, total, moved, current: '', years, errorCount: errors.length });
  return { status: 'done', total, moved, processed: total, years, errors, elapsedMs: Date.now() - startedAt, dryRun, mode };
}

module.exports = { organize, detectType };
