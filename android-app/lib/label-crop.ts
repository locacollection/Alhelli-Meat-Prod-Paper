type Bounds = { x: number; y: number; width: number; height: number };

export function labelCropRegion(imageWidth: number, imageHeight: number, box: Bounds, otherBoxes: Bounds[],possible=false) {
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  const realWidth = Math.max(1, Number(box.width));
  const width = Math.max(realWidth, Math.min(imageWidth * 0.075, imageHeight * 0.11));
  const raw = {
    x: clamp(Math.floor(box.x - 0.38 * width), 0, imageWidth),
    y: clamp(Math.floor(box.y - 1.68 * width), 0, imageHeight),
    right: clamp(Math.ceil(box.x + 2.73 * width), 0, imageWidth),
    bottom: clamp(Math.ceil(box.y + Math.max(box.height, (possible ? .68 : .46) * width)), 0, imageHeight)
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
      // The EAN sits at the left of the sticker. Splitting between EAN
      // centres cuts through the printed price. Reserve the next sticker's
      // left margin, keeping the split inside the gap between the bars.
      const left = deltaX > 0 ? box : other;
      const next = deltaX > 0 ? other : box;
      const end = left.x + left.width;
      const edge = Math.max((end + next.x) / 2, next.x - 0.30 * next.width);
      if (deltaX < 0 && edge > x) x = clamp(Math.ceil(edge + 4), 0, imageWidth);
      else if (deltaX > 0 && edge < right) right = clamp(Math.floor(edge - 4), 0, imageWidth);
    }
  }
  // Never expand back across a neighbouring barcode to recover a larger
  // thumbnail. A narrow crop is safer than including another product label.
  if (right <= x + 1) { x = raw.x; right = Math.min(raw.right, raw.x + Math.max(2, realWidth * 1.4)); }
  if (bottom <= y + 1) { y = raw.y; bottom = Math.min(raw.bottom, raw.y + Math.max(2, box.height * 1.4)); }
  x = clamp(x, 0, Math.max(0, imageWidth - 1));
  y = clamp(y, 0, Math.max(0, imageHeight - 1));
  right = clamp(right, x + 1, imageWidth);
  bottom = clamp(bottom, y + 1, imageHeight);
  return { originX: x, originY: y, width: right - x, height: bottom - y };
}
