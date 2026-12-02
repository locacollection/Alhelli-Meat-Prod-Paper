export type RecipeProduct = { code: string; name: string; rate?: number };
export type ProductionRecipe = {
  id: string;
  name: string;
  issue: RecipeProduct;
  outputs: RecipeProduct[];
  rates: Record<string, number[]>;
};
export type LabelEntry = {
  id: string;
  barcode: string;
  weight: string;
  unit: string;
  printed: string;
  kind: "normal" | "input";
  sheetId: string;
  confirmed: boolean;
  error?: string;
  photoUri?: string;
  sheetColumn?: number;
  sheetRow?: number;
  sheetY?: number;
  sheetOrder?: number;
};
export type DecodedBarcode = { code: string; price: number; barcode: string } | { error: string };

const fivePlus = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9];
const twoMinus = [0, 2, 4, 6, 8, 9, 1, 3, 5, 7];
const fiveMinus = [0, 5, 9, 4, 8, 3, 7, 2, 6, 1];
const inverseFiveMinus = [0, 9, 7, 5, 3, 1, 8, 6, 4, 2];

export function fixed3(value: string | number): number | null {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\d{1,2}(?:\.\d{1,3})?$/.test(text)) return null;
  const [whole, decimal = ""] = text.split(".");
  return Number(whole) * 1000 + Number(decimal.padEnd(3, "0"));
}

export function formatKg(grams: number): string {
  return (grams / 1000).toFixed(3);
}

export function formatMoney(fils: number): string {
  return (fils / 1000).toFixed(3);
}

