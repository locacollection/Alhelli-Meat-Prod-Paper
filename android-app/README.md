# Alhelli Meat Production for Android

This is the native Android companion app. It is intentionally kept under `android-app/` on the separate `android-native-app` branch. The existing website and its deployment branch are not replaced by this app.

## Setup

1. Install Node.js 22 and npm.
2. Copy `.env.example` to `.env`.
3. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
4. Run `npm install`.
5. Run `npx expo prebuild --platform android` and build a development or release APK/AAB.

The ML Kit still-image barcode scanner uses native Android code. Expo Go is not sufficient; use a development build or an EAS/native build. Never put a Supabase service-role or secret key in the app.

## Production scanning

- Individual EAN-13 scanning is available in the live camera view.
- A sheet photo can be taken or selected from the gallery. ML Kit scans multiple EAN-13 barcodes from the still image on-device.
- The scanner pairs each input with the next output below it in the same column. Standalone cuts contribute their own weight to the input. Only confirmed rows contribute to totals.
- Green markers are verified. Yellow means check the sticker. Red marks exclusions. Orange means the independent text pass saw a sticker caption without a corresponding barcode. Check the crop in Review and enter the printed EAN or dismiss a false suggestion. Tapping unmarked bars retries a small region.
- The text pass depends on legible AlHelli branding or field captions. Always compare the count with the sheet.

## Drafts and recovery

Each completed sheet and committed label edit updates the active account’s local draft. Wait for **Saved on device** before closing. Resume a draft from the Batch screen. Drafts include sheet and sticker photos. An offline draft can be inspected with a cached session. Refresh prices before continuing work. Successful cloud saves and explicit draft deletion remove local draft files.

Saved papers support preview and PDF export. Newly deleted papers can be restored on the same device and account from **Recently deleted** for 30 days. Expired recovery copies are cleaned when the archive loads. Uninstalling the app or clearing app data can erase local drafts and recovery copies.

## Finish checks

- Exact repeat images are skipped within a batch. Different sheets with the same list of two or more barcodes need review. Identical EANs at different sticker positions remain distinct.
- Resolve invalid labels, missing pairs, impossible totals, reused positions and invalid or future dates before saving or exporting. Check older dates, unusual paired loss (below 1% or above 30%) and suspected duplicates explicitly.
- The comparison uses up to 40 recent saved papers. A PLU with at least ten previous weights is flagged outside one quarter to four times its median. These thresholds are review prompts only.
- Run the tests and TypeScript checks before publishing. Test camera and storage behavior separately on an Android device.

## Temporary Media in the Android app

Open **Settings → Temporary Files** to upload screenshots, videos, PDFs, ZIP archives and other files for sharing with ChatGPT. This is a separate workspace and does not attach files to production papers or production records. It reuses the existing temporary GitHub media store on the website repository's `main` branch; it does not change Supabase tables or storage. Uploads are publicly accessible while stored, so do not upload confidential workplace media. Photos are limited to 15 MB each and videos and other files to 120 MB each (up to 10 photos, 3 videos and 20 other files per entry. Android users can also choose a folder, including nested folders. Files found inside are added to the same upload list while preserving their relative folder names. The total remains capped at 20 other files per entry.). Media is scheduled for seven-day cleanup. A fine-grained GitHub token with Contents read/write access is required and is held in app memory only.
