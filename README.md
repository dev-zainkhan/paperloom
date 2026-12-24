# Paperloom

Scan paper, open any document, and work on PDFs, entirely on the phone. Android app
built with Expo SDK 56, React Native 0.85 and TypeScript.

- **Scan:** automatic edges, shadow and stain removal, five looks, re-crop at any time. ID cards: front and back on one page.
- **Open:** PDF, Word, PowerPoint, Excel, OpenDocument, RTF, CSV and text.
- **Make:** searchable PDF, Word, Excel, PowerPoint, pictures or text from a scan; Word or Excel from a PDF; PDF from Office files.
- **Work on PDFs:** merge, split, organise pages, compress, number, watermark, sign, add or remove a password.
- **Back up:** all documents in one file, restored on any phone.
- No account, no ads, no watermark, no upload.

| Read | For |
|---|---|
| [GUIDE.md](./GUIDE.md) | Setup, daily work, phone testing, releases, Git |
| [TECHNICAL.md](./TECHNICAL.md) | How the code is organised and why |
| [docs/RELEASE.md](./docs/RELEASE.md) | Google Play: signing, store listing, forms |
| [docs/privacy-policy.html](./docs/privacy-policy.html) | Source of the published privacy policy |

## Quick start (Windows)

```powershell
npm run setup
```

```powershell
npm run dev
```

The second command starts an emulator if no device is connected, builds and installs the
app the first time, then reloads it whenever you save a file. Expo Go is not supported:
the app has its own native code.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Device or emulator, install if needed, live reload |
| `npm run dev:rebuild` | Same, after a native change |
| `npm run check` | Types, plus real-file tests of the PDF, Word, Excel, PowerPoint, backup and text code |
| `npm run build:viewer` | Rebuild the document viewer after changing `viewer/` |
| `npm run build:icons` | Redraw all icons from `scripts/build-icons.mjs` |
| `npm run build:apk` | Release APK for a real phone, in `release\` |
| `gh workflow run build-apk.yml` | Test APK built by GitHub instead of this laptop (Actions tab) |
| `npm run build:aab` | Signed bundle for Google Play, in `release\` |
