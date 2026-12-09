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
- Photo scanning currently accepts normal output labels only. If a recipe-input barcode is found, the entire photo is rejected so an input/output pair cannot be calculated in the wrong order.
- Detected output labels are added as unconfirmed entries. A unique weight and unit-price combination may be inferred from the saved recipe's historical rates and the barcode's encoded total. Ambiguous values remain blank for manual correction.
- Staff must compare each label with its physical sticker and explicitly confirm it. Only confirmed labels contribute to production totals.
- Input-to-output batch sheets must still be scanned one sticker at a time so the physical pairing order is preserved.

## Current limitations

- The photo scanner does not yet provide manual region selection, label OCR, or ordered input/output pairing.
- Completed production papers can be saved to the existing `meat_production_papers` table under the signed-in staff account. The app uses the table's existing per-user RLS policies and does not upload sticker photos.
- Production paper PDF export is available. Browsing and reopening saved paper history in the Android app is not implemented yet.
- A successful TypeScript workflow check does not replace an Android native build or physical-device test. Those remain required before operational use.

The Android release workflow runs a standalone release APK build on pushes to the android-native-app branch. The Temporary Files screen lists photo links instead of automatically decoding every full-resolution image, reducing memory use on Android devices.


## Temporary Media in the Android app

Open **Settings → Temporary Files** to upload screenshots, videos, PDFs, ZIP archives and other files for sharing with ChatGPT. This is a separate workspace and does not attach files to production papers or production records. It reuses the existing temporary GitHub media store on the website repository's `main` branch; it does not change Supabase tables or storage. Uploads are publicly accessible while stored, so do not upload confidential workplace media. Photos are limited to 15 MB each and videos and other files to 120 MB each (up to 10 photos, 3 videos and 20 other files per entry. Android users can also choose a folder, including nested folders. Files found inside are added to the same upload list while preserving their relative folder names. The total remains capped at 20 other files per entry.). Media is scheduled for seven-day cleanup. A fine-grained GitHub token with Contents read/write access is required and is held in app memory only.
