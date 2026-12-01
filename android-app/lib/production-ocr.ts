export type OcrLabelCandidate = {
  index: number;
  product: string;
  productCode: string | null;
  weightKg: string | null;
  unitPriceBd: string | null;
  totalBd: string | null;
  packedDate: string | null;
  useByDate: string | null;
  arithmetic: "matches" | "mismatch" | "not-checkable";
  notes: string[];
  rawText: string;
};

const PRODUCT_PATTERNS: Array<{ pattern: RegExp; code: string; name: string }> = [
  { pattern: /PAK(?:ISTAN)?\s+BEEF.*(?:MIN|MINC)/i, code: "6780", name: "Pakistani Beef Minced" },
  { pattern: /PAK(?:ISTAN)?\s+BEEF.*WITHOUT\s+BONE|PAK\s+BEEF\s+WIOUT\s+BONE/i, code: "6781", name: "Pakistani Beef Without Bone" },
  { pattern: /PAK(?:ISTAN)?\s+BEEF.*WITH\s+BONE/i, code: "6777", name: "Pakistani Beef With Bone" },
  { pattern: /ATLANTIC\s+SALMON/i, code: "6376", name: "Atlantic Salmon Fish" },
  { pattern: /SALMON.*FILLET/i, code: "6668", name: "Salmon Fillet Fish (With Skin)" },
  { pattern: /SALMON.*BONE/i, code: "7144", name: "Salmon Fish Bone" }
];

function normalizeDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, digit => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/,/g, ".");
}

function amountAfter(line: string, expression: RegExp): string | null {
  const match = normalizeDigits(line).match(expression);
  if (!match?.[1]) return null;
  const value = match[1].replace(/^\./, "0.");
  return /^\d{1,3}\.\d{3}$/.test(value) ? value : null;
}

function findField(lines: string[], expression: RegExp): string | null {
  for (const line of lines) {
    const value = amountAfter(line, expression);
    if (value) return value;
  }
  return null;
}

function findDate(lines: string[], expression: RegExp): string | null {
  for (const line of lines) {
    const match = normalizeDigits(line).match(expression);
    if (match?.[1]) return match[1].replace(/-/g, "/");
  }
  return null;
}

function priceMatches(weightKg: string | null, rateBd: string | null, totalBd: string | null): boolean | null {
  if (!weightKg || !rateBd || !totalBd) return null;
  const grams = Math.round(Number(weightKg) * 1000);
  const rateFils = Math.round(Number(rateBd) * 1000);
  const totalFils = Math.round(Number(totalBd) * 1000);
  if (![grams, rateFils, totalFils].every(Number.isSafeInteger)) return null;
  const rounded = Math.floor((grams * rateFils + 2500) / 5000) * 5;
  return Math.abs(rounded - totalFils) <= 1;
}

/**
 * Splits OCR text only at recognizable product-heading lines. It deliberately
 * does not pair free-floating numbers or dates with a barcode automatically.
 */
export function parseProductionOcr(text: string): OcrLabelCandidate[] {
  const lines = normalizeDigits(String(text || ""))
    .split(/\r?\n/)
    .map(line => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const groups: Array<{ heading: string; productCode: string | null; productName: string; lines: string[] }> = [];
  for (const line of lines) {
    const product = PRODUCT_PATTERNS.find(item => item.pattern.test(line));
    if (product) {
      groups.push({ heading: line, productCode: product.code, productName: product.name, lines: [line] });
    } else if (groups.length) {
      groups[groups.length - 1].lines.push(line);
    }
  }

  return groups.map((group, index) => {
    const groupLines = group.lines;
    const weightKg = findField(groupLines, /\b(?:WEIGHT|NET\s*WEIGHT|WT)\b[^0-9]{0,36}(\d{1,3}\.\d{3})/i);
    const unitPriceBd = findField(groupLines, /\b(?:UNIT\s*PRICE|PRICE\s*PER\s*KG)\b[^0-9]{0,36}(\d{1,3}\.\d{3})/i);
    const totalBd = findField(groupLines, /\b(?:TOTAL\s*PRICE|TOTAL)\b[^0-9]{0,36}(\d{1,3}\.\d{3})/i);
    const packedDate = findDate(groupLines, /(?:PACK(?:ED)?\s*(?:DATE)?|PRODUCTION\s*DATE)[^0-9]{0,24}(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/i);
    const useByDate = findDate(groupLines, /(?:USE\s*BY|EXP(?:IRY)?\s*DATE|BEST\s*BEFORE)[^0-9]{0,24}(\d{1,2}[/-]\d{1,2}[/-]\d{2,4})/i);
    const arithmetic = priceMatches(weightKg, unitPriceBd, totalBd);
    const notes: string[] = [];
    if (!weightKg) notes.push("Weight not confidently found beside a WEIGHT field.");
    if (!unitPriceBd) notes.push("Unit price not confidently found beside a UNIT PRICE field.");
    if (!totalBd) notes.push("Total not confidently found beside a TOTAL field.");
    if (arithmetic === false) notes.push("Weight × unit price does not match the printed total. Check the OCR readings.");
    if (!packedDate) notes.push("Packed date not found.");
    if (!useByDate) notes.push("Use-by date not found.");
    return {
      index: index + 1,
      product: group.productName,
      productCode: group.productCode,
      weightKg,
      unitPriceBd,
      totalBd,
      packedDate,
      useByDate,
      arithmetic: arithmetic === null ? "not-checkable" : arithmetic ? "matches" : "mismatch",
      notes,
      rawText: groupLines.join("\n")
    };
  });
}
