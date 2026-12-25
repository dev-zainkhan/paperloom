# Paperloom: technical overview

Everything runs on the device. There is no backend and the app makes no network requests
of its own.

## The four engines

| Job | Where | How |
|---|---|---|
| Capture | `modules/doc-kit` (Kotlin), `app/camera.tsx` | Own camera view on CameraX: live page outline, automatic photo. Google's ML Kit scanner is a choice in the settings |
| Page clean-up, OCR, PDF pages | `modules/doc-kit` (Kotlin) | Own image pipeline; ML Kit text recognition (Latin model bundled); Android `PdfRenderer` |
| Showing Office files | `viewer/` (web page in a WebView) | `docx-preview`, `@aiden0z/pptx-renderer`, SheetJS, own readers for old `.doc`, `.ppt`, `.rtf` |
| Editing and writing files | `src/lib/pdfEdit.ts`, `src/lib/officeWrite.ts` | `@cantoo/pdf-lib`; Word, Excel and PowerPoint files written by hand and zipped with `fflate` |

## Layout

```text
app/                       Screens (Expo Router: file path = route)
  (tabs)/                  Home, Files, Tools, Settings; the Scan button is in _layout.tsx
  camera                   Our camera; opened with openCamera() in features/camera.ts
  scan/[id]                Pages of a scan: reorder, add, export
  page/[id]                Page editor: look, crop, rotate, adjust
  view/[id]                Viewer for every file type (?pdf=1 converts to PDF at once)
  text/[id]                Recognised text
  sign/[id] organize/[id]  Tools with a screen of their own
  tool/[id]                All other tools: pick, options, result
  incoming, +native-intent Files from "Open with" and "Share"
src/
  components/              UI kit (ui.tsx), viewer, page grid, crop, thumbnails
  features/                capture.ts, documents.ts (open, export, share), backup.ts, tools.ts (registry)
  lib/                     Logic without UI. pdfEdit, officeWrite, textLayout, backupFormat and
                           format have no React Native imports, so scripts/ can test them in Node
  store/                   library, prefs, ui (progress panel, messages)
  theme/                   Palettes, type styles, createStyles()
modules/doc-kit/           Native Android module (Kotlin) and its typed wrapper
viewer/                    Source of assets/viewer/viewer.html
plugins/                   Config plugins: release signing, Gradle and NDK settings
```

## The camera

`PageCameraView.kt` shows the live picture and draws the outline natively, so it stays smooth.
About ten times a second `PageEdges.kt` looks for the page in a small copy of the frame, and
`PageTracker.kt` decides what to say and when to take the photo: after 0.8 seconds without
movement. It remembers a coarse print of the last page, so the same page isn't taken twice.
An automatic photo without a page in it is thrown away and taken again.
React Native only draws the buttons and gets events (`onState`, `onPhoto`). Pages are cleaned
up one after the other in the background while the next one is already in view.

## Page clean-up

`PageEnhancer.kt` does crop and rotation in one perspective warp, then corrects lighting:

1. A small copy of the page is closed (ink disappears) to show how light falls on the paper.
2. Areas whose colour doesn't match the paper are pictures, not shadows. They are bridged
   from the paper around them, so pictures keep their colours.
3. Light may only fall off gradually: soft shadows are followed exactly, sudden drops are
   treated as print. Every pixel is then divided by the resulting light map.
4. Each look applies its own tone curve, colour strength and sharpening.

The untouched photo is always kept (`Page.sourceUri`). Edits are stored as values and
rendered again from the photo, so nothing is lost by editing twice.

## The document viewer

`npm run build:viewer` bundles `viewer/` into one HTML file with open fonts that match the
widths of Calibri, Arial, Times New Roman and Cambria. React Native sends the file in base64
pieces and gets events back.

Documents from strangers are untrusted input. The page's Content-Security-Policy allows only
its own script (by hash) and no connections, so a document can neither run code nor phone
home. Links open outside the app after a confirmation.

PDFs use the same page for scrolling and zoom, but each page is a picture drawn by Android
when it comes near the screen and dropped when it is far away.

## Data

- `library.json` in the app's private folder holds all documents. It is written aside and
  swapped in, so a crash can't leave half a file. AsyncStorage is not used: Android can't
  read back rows above 2 MB. Libraries from version 1 are migrated on first start.
- `pages/` photos and finished pages, plus `<page>-text.json`; `files/` imported and created
  files; `covers/` first pages.
- `cache/work/` exports and previews, emptied on every start.
- Changing the stored shape means raising `version` in `src/store/library.ts` and extending
  `migrate`.

## Excel from a page

Recognition returns loose lines with their positions, not tables. `toTable` in `textLayout.ts`
first undoes a small tilt, then puts lines side by side into rows. Narrow cells show where the
columns are; a cell above several columns goes in the first. `readNumber` in `officeWrite.ts`
decides what becomes a number. Phone numbers, codes with leading zeros and dates stay text.

## ID cards

A scan with `layout: 'card'` is an ordinary scan, so each side can be edited. Only its PDF
differs: `cardsToPdf` puts two sides on one sheet in the real size of a card (85.6 mm wide).

## Backup

One zip with `paperloom-backup.json` and the files of every document. `backupFormat.ts` decides
what goes in and checks everything that comes back; `Archive.kt` streams the zip, so size is not
limited by memory. Restoring only adds documents: one that is already here is left alone.
Settings and the saved signature are not included. Raise `VERSION` in `backupFormat.ts` when an
older app could not read the new format.

## Limits worth knowing

- Text recognition reads printed Latin script. ML Kit has no Arabic or Urdu model.
- Tables are found by position only. Merged cells and text wrapped inside a cell can end up in
  separate rows.
- Old `.doc` and `.ppt` files show their text only, not their layout.
- The invisible text in searchable PDFs uses a built-in font that covers Western European
  letters; others are left out of the text layer (the picture is always complete).
- Compress re-encodes RGB photos inside a PDF. Text, vector art and CMYK images are not touched.

## Adding a tool

1. Put the logic in `src/lib/pdfEdit.ts` and a test in `scripts/check-documents.mts`.
2. Add an entry to `src/features/tools.ts`.
3. Add its options, `check` and `execute` case in `app/tool/[id].tsx`.
4. `npm run check`.
