import BarcodeScanning from "@react-native-ml-kit/barcode-scanning";
import * as ImageManipulator from "expo-image-manipulator";

type Bounds = { x: number; y: number; width: number; height: number };
type DetectedBarcode = { format: number; value?: string | null; rawValue?: string | null; boundingBox?: Bounds | null };
export type CroppedSheetLabel = { barcode: string; photoUri: string };
export type SheetBarcodeBounds = Bounds;
export type SheetScanProgress =
  | { phase: "detected"; detections: Array<{ barcode: string; bounds: Bounds }> }
  | { phase: "cropping"; current: number; total: number; barcode: string; bounds: Bounds };

function readDetections(uri: string): Promise<DetectedBarcode[]> {
  return BarcodeScanning.scan(uri) as Promise<DetectedBarcode[]>;
}
function overlapsSameBarcode(a: Bounds, b: Bounds): boolean {
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2, by = b.y + b.height / 2;
  const threshold = Math.max(a.width, a.height, b.width, b.height) * 0.4;
  return Math.hypot(ax - bx, ay - by) < threshold;
}

/**
 * Mirrors the website's BarcodeLabelOCR.labelCropRegion geometry. The crop is
 * anchored on the EAN, expanded to cover the full printed sticker, then split
 * at the midpoint to neighbouring barcodes. Near-duplicate detections never
 * shrink a label to a thin strip.
 */
function labelCropRegion(imageWidth: number, imageHeight: number, box: Bounds, otherBoxes: Bounds[]) {
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  const realWidth = Math.max(1, Number(box.width));
  const width = Math.max(realWidth, Math.min(imageWidth * 0.075, imageHeight * 0.11));
  const raw = {
    x: clamp(Math.floor(box.x - 0.38 * width), 0, imageWidth),
    y: clamp(Math.floor(box.y - 1.68 * width), 0, imageHeight),
    right: clamp(Math.ceil(box.x + 2.73 * width), 0, imageWidth),
    bottom: clamp(Math.ceil(box.y + Math.max(box.height, 0.46 * width)), 0, imageHeight)
  };
  let { x, y, right, bottom } = raw;
  const centerX = box.x + realWidth / 2;
  const centerY = box.y + box.height / 2;
  for (const other of otherBoxes) {
    if (other === box || !(other.width > 0) || !(other.height > 0) ||
      !Number.isFinite(other.x) || !Number.isFinite(other.y)) continue;
    const otherWidth = Number(other.width), otherHeight = Number(other.height);
    const otherCenterX = other.x + otherWidth / 2;
    const otherCenterY = other.y + otherHeight / 2;
    const deltaX = otherCenterX - centerX, deltaY = otherCenterY - centerY;
    if (Math.abs(deltaX) < Math.max(realWidth, otherWidth) * 0.62 &&
      Math.abs(deltaY) < Math.max(width, otherWidth) * 0.55) continue;
    if (Math.abs(deltaX) < Math.max(realWidth, otherWidth) * 0.92) {
      if (other.y + otherHeight < box.y - Math.max(6, box.height * 0.75)) {
        const top = clamp(Math.ceil(other.y + otherHeight + 4), 0, imageHeight);
        if (top > y) y = top;
      }
      if (other.y > box.y + Math.max(6, box.height * 0.75)) {
        const edge = clamp(Math.floor(other.y - 4), 0, imageHeight);
        if (edge < bottom) bottom = edge;
      }
    }
    const sameRow = Math.abs(deltaY) < Math.max(width * 0.6, box.height * 3, otherHeight * 3);
    const separateColumns = Math.abs(deltaX) > Math.max(realWidth, otherWidth) * 1.3;
    if (sameRow && separateColumns) {
      const edge = (centerX + otherCenterX) / 2;
      if (deltaX < 0 && edge > x) x = clamp(Math.ceil(edge + 4), 0, imageWidth);
      else if (deltaX > 0 && edge < right) right = clamp(Math.floor(edge - 4), 0, imageWidth);
    }
  }
  const baseWidth = Math.max(1, raw.right - raw.x);
  const baseHeight = Math.max(1, raw.bottom - raw.y);
  let recovered = false;
  if (right - x < Math.min(baseWidth, Math.max(realWidth * 1.85, width * 1.55))) {
    x = raw.x; right = raw.right; recovered = true;
  }
  if (bottom - y < Math.min(baseHeight, Math.max(width * 0.93, box.height * 2.5))) {
    y = raw.y; bottom = raw.bottom; recovered = true;
  }
  if (right <= x + 1) { x = raw.x; right = raw.right; recovered = true; }
  if (bottom <= y + 1) { y = raw.y; bottom = raw.bottom; recovered = true; }
  x = clamp(x, 0, Math.max(0, imageWidth - 1));
  y = clamp(y, 0, Math.max(0, imageHeight - 1));
  right = clamp(right, x + 1, imageWidth);
  bottom = clamp(bottom, y + 1, imageHeight);
  return { originX: x, originY: y, width: right - x, height: bottom - y, recovered };
}

/** Scans the full image and four tiles, maps tile coordinates back to the sheet,
 * deduplicates overlapping detections, and crops one complete sticker per barcode.
 */
