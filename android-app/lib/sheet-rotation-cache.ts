export type SheetQuarterTurn = 0 | 1 | 2 | 3;

/** Rotated sheet files depend only on the source image and its orientation.
 * Reuse each orientation across all sticker crops in the current scan. */
export function createSheetRotationCache<T>(
  upright: T,
  rotate: (turn: Exclude<SheetQuarterTurn, 0>) => Promise<T>
): (turn: SheetQuarterTurn) => Promise<T> {
  const rotations = new Map<SheetQuarterTurn, Promise<T>>();
  rotations.set(0, Promise.resolve(upright));
  return (turn) => {
    const cached = rotations.get(turn);
    if (cached) return cached;
    if (turn === 0) return Promise.resolve(upright);
    const pending = Promise.resolve().then(() => rotate(turn)).catch(error => {
      // A failed rotation can be retried for the next sticker.
      rotations.delete(turn);
      throw error;
    });
    rotations.set(turn, pending);
    return pending;
  };
}
