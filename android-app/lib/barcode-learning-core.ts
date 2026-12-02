export type LearningProfileConfig = {
  item_code: string;
  product_name: string;
  weight_step_grams: number;
  unit_price_fils: number;
  rounding_fils: number;
  sample_price_tolerance_fils?: number;
  barcode_prefix?: string;
  pattern_mode?: string;
};
export type LearningSample = { barcode: string; weight_grams: number; total_price_fils: number };
export type LearningAnalysis = {
  status: "collecting" | "ambiguous" | "proposed" | "validated";
  error: string;
  mode: string;
  candidates: string[];
  barcode_prefix: string;
  sample_count: number;
  holdout_count: number;
  distinct_weights: number;
  distinct_prices: number;
};
export const LEARNING_MODES: Record<string, string> = {
  price5_verified: "5-digit price + verified internal check digit",
  price5_unverified: "5-digit price; internal digit unknown",
  price6: "6-digit encoded total price",
  weight5: "5-digit encoded grams",
  weight6: "6-digit encoded grams"
};
const EXPERIMENTAL = new Set(["price5_unverified"]);
const cleanBarcode = (value: string) => String(value || "").replace(/[\s-]/g, "");
const distinct = (values: unknown[]) => new Set(values).size;

export function validLearningBarcode(value: string): boolean {
  const barcode = cleanBarcode(value);
  if (!/^\d{13}$/.test(barcode)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(barcode[i]) * (i % 2 ? 3 : 1);
  return Number(barcode[12]) === (10 - sum % 10) % 10;
}

/** Decode the total-price field from a known EAN-13 label family.
 * Unknown profiles accept only the verified five-digit format until training
 * identifies a different encoding. */
export function decodeLearningBarcodePrice(value: string, patternMode: string): number | null {
  const barcode = cleanBarcode(value);
  if (!validLearningBarcode(barcode)) return null;
  if (patternMode === "price6") {
    const price = Number(barcode.slice(6, 12));
    return Number.isSafeInteger(price) && price > 0 ? price : null;
  }
  const price = Number(barcode.slice(7, 12));
  if (!Number.isSafeInteger(price) || price <= 0) return null;
  if (patternMode === "price5_unverified") return price;
  // Legacy profiles may have an empty/unknown mode even though their saved
  // barcode family uses the verified five-digit total layout. Safely infer
  // that layout only when its internal verifier matches the encoded digit.
  if (patternMode === "price5_verified" || !patternMode || patternMode === "unknown") {
    return learningPriceVerifier(price) === Number(barcode[6]) ? price : null;
  }
  return null;
}

export function learningPriceVerifier(fils: number): number | null {
  if (!Number.isSafeInteger(fils) || fils < 0 || fils > 99999) return null;
  const digits = String(fils).padStart(5, "0");
  const fivePlus = [0,5,1,6,2,7,3,8,4,9], twoMinus = [0,2,4,6,8,9,1,3,5,7];
  const fiveMinus = [0,5,9,4,8,3,7,2,6,1], inverse = [0,9,7,5,3,1,8,6,4,2];
  const maps = [fivePlus,twoMinus,fiveMinus,fivePlus,twoMinus];
  let sum = 0;
  for (let i = 0; i < 5; i++) sum += maps[i][Number(digits[i])];
  return inverse[(10 - sum % 10) % 10];
}

export function roundedLearningPrice(grams: number, rate: number, rounding = 5): number {
  if (!Number.isSafeInteger(grams) || !Number.isSafeInteger(rate) || ![1,5].includes(rounding)) return NaN;
  return Math.floor((grams * rate + rounding * 500) / (rounding * 1000)) * rounding;
}

/** Estimate the nearest configured weight increment whose rounded unit-price
 * calculation matches the total encoded in the EAN-13 barcode. */
/**
 * Return every configured weight increment that rounds to the encoded total.
 * A barcode total can correspond to more than one weight because of price
 * rounding. In that case the barcode alone does not prove a unique weight.
 */
export function inferLearningWeightCandidates(
  totalPriceFils: number,
  unitPriceFils: number,
  weightStepGrams: number,
  roundingFils = 5
): number[] {
  if (!Number.isSafeInteger(totalPriceFils) || totalPriceFils <= 0 ||
      !Number.isSafeInteger(unitPriceFils) || unitPriceFils <= 0 ||
      !Number.isSafeInteger(weightStepGrams) || weightStepGrams <= 0 ||
      ![1, 5].includes(roundingFils) || totalPriceFils % roundingFils !== 0) return [];

  // roundedLearningPrice(g, rate, rounding) === total iff:
  // total*1000 - rounding*500 <= g*rate < total*1000 + rounding*500.
  const lower = totalPriceFils * 1000 - roundingFils * 500;
  const upperExclusive = totalPriceFils * 1000 + roundingFils * 500;
  const minGrams = Math.max(1, Math.ceil(lower / unitPriceFils));
  const maxGrams = Math.min(100000, Math.ceil(upperExclusive / unitPriceFils) - 1);
  if (maxGrams < minGrams) return [];

  const firstStep = Math.ceil(minGrams / weightStepGrams) * weightStepGrams;
  const lastStep = Math.floor(maxGrams / weightStepGrams) * weightStepGrams;
  if (lastStep < firstStep) return [];
  const count = Math.floor((lastStep - firstStep) / weightStepGrams) + 1;
  if (count > 20000) return [];
  return Array.from({ length: count }, (_, index) => firstStep + index * weightStepGrams);
}

/** Return a weight only when the barcode total proves exactly one increment. */
export function inferLearningWeightGrams(
  totalPriceFils: number,
  unitPriceFils: number,
  weightStepGrams: number,
  roundingFils = 5
): number | null {
  const candidates = inferLearningWeightCandidates(
    totalPriceFils, unitPriceFils, weightStepGrams, roundingFils
  );
  return candidates.length === 1 ? candidates[0] : null;
}

export function checkLearningSample(sample: LearningSample, profile: LearningProfileConfig):
  { ok: true; barcode: string; weight: number; price: number; prefix: string } |
  { ok: false; reason: string } {
  const barcode = cleanBarcode(sample.barcode);
  if (!validLearningBarcode(barcode)) return { ok: false, reason: "Invalid barcode or EAN-13 check digit." };
  const expectedPrefix = String(profile.barcode_prefix || ("96" + String(profile.item_code)));
  if (expectedPrefix && !barcode.startsWith(expectedPrefix))
    return { ok: false, reason: "Barcode prefix " + barcode.slice(0, expectedPrefix.length) + " is not the saved " + expectedPrefix + " prefix for this item." };
  const weight = Number(sample.weight_grams), price = Number(sample.total_price_fils);
  if (!Number.isSafeInteger(weight) || weight < 1 || weight > 100000 || weight % profile.weight_step_grams !== 0)
    return { ok: false, reason: "Weight must be a multiple of " + profile.weight_step_grams + " grams (max 100 kg)." };
  if (!Number.isSafeInteger(price) || price < 0 || price > 999999)
    return { ok: false, reason: "Enter the total price printed on this exact label." };
  const encodedPrice = decodeLearningBarcodePrice(barcode, profile.pattern_mode || "unknown");
  if (encodedPrice === null)
    return { ok: false, reason: "The barcode's encoded total could not be verified." };
  if (price !== encodedPrice)
    return { ok: false, reason: "Entered total " + (price / 1000).toFixed(3) +
      " BD does not match the barcode-encoded total " + (encodedPrice / 1000).toFixed(3) + " BD." };
  const expectedWeight = inferLearningWeightGrams(
    encodedPrice, profile.unit_price_fils, profile.weight_step_grams, profile.rounding_fils
  );
  if (expectedWeight === null)
    return { ok: false, reason: "The barcode total does not produce a valid weight at " +
      (profile.unit_price_fils / 1000).toFixed(3) + " BD/kg." };
  if (weight !== expectedWeight)
    return { ok: false, reason: "Entered weight " + (weight / 1000).toFixed(3) +
      " kg does not match the barcode total at " + (profile.unit_price_fils / 1000).toFixed(3) +
      " BD/kg. Expected " + (expectedWeight / 1000).toFixed(3) + " kg." };
  return { ok: true, barcode, weight, price: encodedPrice, prefix: barcode.slice(0,6) };
}


/**
 * Validate a label against every saved price version for the same PLU.
 * A label is assignable only when exactly one saved version validates it.
 * Never prefer the currently selected version when another version also matches:
 * that would silently accept an ambiguous price-version assignment.
 */
export function checkLearningSampleAgainstProfiles<T extends LearningProfileConfig & { id: string }>(
  sample: LearningSample,
  profiles: T[]
):
  | { ok: true; profile: T; checked: Extract<ReturnType<typeof checkLearningSample>, { ok: true }> }
  | { ok: false; reason: string } {
  if (!profiles.length) return { ok: false, reason: "No saved price versions exist for this PLU." };
  const matches: Array<{
    profile: T;
    checked: Extract<ReturnType<typeof checkLearningSample>, { ok: true }>;
  }> = [];
  const failures: Array<Extract<ReturnType<typeof checkLearningSample>, { ok: false }>> = [];
  for (const profile of profiles) {
    const checked = checkLearningSample(sample, profile);
    if (checked.ok) matches.push({ profile, checked });
    else failures.push(checked);
  }
  if (matches.length === 1) {
    return { ok: true, profile: matches[0].profile, checked: matches[0].checked };
  }
  if (matches.length > 1) {
    const versions = matches.map(match =>
      "v" + String((match.profile as T & { price_version?: number }).price_version ?? "?") +
      " (" + (match.profile.unit_price_fils / 1000).toFixed(3) + " BD/kg)"
    ).join(", ");
    return {
      ok: false,
      reason: "This label matches multiple saved price versions (" + versions +
        "). The price version is ambiguous, so it cannot be confirmed or saved."
    };
  }
  return {
    ok: false,
    reason: failures[0]?.reason ||
      "The entered weight does not match the barcode total at any saved unit price for this PLU."
  };
}


/**
 * Recover a label's total price from its EAN-13 barcode and infer its weight
 * against every saved price version for the PLU. User-entered weight and total
 * are deliberately not inputs to this function.
 */
export function inferLearningSampleAgainstProfiles<T extends LearningProfileConfig & { id: string }>(
  barcodeValue: string,
  profiles: T[]
):
  | { ok: true; profile: T; checked: Extract<ReturnType<typeof checkLearningSample>, { ok: true }> }
  | { ok: false; reason: string } {
  const barcode = cleanBarcode(barcodeValue);
  if (!validLearningBarcode(barcode)) {
    return { ok: false, reason: "Invalid barcode or EAN-13 check digit." };
  }
  if (!profiles.length) {
    return { ok: false, reason: "No saved price versions exist for this PLU." };
  }

  const matches: Array<{
    profile: T;
    checked: Extract<ReturnType<typeof checkLearningSample>, { ok: true }>;
  }> = [];
  const ambiguousWeights: Array<{ profile: T; weights: number[] }> = [];
  let decodedAny = false;
  let inferredAny = false;
  const failures: string[] = [];

  for (const profile of profiles) {
    const expectedPrefix = String(profile.barcode_prefix || ("96" + String(profile.item_code)));
    if (expectedPrefix && !barcode.startsWith(expectedPrefix)) continue;

    const encodedPrice = decodeLearningBarcodePrice(barcode, profile.pattern_mode || "unknown");
    if (encodedPrice === null) continue;
    decodedAny = true;

    const candidates = inferLearningWeightCandidates(
      encodedPrice, profile.unit_price_fils, profile.weight_step_grams, profile.rounding_fils
    );
    if (candidates.length > 1) {
      ambiguousWeights.push({ profile, weights: candidates });
      continue;
    }
    if (candidates.length === 0) continue;

    inferredAny = true;
    const checked = checkLearningSample({
      barcode, weight_grams: candidates[0], total_price_fils: encodedPrice
    }, profile);
    if (checked.ok) matches.push({ profile, checked });
    else failures.push(checked.reason);
  }

  if (ambiguousWeights.length) {
    const details = ambiguousWeights.map(({ profile, weights }) =>
      "v" + String((profile as T & { price_version?: number }).price_version ?? "?") +
      " (" + (profile.unit_price_fils / 1000).toFixed(3) + " BD/kg: " +
      weights.slice(0, 4).map(value => (value / 1000).toFixed(3) + " kg").join(", ") +
      (weights.length > 4 ? ", …" : "") + ")"
    ).join("; ");
    return {
      ok: false,
      reason: "The barcode total does not prove one exact weight for every matching price version. Possible weights: " +
        details + ". This label cannot be confirmed automatically."
    };
  }

  if (matches.length === 1) {
    return { ok: true, profile: matches[0].profile, checked: matches[0].checked };
  }
  if (matches.length > 1) {
    const versions = matches.map(match =>
      "v" + String((match.profile as T & { price_version?: number }).price_version ?? "?") +
      " (" + (match.profile.unit_price_fils / 1000).toFixed(3) + " BD/kg)"
    ).join(", ");
    return {
      ok: false,
      reason: "This barcode matches multiple saved price versions (" + versions +
        "). The correct version is ambiguous, so it cannot be confirmed."
    };
  }
  if (!decodedAny) {
    return { ok: false, reason: "The barcode's encoded total could not be verified for any saved price version." };
  }
  if (!inferredAny) {
    return { ok: false, reason: "The encoded barcode total does not produce a valid weight at any saved unit price for this PLU." };
  }
  return {
    ok: false,
    reason: failures[0] || "No saved unit price matches this barcode's encoded total."
  };
}

function candidateMatches(mode: string, sample: LearningSample): boolean {
  const barcode = sample.barcode, weight = sample.weight_grams, price = sample.total_price_fils;
  if (mode === "price5_verified")
    return price <= 99999 && Number(barcode.slice(7,12)) === price && Number(barcode[6]) === learningPriceVerifier(price);
  if (mode === "price5_unverified") return price <= 99999 && Number(barcode.slice(7,12)) === price;
  if (mode === "price6") return price <= 999999 && Number(barcode.slice(6,12)) === price;
  if (mode === "weight5") return weight <= 99999 && Number(barcode.slice(7,12)) === weight;
  if (mode === "weight6") return weight <= 999999 && Number(barcode.slice(6,12)) === weight;
  return false;
}
function candidateList(samples: LearningSample[]): string[] {
  return Object.keys(LEARNING_MODES).filter(mode => samples.every(sample => candidateMatches(mode, sample)));
}

export function analyzeLearning(samples: LearningSample[], profile: LearningProfileConfig): LearningAnalysis {
  const checks = samples.map((sample, index) => ({ ...checkLearningSample(sample, profile), index: index + 1 }));
  const bad = checks.find(check => !check.ok);
  if (bad && !bad.ok) return {
    status: "collecting", error: "Sample " + bad.index + ": " + bad.reason,
    mode: "unknown", candidates: [], barcode_prefix: "", sample_count: samples.length,
    holdout_count: 0, distinct_weights: 0, distinct_prices: 0
  };
  const examples = checks.map(check => {
    if (!check.ok) throw new Error("Invalid sample.");
    return { barcode: check.barcode, weight_grams: check.weight, total_price_fils: check.price };
  });
  const prefix = examples[0]?.barcode.slice(0,6) || "";
  if (examples.some(sample => sample.barcode.slice(0,6) !== prefix)) return {
    status: "ambiguous", error: "These labels do not share the same first 6 digits. Train each barcode family separately.",
    mode: "unknown", candidates: [], barcode_prefix: "", sample_count: examples.length,
    holdout_count: 0, distinct_weights: distinct(examples.map(x=>x.weight_grams)),
    distinct_prices: distinct(examples.map(x=>x.total_price_fils))
  };
  const repeated = new Map<string, {weight_grams:number;total_price_fils:number}>();
  for (const sample of examples) {
    const old = repeated.get(sample.barcode);
    if (old && (old.weight_grams !== sample.weight_grams || old.total_price_fils !== sample.total_price_fils)) return {
      status: "ambiguous", error: "The same barcode appears with different weights or prices. A barcode alone cannot uniquely recover the printed weight.",
      mode: "unknown", candidates: [], barcode_prefix: prefix, sample_count: examples.length,
      holdout_count: 0, distinct_weights: distinct(examples.map(x=>x.weight_grams)),
      distinct_prices: distinct(examples.map(x=>x.total_price_fils))
    };
    repeated.set(sample.barcode, sample);
  }
  const distinctWeights = distinct(examples.map(x=>x.weight_grams));
  const distinctPrices = distinct(examples.map(x=>x.total_price_fils));
  const result: LearningAnalysis = {
    status: "collecting", error: "", mode: "unknown", candidates: [], barcode_prefix: prefix,
    sample_count: examples.length, holdout_count: 0, distinct_weights: distinctWeights, distinct_prices: distinctPrices
  };
  if (examples.length < 4 || repeated.size < 4 || distinctWeights < 3 || distinctPrices < 3) {
    result.error = "Add at least 4 different barcodes, with 3 distinct weights and totals.";
    result.candidates = candidateList(examples);
    return result;
  }
  const train = examples.slice(0,3), holdout = examples.slice(3);
  const trained = candidateList(train);
  const tested = trained.filter(mode => holdout.every(sample => candidateMatches(mode, sample)));
  const strong = tested.filter(mode => mode !== "price5_unverified");
  const meaningful = strong.includes("price5_verified")
    ? strong.filter(mode => mode !== "price6" || train.some(sample => Number(sample.barcode[6]) !== 0))
    : strong;
  const filtered = meaningful.includes("price5_verified")
    ? meaningful.filter(mode => mode !== "price5_unverified") : meaningful;
  result.candidates = filtered.length ? filtered : tested;
  result.holdout_count = holdout.length;
  if (result.candidates.length === 1) {
    result.mode = result.candidates[0];
    result.status = EXPERIMENTAL.has(result.mode) ? "proposed" : "validated";
    if (result.status === "proposed") result.error = "Price suffix fits, but its internal verifier is unknown. This is only a proposal.";
  } else if (result.candidates.length > 1) {
    result.status = "ambiguous";
    result.error = "Multiple barcode formats match these labels. Scan more different weights or prices.";
  } else {
    result.status = "ambiguous";
    result.error = "No tested price or weight pattern explains all confirmed examples.";
  }
  return result;
}
