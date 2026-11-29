# File Organizer

Cross-platform desktop app (macOS, Windows, Linux) that sorts every file in a folder
(recursively) into sub-folders, using one of two modes:

- **By Year** – `2023/`, `2024/`, … based on the photo/video capture date
- **By Type** – `Images/`, `Videos/`, `Audio/`, `Documents/`, `Archives/`, `Code/`, `Apps/`, `Others/` based on the file extension

## Run

```bash
npm install
npm start
```

## Build installers

```bash
npm run dist:mac     # .dmg + .zip
npm run dist:win     # .exe installer + portable
npm run dist:linux   # AppImage + .deb
```

Output goes to `dist/`. Build each OS on that OS (or in CI) for best results.

## By Year: how the year is picked

1. EXIF `DateTimeOriginal` / `CreateDate` / `ModifyDate` (photos & RAW, all platforms)
2. Spotlight `kMDItemContentCreationDate` (macOS only — also covers videos)
3. File modification time

Note: this is the date the photo was *taken*, which can differ from the "Created" date
Finder shows (that one changes when a file is copied, downloaded or received on WhatsApp).
To see exactly why a file got its year, run:

```bash
node scripts/why-year.js path/to/file.jpg
```

## By Type: categories

| Folder | Examples |
| --- | --- |
| Images | jpg, png, heic, gif, webp, svg, raw (cr2, nef, arw, dng…), psd |
| Videos | mp4, mov, mkv, avi, webm, mts |
| Audio | mp3, wav, m4a, flac, aac |
| Documents | pdf, docx, xlsx, pptx, txt, csv, md, pages, numbers, key |
| Archives | zip, rar, 7z, tar, gz |
| Code | js, ts, py, java, html, css, json, sh, sql |
| Apps | dmg, pkg, exe, msi, apk, deb |
| Others | anything else, or no extension |

The full list lives in `TYPE_CATEGORIES` in `src/organizer.js`.

## Common behaviour

- Hidden files are skipped.
- Folders the app creates are skipped on the next run: any 4-digit year folder (By Year),
  or the category folders directly inside the chosen folder (By Type).
- Duplicate names get `_1`, `_2`, … suffixes.
- Tick **Preview only** to see the breakdown without moving anything.

## Nerd mode

Toggle **Nerd mode** (top right) to open a details panel beside the main view:

- **Summary** – run settings, timing, totals, and breakdowns by folder, type, extension and date source
- **Files** – every processed file with status, type, size, target folder, what decided it and the date used (filterable)
- **Log** – timestamped log of the whole process
- **Export…** – save the file list (CSV), the log (TXT) or everything (JSON)
