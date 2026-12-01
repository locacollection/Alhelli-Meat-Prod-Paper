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

export function verifyProductionLabel(entry: LabelEntry, recipe: ProductionRecipe) {
  const decoded = decodeBarcode(entry.barcode, recipe);
  if ("error" in decoded) return { ok: false as const, reason: decoded.error };
  const grams = fixed3(entry.weight);
  if (grams === null || grams < 1 || grams > 10000 || grams % 5 !== 0) {
    return { ok: false as const, reason: "Weight must be between 0.001 and 10.000 kg in 0.005 kg increments." };
  }
  if (decoded.code === recipe.issue.code) {
    return { ok: true as const, code: decoded.code, grams, priceIgnored: true };
  }
  const unit = fixed3(entry.unit);
  const printed = fixed3(entry.printed);
  if (unit === null || unit <= 0) return { ok: false as const, reason: "Enter the unit price printed on this label." };
  if (printed === null || printed !== decoded.price) {
    return { ok: false as const, reason: "Printed total price does not match the barcode." };
  }
  if (roundedPrice(grams, unit) !== decoded.price ||
      encodeFromPrinted(decoded.code, grams, unit) !== decoded.barcode) {
    return { ok: false as const, reason: "Weight, unit price and barcode do not match this sticker." };
  }
  return { ok: true as const, code: decoded.code, grams, unit, printed, priceIgnored: false };
}

export type ProductionTotals = {
  issueGrams: number;
  outputGrams: Record<string, number>;
  wastageGrams: number;
  finishedGrams: number;
  finishedValueFils: number;
  pending: number;
  errors: string[];
  batches: number;
};

export function calculateProduction(entries: LabelEntry[], recipe: ProductionRecipe): ProductionTotals {
  const outputGrams = Object.fromEntries(recipe.outputs.map(p => [p.code, 0])) as Record<string, number>;
  const errors: string[] = [];
  let issueGrams = 0;
  let wastageGrams = 0;
  let finishedValueFils = 0;
  let pending = 0;
  let batches = 0;
  const normalLabels = entries.filter(e => e.kind === "normal");
  const inputGroups = new Map<string, LabelEntry[]>();

  for (const entry of entries) {
    const verified = verifyProductionLabel(entry, recipe);
    if (!entry.confirmed || !verified.ok) {
      pending++;
      errors.push("Label " + (entries.indexOf(entry) + 1) + ": " +
        (!verified.ok ? verified.reason : "Confirm this label before calculating."));
      continue;
    }
    if (entry.kind === "normal") {
      if (verified.code === recipe.issue.code) {
        errors.push("Recipe input label must be recorded in an input batch.");
        continue;
      }
      outputGrams[verified.code] = (outputGrams[verified.code] || 0) + verified.grams;
      if (!verified.priceIgnored && "printed" in verified) finishedValueFils += verified.printed ?? 0;
    } else {
      const group = inputGroups.get(entry.sheetId) || [];
      group.push(entry);
      inputGroups.set(entry.sheetId, group);
    }
  }

  for (const [sheetId, group] of inputGroups) {
    let currentInput: number | null = null;
    let currentOutputs: Record<string, number> = {};
    let outputCount = 0;
    const finishBatch = () => {
      if (currentInput === null) return;
      const finished = Object.values(currentOutputs).reduce((sum, n) => sum + n, 0);
      if (outputCount !== 1) errors.push("Input batch " + sheetId + " needs exactly one finished-product label per input.");
      else if (finished > currentInput) errors.push("Input batch " + sheetId + " has more finished weight than input.");
      else {
        issueGrams += currentInput;
        wastageGrams += currentInput - finished;
        for (const [code, grams] of Object.entries(currentOutputs)) outputGrams[code] += grams;
        batches++;
      }
    };
    for (const entry of group) {
      const verified = verifyProductionLabel(entry, recipe);
      if (!verified.ok || !entry.confirmed) continue;
      if (verified.code === recipe.issue.code) {
        finishBatch();
        currentInput = verified.grams;
        currentOutputs = {};
        outputCount = 0;
      } else if (currentInput === null) {
        errors.push("Input batch " + sheetId + " has an output before its input label.");
      } else {
        outputCount++;
        currentOutputs[verified.code] = (currentOutputs[verified.code] || 0) + verified.grams;
        if (!verified.priceIgnored && "printed" in verified) finishedValueFils += verified.printed ?? 0;
      }
    }
    finishBatch();
  }

  for (const entry of normalLabels) {
    if (entry.confirmed) continue;
  }
  const finishedGrams = Object.values(outputGrams).reduce((sum, n) => sum + n, 0);
  return { issueGrams: issueGrams + normalLabels.reduce((sum, e) => {
    const v = verifyProductionLabel(e, recipe);
    return v.ok && e.confirmed && v.code !== recipe.issue.code ? sum + v.grams : sum;
  }, 0), outputGrams, wastageGrams, finishedGrams, finishedValueFils, pending, errors, batches };
}
