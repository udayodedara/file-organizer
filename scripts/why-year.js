#!/usr/bin/env node
// Usage: node scripts/why-year.js <file> [more files...]
// Shows every date source the organizer looks at, and which year it would pick.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const exifr = require('exifr');

const isValidYear = (y) => /^\d{4}$/.test(String(y)) && +y >= 1900 && +y <= new Date().getFullYear() + 1;
const EXIF_EXTS = new Set(['.jpg', '.jpeg', '.heic', '.heif', '.tif', '.tiff', '.png', '.webp', '.avif',
  '.dng', '.cr2', '.cr3', '.nef', '.arw', '.orf', '.rw2', '.raf']);

function mdls(file, key) {
  try {
    const s = execFileSync('mdls', ['-raw', '-name', key, file]).toString().trim();
    return s === '(null)' ? null : s;
  } catch { return null; }
}

async function inspect(file) {
  console.log(`\n=== ${file}`);
  const st = fs.statSync(file);
  console.log(`  fs birthtime (Finder "Created")  : ${st.birthtime.toString()}`);
  console.log(`  fs mtime     (Finder "Modified") : ${st.mtime.toString()}`);

  let exifPick = null;
  const ext = path.extname(file).toLowerCase();
  if (EXIF_EXTS.has(ext)) {
    try {
      const d = await exifr.parse(file, { pick: ['DateTimeOriginal', 'CreateDate', 'ModifyDate', 'OffsetTimeOriginal'] }) || {};
      for (const k of ['DateTimeOriginal', 'CreateDate', 'ModifyDate', 'OffsetTimeOriginal']) {
        console.log(`  EXIF ${k.padEnd(19)}: ${d[k] instanceof Date ? d[k].toString() : d[k] ?? '-'}`);
      }
      const pick = d.DateTimeOriginal || d.CreateDate || d.ModifyDate;
      if (pick instanceof Date && !isNaN(pick)) exifPick = String(pick.getFullYear());
    } catch (e) { console.log(`  EXIF: parse error (${e.message})`); }
  } else {
    console.log(`  EXIF: skipped (extension ${ext} not in list)`);
  }

  const mdCreate = mdls(file, 'kMDItemContentCreationDate');
  console.log(`  mdls kMDItemContentCreationDate : ${mdCreate ?? '-'}   (UTC!)`);
  console.log(`  mdls kMDItemFSCreationDate      : ${mdls(file, 'kMDItemFSCreationDate') ?? '-'}`);

  let year = exifPick, source = 'EXIF';
  if (!isValidYear(year)) { year = mdCreate ? mdCreate.split('-')[0] : null; source = 'mdls (UTC)'; }
  if (!isValidYear(year)) { year = String(st.mtime.getFullYear()); source = 'file mtime'; }
  console.log(`  --> organizer picks ${year}  (source: ${source})`);
}

(async () => {
  const files = process.argv.slice(2);
  if (!files.length) { console.error('Usage: node scripts/why-year.js <file>...'); process.exit(1); }
  for (const f of files) await inspect(f);
})();
