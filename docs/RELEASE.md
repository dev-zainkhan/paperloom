# Releasing Paperloom on Google Play

A step-by-step guide for the first release, followed by the routine for updates.
Step 1 is done once and is reused by all your future apps.

## 1. Create your upload key (once, keep it forever)

Play Console identifies your uploads by this key. If you lose it, you must ask
Google support to reset it, which takes days.

```powershell
npm run create-upload-key
```

It asks for your name and a password (typed hidden) and creates, inside the project:

- `keys\upload-key.jks`: the key itself
- `signing.properties`: where the key is and its password

Both are git-ignored, so they are never pushed to GitHub. **Back up both files right
away** (Google Drive + a USB stick) and keep the password in a password manager.
`plugins/withReleaseSigning.js` uses them automatically for release builds.

## 2. Renaming the app on Play

The app used to be called PDF & Image Scanner. Its package name,
`com.zainkhan.pdfimagesscanner`, stays the same: it is the app's identity on Play, and
existing users get version 2 as a normal update that keeps their scans.

In Play Console, change the name, icon, screenshots and descriptions under **Grow users >
Store presence > Main store listing**. Before you commit to the name, search Google Play and
your country's trademark register for "Paperloom".

## 3. Build the bundle

1. In [`app.config.ts`](../app.config.ts), set `version` (shown to users, e.g.
   `2.1.0`) and increase `android.versionCode` by 1 for **every** upload.
2. Build:

   ```powershell
   npm run build:aab
   ```

   Output: `release\Paperloom-<version>.aab`.
   The script refuses to build if the upload key isn't configured.

Optional: `npm run build:apk` builds a release APK (signed with the same key) to
install on a phone with `adb install -r release\Paperloom-2.1.0.apk`.

## 4. Play Console: create the app

1. Create a developer account at <https://play.google.com/console> (one-time fee).
   **New personal accounts must run a closed test with at least 12 testers for
   14 days before they can publish to production.** Plan for this.
2. **Create app**: name Paperloom, App, Free, accept the declarations.
3. **Test and release > Testing > Internal testing**: create a release, upload the
   `.aab`, and accept **Play App Signing** (Google keeps the app-signing key; your
   upload key only proves uploads come from you).

### App content (Policy > App content)

| Section | Answer |
|---|---|
| Privacy policy | `https://dev-zainkhan.github.io/privacy-policy-scanova/` |
| Ads | **No** |
| App access | All functionality is available without special access |
| Content rating | Fill the questionnaire: category **Utility/Productivity**, answer No to violence, sexual content, gambling, user interaction/sharing, etc. |
| Target audience | **18 and over** (or 13+). Don't include under-13 age groups: that triggers the Families policy |
| Advertising ID | **No** |
| Government / financial / health / news | No / None |

### Data safety

Documents never leave the device, so they are not "collected" in Play's sense. Google's
ML Kit (scanner and text recognition) does send Google technical data about its own use.
Check the current list before you submit:
<https://developers.google.com/ml-kit/android-data-disclosure>. As of this version:

- Does your app collect or share any of the required user data types? **Yes**
- Is all user data encrypted in transit? **Yes**
- Do you provide a way for users to request that their data is deleted? **No**

| Data type | Collected | Shared | Purposes |
|---|---|---|---|
| App info and performance > **Diagnostics** | Yes | No | Analytics |
| App activity > **App interactions** | Yes | No | Analytics |
| Device or other IDs > **Device or other IDs** | Yes | No | Analytics |

If an earlier release declared advertising data for AdMob, remove those answers: version 2
has no ads.

### Store listing (Grow users > Store presence > Main store listing)

- Name, short and full description: ready to paste in [`docs/store/listing.md`](./store/listing.md).
- App icon **512×512 PNG** ([`icon-512.png`](./store/icon-512.png)), feature graphic **1024×500** ([`feature-graphic.png`](./store/feature-graphic.png)), at least **2 phone
  screenshots** (take them on the emulator: `adb exec-out screencap -p > shot.png`).
- Category **Productivity**, contact email `workwithzain02@gmail.com`,
  website `https://dev-zainkhan.github.io`.
- Describe only features that exist. Don't use "best", "#1", or similar claims,
  and don't mention other apps' brands.

## 5. Go live

1. Internal testing → install from the Play link on your phone and check: scan, export,
   save, share, opening a Word, PowerPoint, Excel and PDF file from another app, each tool,
   a backup and restore, and Settings > Privacy policy.
2. Closed testing with 12+ testers for 14 days (new personal accounts).
3. Apply for production, then **Send for review** under Publishing overview.

## Every update

1. Make and test your changes (`npm run dev`).
2. Bump `android.versionCode` (and `version` if user-visible) in `app.config.ts`.
3. `npm run build:aab`, then upload in Play Console with release notes.
4. If you add a feature that collects or shares new data, update Data safety and
   the privacy policy **before** releasing it.

## What the code already does for Play policy

- No ads, no accounts, no analytics of its own.
- Storage, overlay and audio permissions are removed from the manifest. Files come from the
  system pickers and are saved to Downloads or Pictures without a permission.
- Native code is built with NDK 28, which supports 16 KB memory pages as Play requires.
- Privacy policy and support contact are reachable inside the app (Settings).
- Target SDK follows Expo SDK 56 (Android 16 / API 36), which meets Play's target API requirement.
