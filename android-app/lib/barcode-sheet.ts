import BarcodeScanning from "@react-native-ml-kit/barcode-scanning";
import * as ImageManipulator from "expo-image-manipulator";

type Bounds = { x: number; y: number; width: number; height: number };
type DetectedBarcode = { format: number; value?: string | null; rawValue?: string | null; boundingBox?: Bounds | null };
export type CroppedSheetLabel = { barcode: string; photoUri: string };

function readDetections(uri: string): Promise<DetectedBarcode[]> {
  return BarcodeScanning.scan(uri) as Promise<DetectedBarcode[]>;
}
function overlapsSameBarcode(a: Bounds, b: Bounds): boolean {
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2, by = b.y + b.height / 2;
  const threshold = Math.max(a.width, a.height, b.width, b.height) * 0.4;
  return Math.hypot(ax - bx, ay - by) < threshold;
}

/** Scans the full image and four tiles, maps tile coordinates back to the sheet,
 * deduplicates overlapping detections, and saves one padded image crop per label.
 */
export async function scanAndCropSheetLabels(uri: string, imageWidth: number, imageHeight: number): Promise<CroppedSheetLabel[]> {
  if (imageWidth <= 0 || imageHeight <= 0) return [];
  const detections: Array<{ barcode: string; bounds: Bounds }> = [];
  const addDetections = async (scanUri: string, offsetX: number, offsetY: number, scaleX: number, scaleY: number) => {
    const items = await readDetections(scanUri);
    for (const item of items) {
      if (item.format !== 32) continue;
      const barcode = String(item.rawValue || item.value || "").replace(/\s/g, "");
      const box = item.boundingBox;
      if (!/^\d{13}$/.test(barcode) || !box || !Number.isFinite(box.x) || !Number.isFinite(box.y) || box.width <= 0 || box.height <= 0) continue;
      const bounds = { x: offsetX + box.x * scaleX, y: offsetY + box.y * scaleY, width: box.width * scaleX, height: box.height * scaleY };
      if (!detections.some(existing => existing.barcode === barcode && overlapsSameBarcode(existing.bounds, bounds))) detections.push({ barcode, bounds });
    }
  };
  await addDetections(uri, 0, 0, 1, 1);
  for (let row = 0; row < 2; row++) for (let column = 0; column < 2; column++) {
    const originX = Math.floor(column * imageWidth / 2), originY = Math.floor(row * imageHeight / 2);
    const width = Math.max(1, Math.ceil((column + 1) * imageWidth / 2) - originX);
    const height = Math.max(1, Math.ceil((row + 1) * imageHeight / 2) - originY);
    try {
      const tile = await ImageManipulator.manipulateAsync(uri, [{ crop: { originX, originY, width, height } }], { compress: 1, format: ImageManipulator.SaveFormat.JPEG });
      await addDetections(tile.uri, originX, originY, width / tile.width, height / tile.height);
    } catch { /* Continue with other tiles. */ }
  }
  const cropped: CroppedSheetLabel[] = [];
  for (const detection of detections) {
    const box = detection.bounds;
    // Retail stickers are wider than the barcode itself. Keep the barcode near
    // the left side of the crop and include the full right-hand price/date column.
    const cropWidth = Math.max(1, Math.round(box.width * 3.6));
    const cropHeight = Math.max(1, Math.round(box.height * 6));
    const originX = Math.max(0, Math.floor(box.x - box.width * 0.08));
    const originY = Math.max(0, Math.floor(box.y - box.height * 2.7));
    const right = Math.min(imageWidth, originX + cropWidth), bottom = Math.min(imageHeight, originY + cropHeight);
    const safeX = Math.min(originX, Math.max(0, imageWidth - 1)), safeY = Math.min(originY, Math.max(0, imageHeight - 1));
    try {
      const sticker = await ImageManipulator.manipulateAsync(uri, [{ crop: { originX: safeX, originY: safeY, width: Math.max(1, right - safeX), height: Math.max(1, bottom - safeY) } }], { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG });
      cropped.push({ barcode: detection.barcode, photoUri: sticker.uri });
    } catch { /* Never attach the full sheet as a fallback crop. */ }
  }
  return cropped;
}