export async function scanAndCropSheetLabels(
  uri: string,
  imageWidth: number,
  imageHeight: number,
  onProgress?: (progress: SheetScanProgress) => void,
  expectedPrefix?: string,
  exifOrientation = 1
): Promise<CroppedSheetLabel[]> {
  if (imageWidth <= 0 || imageHeight <= 0) return [];
  // Normalize EXIF orientation before ML Kit reports barcode coordinates.
  // Cropping then uses the same upright pixel coordinate space as detection.
  const orientationActions: ImageManipulator.Action[] = [];
  switch (Number(exifOrientation)) {
    case 2: orientationActions.push({ flip: ImageManipulator.FlipType.Horizontal }); break;
    case 3: orientationActions.push({ rotate: 180 }); break;
    case 4: orientationActions.push({ flip: ImageManipulator.FlipType.Vertical }); break;
    case 5:
      orientationActions.push({ rotate: 90 });
      orientationActions.push({ flip: ImageManipulator.FlipType.Horizontal });
      break;
    case 6: orientationActions.push({ rotate: 90 }); break;
    case 7:
      orientationActions.push({ rotate: 270 });
      orientationActions.push({ flip: ImageManipulator.FlipType.Horizontal });
      break;
    case 8: orientationActions.push({ rotate: 270 }); break;
  }
  let scanUri = uri;
  let uprightWidth = imageWidth;
  let uprightHeight = imageHeight;
  if (orientationActions.length) {
    const upright = await ImageManipulator.manipulateAsync(uri, orientationActions, {
      compress: 1, format: ImageManipulator.SaveFormat.JPEG
    });
    scanUri = upright.uri;
    uprightWidth = upright.width;
    uprightHeight = upright.height;
  }
  imageWidth = uprightWidth;
  imageHeight = uprightHeight;
  const scanOrientation = async (sourceUri: string, sourceWidth: number, sourceHeight: number) => {
    const detections: Array<{ barcode: string; bounds: Bounds }> = [];
    const addDetections = async (tileUri: string, offsetX: number, offsetY: number, scaleX: number, scaleY: number) => {
      const items = await readDetections(tileUri);
      for (const item of items) {
        if (item.format !== 32) continue;
        const barcode = String(item.rawValue || item.value || "").replace(/\s/g, "");
        const box = item.boundingBox;
        if (!/^\d{13}$/.test(barcode) || (expectedPrefix && !barcode.startsWith(expectedPrefix)) || !box || !Number.isFinite(box.x) || !Number.isFinite(box.y) || box.width <= 0 || box.height <= 0) continue;
        const bounds = { x: offsetX + box.x * scaleX, y: offsetY + box.y * scaleY, width: box.width * scaleX, height: box.height * scaleY };
        if (!detections.some(existing => existing.barcode === barcode && overlapsSameBarcode(existing.bounds, bounds))) detections.push({ barcode, bounds });
      }
    };
    await addDetections(sourceUri, 0, 0, 1, 1);
    for (let row = 0; row < 2; row++) for (let column = 0; column < 2; column++) {
      const originX = Math.floor(column * sourceWidth / 2), originY = Math.floor(row * sourceHeight / 2);
      const width = Math.max(1, Math.ceil((column + 1) * sourceWidth / 2) - originX);
      const height = Math.max(1, Math.ceil((row + 1) * sourceHeight / 2) - originY);
      try {
        const tile = await ImageManipulator.manipulateAsync(sourceUri, [{ crop: { originX, originY, width, height } }], { compress: 1, format: ImageManipulator.SaveFormat.JPEG });
        await addDetections(tile.uri, originX, originY, width / tile.width, height / tile.height);
      } catch { /* Continue with other tiles. */ }
    }
    const horizontal = detections.filter(item => item.bounds.width >= item.bounds.height * 1.15).length;
    const vertical = detections.filter(item => item.bounds.height >= item.bounds.width * 1.15).length;
    return { uri: sourceUri, width: sourceWidth, height: sourceHeight, detections, score: detections.length * 100 + horizontal * 10 - vertical * 10 };
  };
  // Try all quarter-turns. Prefer the orientation in which the EANs are
  // horizontal; label crops are defined relative to a horizontal barcode.
  const candidates = [];
  let orientedUri = scanUri, orientedWidth = imageWidth, orientedHeight = imageHeight;
  for (const degrees of [0, 90, 270, 180]) {
    try {
      let candidateUri = scanUri, candidateWidth = imageWidth, candidateHeight = imageHeight;
      if (degrees) {
        const rotated = await ImageManipulator.manipulateAsync(scanUri, [{ rotate: degrees }], { compress: 1, format: ImageManipulator.SaveFormat.JPEG });
        candidateUri = rotated.uri; candidateWidth = rotated.width; candidateHeight = rotated.height;
      }
      const candidate = await scanOrientation(candidateUri, candidateWidth, candidateHeight);
      candidates.push(candidate);
    } catch { /* Try the remaining orientations. */ }
  }
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  const detections = best?.detections ?? [];
  if (best) { orientedUri = best.uri; orientedWidth = best.width; orientedHeight = best.height; }
  imageWidth = orientedWidth; imageHeight = orientedHeight;
  const cropped: CroppedSheetLabel[] = [];
  const allBounds = detections.map(item => item.bounds);
  onProgress?.({ phase: "detected", detections: detections.map(item => ({ barcode: item.barcode, bounds: item.bounds })) });
  for (let index = 0; index < detections.length; index++) {
    const detection = detections[index];
    onProgress?.({ phase: "cropping", current: index + 1, total: detections.length, barcode: detection.barcode, bounds: detection.bounds });
    const crop = labelCropRegion(imageWidth, imageHeight, detection.bounds, allBounds);
    try {
      const sticker = await ImageManipulator.manipulateAsync(orientedUri, [{ crop: { originX: crop.originX, originY: crop.originY, width: crop.width, height: crop.height } }], { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG });
      cropped.push({ barcode: detection.barcode, photoUri: sticker.uri });
    } catch { /* Never attach the full sheet as a fallback crop. */ }
  }
  return cropped;
}
