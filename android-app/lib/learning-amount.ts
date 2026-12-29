export function parseMilliAmount(value: string): number | null {
  const raw = value.trim().replace(",", ".");
  if (!/^\d{1,3}(?:\.\d{1,3})?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  const result = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  return Number.isSafeInteger(result) ? result : null;
}

export function amountText(draft: string | undefined, amount: number | null) {
  return draft ?? (amount === null ? "" : (amount / 1000).toFixed(3));
}
