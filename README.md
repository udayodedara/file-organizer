# File Year Organizer

Cross-platform desktop app (macOS, Windows, Linux) that sorts every file in a folder
(recursively) into `YYYY/` sub-folders based on the photo/video capture date.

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

## How the year is picked

1. EXIF `DateTimeOriginal` / `CreateDate` (photos & RAW, all platforms)
2. Spotlight `kMDItemContentCreationDate` (macOS only — also covers videos)
3. File modification time

Hidden files and existing 4-digit year folders are skipped. Duplicate names get `_1`, `_2`, … suffixes.
Tick **Preview only** to see the year breakdown without moving anything.

The original Tkinter version is kept in `file_organizer.py`.
