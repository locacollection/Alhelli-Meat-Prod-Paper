# Android Production Paper parity plan

Source of truth: the website Production Paper scanner on `main`. Android-only work stays on `android-native-app`; do not merge into `main`.

## Current gaps
- Android photo scanning runs barcode and OCR against the entire sheet, then adds bare barcode entries. It doesn't retain a crop for each detected sticker or associate OCR spatially with a barcode.
- Input/recipe-issue sheets are blocked in photo scanning and must be scanned one sticker at a time.
- The label list only shows text; it has no crop/reference image for each barcode.
- Labels with missing inferred weight/unit/total cannot be confirmed until manually edited.
- Production totals, save, and PDF export exist, but require every label confirmed and correct input/output batch pairing.

## Website workflow to port
- Detect EAN-13 regions with coordinates; deduplicate repeated codes only when detections are spatially nearby (identical stickers remain separate entries).
- Show scan overlay markers and review individual labels.
- Crop a label reference around each barcode using website-relative geometry, avoiding adjacent labels; allow user crop replacement and OCR reread.
- Decode label price, validate internal digits, and infer weight/unit only when the catalog yields a unique candidate. Ambiguous values remain review-required.
- Support normal output labels and recipe input sheets, preserving sheet/batch IDs and physical order. Review input/output pairing and reverse-pair suggestions.
- Confirm/edit/remove labels individually, then calculate Recipe Issue, Recipe GRN outputs, wastage, finished value and batch totals.
- Generate preview, save to Supabase, and export/share the A4 PDF.

## Android implementation stages
1. Replace the full-sheet OCR/barcode pipeline with coordinate-bearing barcode detection. Verify API return shape on Android and preserve image coordinate scaling/cropping.
2. Add native crop generation for each barcode region, store crop URI per label, and render a tappable crop/reference thumbnail on label cards. Do not store full-sheet images in the database.
3. OCR each crop independently and populate weight/unit/total/date/product only when confidence and barcode arithmetic agree. Keep uncertain values editable and visibly pending.
4. Implement input sheet/order and pairing workflow equivalent to website. Never auto-pair labels across uncertain ordering.
5. Align review grouping, production calculations and final paper preview/save/PDF with website. Add parity tests for barcode validation, duplicate labels, batch pairing, totals and paper validation.
6. Run typecheck, automated tests, Android build and on-device checks. OTA updates may only ship JS-compatible changes; native dependencies/crop capabilities require a new APK.

## Acceptance criteria
- Every detected barcode becomes an individual label card with its own crop/reference image.
- The user can inspect, edit, confirm or remove every label. Confirmation is disabled until required printed fields validate.
- Repeated identical barcodes on different physical stickers are preserved.
- Input sheets can be captured and reviewed in physical order, with each input batch paired and validated.
- The completed production paper totals reconcile exactly: input weight = finished weight + wastage.
- Preview, database save and PDF export use the same validated calculation payload.
- Website `main` remains unchanged.
