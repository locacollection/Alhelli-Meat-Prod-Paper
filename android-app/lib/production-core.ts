import { decodeLearningBarcodePrice, roundedLearningPrice } from "./barcode-learning-core";

export type RecipeProduct = { code: string; name: string; rate?: number };
export type ProductionPriceVersion = {
  id: string;
  unitPriceFils: number;
  weightStepGrams: number;
  roundingFils: number;
  barcodePrefix: string;
  patternMode: string;
};
export type ProductionRecipe = {
  id: string;
  name: string;
  issue: RecipeProduct;
  outputs: RecipeProduct[];
  priceVersions: Record<string, ProductionPriceVersion[]>;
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
export type DecodedBarcode = { code: string; barcode: string } | { error: string };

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

/** Validate the EAN-13 envelope and identify the recipe PLU.
 * The saved price-version configuration, not a hard-coded layout, decodes the total. */
export function decodeBarcode(raw: string, recipe: ProductionRecipe): DecodedBarcode {
  const barcode = String(raw || "").replace(/[\s-]/g, "");
  if (!/^\d{13}$/.test(barcode)) return { error: "Barcode must contain exactly 13 digits." };
  const code = barcode.slice(2, 6);
  const allowed = [recipe.issue, ...recipe.outputs].some(product => product.code === code);
  if (!barcode.startsWith("96") || !allowed) {
    return { error: "Barcode PLU does not belong to the selected recipe." };
  }
  if (Number(barcode[12]) !== checkDigit(barcode.slice(0, 12))) {
    return { error: "EAN-13 check digit is incorrect." };
  }
  return { code, barcode };
}

/** Enumerate every allowed weight for every saved price version.
 * A result is usable only when the entire PLU history yields one version/weight pair. */
export function inferOutputValues(barcode: string, recipe: ProductionRecipe) {
  const decoded = decodeBarcode(barcode, recipe);
  if ("error" in decoded) {
    return { weight: "", unit: "", printed: "" };
  }

  const versions = recipe.priceVersions[decoded.code] ?? [];
  if (!versions.length) return { weight: "", unit: "", printed: "" };

  // Missing or unsupported saved metadata must never be silently skipped, because
  // doing so could make an ambiguous history look unique.
  if (versions.some(version =>
    !Number.isSafeInteger(version.unitPriceFils) || version.unitPriceFils <= 0 ||
    !Number.isSafeInteger(version.weightStepGrams) || version.weightStepGrams <= 0 ||
    ![1, 5].includes(version.roundingFils) ||
    !version.patternMode
  )) return { weight: "", unit: "", printed: "" };

  const matches: Array<{ grams: number; version: ProductionPriceVersion; total: number }> = [];
  for (const version of versions) {
    const expectedPrefix = version.barcodePrefix || ("96" + decoded.code);
    if (!decoded.barcode.startsWith(expectedPrefix)) continue;
    const total = decodeLearningBarcodePrice(decoded.barcode, version.patternMode);
    if (total === null) continue;

    for (let grams = version.weightStepGrams; grams <= 100000; grams += version.weightStepGrams) {
      if (roundedLearningPrice(grams, version.unitPriceFils, version.roundingFils) === total) {
        matches.push({ grams, version, total });
        if (matches.length > 1) return { weight: "", unit: "", printed: "" };
      }
    }
  }

  if (matches.length !== 1) return { weight: "", unit: "", printed: "" };
  const match = matches[0];
  return {
    weight: formatKg(match.grams),
    unit: formatMoney(match.version.unitPriceFils),
    printed: formatMoney(match.total)
  };
}

export function verifyProductionLabel(entry: LabelEntry, recipe: ProductionRecipe) {
  const decoded = decodeBarcode(entry.barcode, recipe);
  if ("error" in decoded) return { ok: false as const, reason: decoded.error };

  if (decoded.code === recipe.issue.code) {
    const inferred = inferOutputValues(entry.barcode, recipe);
    if (!inferred.weight || !inferred.unit || !inferred.printed) {
      return {
        ok: false as const,
        reason: "Confirmation blocked: this input barcode does not match exactly one saved unit-price version and weight for this PLU. Correct the saved price versions before continuing."
      };
    }
    const grams = fixed3(entry.weight);
    if (grams === null || grams < 1 || grams > 10000 || grams % 5 !== 0) {
      return { ok: false as const, reason: "Enter the printed input weight in kg using 0.005 kg increments." };
    }
    if (grams !== fixed3(inferred.weight)) {
      return {
        ok: false as const,
        reason: "Confirmation blocked: entered input weight " + formatKg(grams) +
          " kg does not match the barcode total and saved price versions. Expected " + inferred.weight + " kg."
      };
    }
    return { ok: true as const, code: decoded.code, grams, priceIgnored: false };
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
