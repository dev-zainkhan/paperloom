# Google Play listing

Everything to copy into Play Console for version **2.1.0** (version code **12**).
Limits are Google's; the counts were checked by `scripts/check-store.mjs`.

## Main store listing

*Grow users > Store presence > Main store listing*

### App name (30 characters max)

```text
Paperloom: Scan, PDF & Docs
```

### Short description (80 characters max)

```text
Scan paper and ID cards, open PDF, Word and Excel. No ads, no account.
```

### Full description (4000 characters max)

```text
Paperloom turns your phone into a scanner and a document desk. Scan a page, open a file, sign it, send it. No ads, no account and no watermark you didn't ask for.

SCAN
• Hold the phone over a page: it finds the edges and takes the photo by itself
• Pages come out straight and bright, without shadows and yellow light
• Keep going page after page, or switch to manual and press the button yourself
• Five looks, brightness, contrast, crop and rotate. The original photo is always kept
• ID cards: front and back on one page, in the size of the real card
• Turn photos you already have into clean pages

TURN PAPER INTO FILES
• PDFs with text you can search and copy
• Word files you can edit
• Excel files from printed tables, invoices and statements, with real numbers
• PowerPoint, pictures or plain text

OPEN
• PDF, Word, PowerPoint, Excel, CSV and text files
• Pages look the way their author made them, with charts, tables and pictures
• Reading view fits long Word documents to your screen
• Open files straight from your chat, mail or files app
• Turn Word, PowerPoint and Excel files into PDF

WORK ON PDFS
• Merge, split, reorder, rotate and delete pages
• Make files smaller
• Add page numbers or your own watermark
• Sign with your finger
• Add or remove a password

KEEP THEM SAFE
• Put all your documents in one backup file and restore them on a new phone

PRIVATE BY DESIGN
Scanning, reading and converting happen on your phone. Your documents are not uploaded, and there is no account to create.

GOOD TO KNOW
• Text recognition reads printed text in Latin letters, not handwriting
• Files in the old .doc and .ppt formats are shown as text only
• Compare numbers in Excel files with the paper before you rely on them

Questions or ideas? Write to us from Settings > Contact support.
```

### Graphics

| Field | File |
|---|---|
| App icon | `icon-512.png` |
| Feature graphic | `feature-graphic.png` |
| Phone screenshots | `screenshots/`, in the order of their numbers |

Tablet and Chromebook screenshots are optional and can stay empty.

### Category and contact

*Grow users > Store presence > Store settings*

| Field | Value |
|---|---|
| App or game | App |
| Category | Productivity |
| Email | workwithzain02@gmail.com |
| Website | https://dev-zainkhan.github.io |
| Phone | leave empty |

## Release

*Test and release > Testing > Closed testing > your track > Create new release*

| Field | Value |
|---|---|
| App bundle | `release\Paperloom-2.1.0.aab` |
| Release name | 2.1.0 |

### Release notes (500 characters max)

```text
<en-US>
The app has a new name and a new design: Paperloom.
• New camera: finds the page and takes the photo by itself
• ID cards: front and back on one page
• Open Word, PowerPoint and Excel files
• Turn scans and PDFs into Word or Excel
• Sign, split, number, lock and compress PDFs
• Back up all documents in one file
• No more ads
Your earlier scans are kept.
</en-US>
```

## App content

*Policy and programs > App content*. Change these together with the release, because the
answers describe the version people have.

| Section | Answer |
|---|---|
| Privacy policy | `https://dev-zainkhan.github.io/privacy-policy-scanova/` (already updated) |
| Ads | No, my app does not contain ads |
| Advertising ID | No |
| App access | All functionality is available without special access |
| Target audience | 18 and over |
| Financial features, health, government, news | None / No |
| Data safety | See the table in [`docs/RELEASE.md`](../RELEASE.md#data-safety) |