function checkDigit(twelve: string): number | null {
  if (!/^\d{12}$/.test(twelve)) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(twelve[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - sum % 10) % 10;
}

function priceVerifier(price: number): number | null {
  if (!Number.isInteger(price) || price < 0 || price > 99999) return null;
  const digits = String(price).padStart(5, "0");
  let total = 0;
  const maps = [fivePlus, twoMinus, fiveMinus, fivePlus, twoMinus];
  for (let i = 0; i < 5; i++) total += maps[i][Number(digits[i])];
  return inverseFiveMinus[(10 - total % 10) % 10];
}

export function decodeBarcode(raw: string, recipe: ProductionRecipe): DecodedBarcode {
  const barcode = String(raw || "").replace(/\s/g, "");
  if (!/^\d{13}$/.test(barcode)) return { error: "Barcode must contain exactly 13 digits." };
  const allowed = [recipe.issue, ...recipe.outputs].some(p => p.code === barcode.slice(2, 6));
  if (!barcode.startsWith("96") || !allowed) {
    return { error: "Barcode PLU does not belong to the selected recipe." };
  }
  if (Number(barcode[12]) !== checkDigit(barcode.slice(0, 12))) {
    return { error: "EAN-13 check digit is incorrect." };
  }
  const price = Number(barcode.slice(7, 12));
  if (priceVerifier(price) !== Number(barcode[6])) {
    return { error: "Barcode price-verification digit is incorrect." };
  }
  return { code: barcode.slice(2, 6), price, barcode };
}

export function roundedPrice(grams: number, unitFils: number): number {
  return Math.floor((grams * unitFils + 2500) / 5000) * 5;
}

export function encodeFromPrinted(code: string, grams: number, unitFils: number): string | null {
  if (!/^\d{4}$/.test(code) || !Number.isSafeInteger(grams) || grams < 1 ||
      grams > 10000 || !Number.isSafeInteger(unitFils) || unitFils <= 0) return null;
  const price = roundedPrice(grams, unitFils);
  const verifier = priceVerifier(price);
  if (verifier === null || price > 99999) return null;
  const first12 = "96" + code + String(verifier) + String(price).padStart(5, "0");
  return first12 + String(checkDigit(first12));
}

export function inferOutputValues(barcode: string, recipe: ProductionRecipe) {
  const decoded = decodeBarcode(barcode, recipe);
  if ("error" in decoded || decoded.code === recipe.issue.code) {
    return { weight: "", unit: "", printed: "" };
  }
  const rates = [...new Set(recipe.rates[decoded.code] ?? [])]
    .filter(rate => Number.isInteger(rate) && rate > 0);
  const candidates: Array<{ grams: number; rate: number }> = [];
  for (const rate of rates) {
    for (let grams = 5; grams <= 10000; grams += 5) {
      if (roundedPrice(grams, rate) === decoded.price &&
          encodeFromPrinted(decoded.code, grams, rate) === decoded.barcode) {
        candidates.push({ grams, rate });
        if (candidates.length > 1) return { weight: "", unit: "", printed: "" };
      }
    }
  }
  if (candidates.length !== 1) return { weight: "", unit: "", printed: "" };
  return {
    weight: formatKg(candidates[0].grams),
    unit: formatMoney(candidates[0].rate),
    printed: formatMoney(decoded.price)
  };
}

export function inferOutputUnitPrice(barcode: string, grams: number, recipe: ProductionRecipe): number | null {
  const decoded = decodeBarcode(barcode, recipe);
  if ("error" in decoded || decoded.code === recipe.issue.code ||
      !Number.isSafeInteger(grams) || grams < 1 || grams > 10000 || grams % 5 !== 0) return null;
  const rates = [...new Set(recipe.rates[decoded.code] ?? [])]
    .filter(rate => Number.isInteger(rate) && rate > 0);
  const matches = rates.filter(rate =>
    roundedPrice(grams, rate) === decoded.price &&
    encodeFromPrinted(decoded.code, grams, rate) === decoded.barcode
  );
  return matches.length === 1 ? matches[0] : null;
}

export function verifyProductionLabel(entry: LabelEntry, recipe: ProductionRecipe) {
  const decoded = decodeBarcode(entry.barcode, recipe);
  if ("error" in decoded) return { ok: false as const, reason: decoded.error };

  if (decoded.code === recipe.issue.code) {
    const grams = fixed3(entry.weight);
    if (grams === null || grams < 1 || grams > 10000 || grams % 5 !== 0) {
      return { ok: false as const, reason: "Input weight must be between 0.005 and 10.000 kg in 0.005 kg increments." };
    }
    return { ok: true as const, code: decoded.code, grams, priceIgnored: true };
  }

  // Confirmation must be based on exactly one barcode-derived weight AND
  // exactly one saved unit-price version. A typed or OCR-read weight must
  // never select one candidate from an otherwise ambiguous barcode.
  const inferred = inferOutputValues(entry.barcode, recipe);
  if (!inferred.weight || !inferred.unit || !inferred.printed) {
    return {
      ok: false as const,
      reason: "Confirmation blocked: this barcode matches more than one saved unit-price/weight combination for this PLU. Correct the saved price versions so exactly one match remains."
    };
  }

  const grams = fixed3(entry.weight);
  const unit = fixed3(entry.unit);
  const printed = fixed3(entry.printed);
  if (grams !== fixed3(inferred.weight) ||
      unit !== fixed3(inferred.unit) ||
      printed !== fixed3(inferred.printed)) {
    return {
      ok: false as const,
      reason: "Confirmation blocked: the weight, unit price and total must exactly match the single combination calculated from this barcode and the saved price versions."
    };
  }
  return { ok: true as const, code: decoded.code, grams: grams as number, unit: unit as number, printed: printed as number, priceIgnored: false };
}

export type ProductionTotals = {
  issueGrams: number;
  outputGrams: Record<string, number>;
  pairedOutputGrams: number;
  wastageGrams: number;
  finishedGrams: number;
  finishedValueFils: number;
  pending: number;
  errors: string[];
  batches: number;
};

export function calculateProduction(entries: LabelEntry[], recipe: ProductionRecipe): ProductionTotals {
  const outputGrams = Object.fromEntries(recipe.outputs.map(product => [product.code, 0])) as Record<string, number>;
  const errors: string[] = [];
  let issueGrams = 0, pairedOutputGrams = 0, wastageGrams = 0, finishedValueFils = 0, pending = 0, batches = 0;
  const valid: Array<{ entry: LabelEntry; code: string; grams: number; confirmed: boolean; printed?: number }> = [];

  entries.forEach((entry, index) => {
    const verified = verifyProductionLabel(entry, recipe);
    if (!verified.ok) {
      pending++;
      errors.push("Label " + (index + 1) + ": " + verified.reason);
      return;
    }
    if (!entry.confirmed) {
      pending++;
      errors.push("Label " + (index + 1) + ": Confirm this label before calculating.");
    }
    valid.push({ entry, code: verified.code, grams: verified.grams, confirmed: entry.confirmed,
      printed: "printed" in verified ? verified.printed : undefined });
    if (entry.confirmed && verified.code !== recipe.issue.code) {
      outputGrams[verified.code] = (outputGrams[verified.code] || 0) + verified.grams;
      finishedValueFils += verified.printed ?? 0;
    }
  });

  // Pair the recipe input with the first recipe output below it in the same
  // column of the same sheet. Vertical gaps are allowed; labels are not.
  const columns = new Map<string, typeof valid>();
  for (const item of valid) {
    if (item.code === recipe.issue.code && (!item.entry.sheetId || item.entry.sheetColumn === undefined)) {
      errors.push("Input label " + item.entry.barcode + " needs a sheet and column position so its output can be matched below it.");
      continue;
    }
    if (!item.entry.sheetId || item.entry.sheetColumn === undefined) continue;
    const key = item.entry.sheetId + "::" + item.entry.sheetColumn;
    const group = columns.get(key) ?? [];
    group.push(item);
    columns.set(key, group);
  }

  for (const [columnKey, group] of columns) {
    group.sort((a, b) => {
      const ay = a.entry.sheetY ?? a.entry.sheetRow ?? a.entry.sheetOrder ?? Number(a.entry.id);
      const by = b.entry.sheetY ?? b.entry.sheetRow ?? b.entry.sheetOrder ?? Number(b.entry.id);
      return ay - by || (a.entry.sheetOrder ?? 0) - (b.entry.sheetOrder ?? 0);
    });
    let waitingInput: typeof group[number] | null = null;
    for (const item of group) {
      if (item.code === recipe.issue.code) {
        if (waitingInput) errors.push("Input label " + waitingInput.entry.barcode + " in " + columnKey + " has no output label below it before the next input.");
        waitingInput = item;
        continue;
      }
      if (!waitingInput) continue;
      if (waitingInput.confirmed && item.confirmed) {
        if (item.grams > waitingInput.grams) {
          errors.push("Output " + item.entry.barcode + " is heavier than its paired input " + waitingInput.entry.barcode + ".");
        } else {
          issueGrams += waitingInput.grams;
          pairedOutputGrams += item.grams;
          wastageGrams += waitingInput.grams - item.grams;
          batches++;
        }
      }
      waitingInput = null;
    }
    if (waitingInput) errors.push("Input label " + waitingInput.entry.barcode + " has no output label below it in the same column. Add the matching recipe output label to complete this pair.");
  }

  const finishedGrams = Object.values(outputGrams).reduce((sum, grams) => sum + grams, 0);
  return { issueGrams, outputGrams, pairedOutputGrams, wastageGrams, finishedGrams, finishedValueFils, pending, errors, batches };
}
