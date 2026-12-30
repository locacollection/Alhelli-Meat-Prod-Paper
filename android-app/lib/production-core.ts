import { roundedLearningPrice, decodeLearningBarcodePrice, inferLearningWeightGrams } from "./barcode-learning-core";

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
  reviewGrn?: Record<string,{id:string;step:number;rounding:number}>;
  id: string;
  name: string;
  issue: RecipeProduct | null;
  outputs: RecipeProduct[];
  priceVersions: Record<string, ProductionPriceVersion[]>;
};
export type LabelEntry = {
  recipeId?: string;
  fromPhoto?: boolean;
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
  ocrText?: string;
  smartText?: string;
  reviewReason?: string;
  manualEvidence?: boolean;
  manualPlu?: string;
  matchedProfileId?: string;
  autoConfirmed?: boolean;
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
  const allowed = recipe.issue?.code === code || recipe.outputs.some(product => product.code === code);
  if (!barcode.startsWith("96") || !allowed) {
    return { error: "Barcode PLU does not belong to the selected recipe." };
  }
  if (Number(barcode[12]) !== checkDigit(barcode.slice(0, 12))) {
    return { error: "EAN-13 check digit is incorrect." };
  }
  return { code, barcode };
}

/** Invert the integer rounding interval for each active price. The upper
 * bound is exclusive. This avoids scanning up to 100,000 grams per rate. */
export function enumerateBarcodeCandidates(barcode: string, recipe: ProductionRecipe) {
  const decoded = decodeBarcode(barcode, recipe);
  if ("error" in decoded) return [];
  const versions = recipe.priceVersions[decoded.code] ?? [];
  if (!versions.length || versions.some(version =>
    !Number.isSafeInteger(version.unitPriceFils) || version.unitPriceFils <= 0 ||
    !Number.isSafeInteger(version.weightStepGrams) || version.weightStepGrams <= 0 ||
    ![1, 5].includes(version.roundingFils) || !version.patternMode
  )) return [];
  const matches: Array<{ grams: number; version: ProductionPriceVersion; total: number }> = [];
  for (const version of versions) {
    const expectedPrefix = version.barcodePrefix || ("96" + decoded.code);
    if (!decoded.barcode.startsWith(expectedPrefix)) continue;
    const total = decodeLearningBarcodePrice(decoded.barcode, version.patternMode);
    if (total === null) continue;
    const step = version.weightStepGrams;
    const half = version.roundingFils * 500;
    const first = Math.max(1, Math.ceil((total * 1000 - half) / (version.unitPriceFils * step)));
    const end = Math.ceil((total * 1000 + half) / (version.unitPriceFils * step));
    for (let grams = first * step; grams < end * step && grams <= 100000; grams += step) {
      if (roundedLearningPrice(grams, version.unitPriceFils, version.roundingFils) === total) {
        matches.push({ grams, version, total });
      }
    }
  }
  return matches;
}

function valuesFromMatch(match: { grams: number; version: ProductionPriceVersion; total: number }) {
  return {
    weight: formatKg(match.grams),
    unit: formatMoney(match.version.unitPriceFils),
    printed: formatMoney(match.total),
    profileId: match.version.id
  };
}

/** With one saved price version, the encoded total can map to more than
 * one adjacent weight increment because the printed total is rounded. Choose
 * the valid increment nearest the exact total/unit-price quotient. */
function nearestSingleVersionMatch(barcode: string, recipe: ProductionRecipe) {
  const decoded = decodeBarcode(barcode, recipe);
  if ("error" in decoded) return null;
  const versions = recipe.priceVersions[decoded.code] ?? [];
  if (versions.length !== 1) return null;
  const version = versions[0];
  if (!Number.isSafeInteger(version.unitPriceFils) || version.unitPriceFils <= 0 ||
      !Number.isSafeInteger(version.weightStepGrams) || version.weightStepGrams <= 0 ||
      ![1, 5].includes(version.roundingFils) || !version.patternMode) return null;
  const expectedPrefix = version.barcodePrefix || ("96" + decoded.code);
  if (!decoded.barcode.startsWith(expectedPrefix)) return null;
  const total = decodeLearningBarcodePrice(decoded.barcode, version.patternMode);
  if (total === null) return null;
  const grams = inferLearningWeightGrams(
    total, version.unitPriceFils, version.weightStepGrams, version.roundingFils
  );
  return grams === null ? null : { grams, version, total };
}
export function canSkipPriceOcr(barcode:string,recipe:ProductionRecipe) {
  return nearestSingleVersionMatch(barcode,recipe) !== null;
}

export function inferOutputValues(barcode: string, recipe: ProductionRecipe) {
  const decoded = decodeBarcode(barcode, recipe);
  if ("error" in decoded) return { weight: "", unit: "", printed: "", profileId: "" };
  const versions = recipe.priceVersions[decoded.code] ?? [];
  if (versions.length === 1) {
    const match = nearestSingleVersionMatch(barcode, recipe);
    return match ? valuesFromMatch(match) : { weight: "", unit: "", printed: "", profileId: "" };
  }
  const matches = enumerateBarcodeCandidates(barcode, recipe);
  return matches.length === 1 ? valuesFromMatch(matches[0]) : { weight: "", unit: "", printed: "", profileId: "" };
}

function parseOcrWeight(text: string): number | null {
  const normalized = String(text || "").toUpperCase().replace(/,/g, ".");
  const labelled = normalized.match(/(?:NET\s*)?(?:WEIGHT|WT|WGT)\s*[:#-]?\s*(\d{1,3}(?:\.\d{1,3})?)\s*(KG|KGS|G|GR|GRAMS?)?/i);
  const withUnit = labelled || normalized.match(/(\d{1,3}(?:\.\d{1,3})?)\s*(KG|KGS|G|GR|GRAMS?)\b/i);
  if (!withUnit) return null;
  const amount = Number(withUnit[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = String(withUnit[2] || "KG").toUpperCase();
  const grams = unit === "G" || unit === "GR" || unit.startsWith("GRAM") ? amount : amount * 1000;
  return Number.isSafeInteger(Math.round(grams)) ? Math.round(grams) : null;
}

function parseOcrUnitPrice(text: string): number | null {
  const normalized = String(text || "").toUpperCase().replace(/,/g, ".");
  const labelled = normalized.match(/(?:UNIT\s*PRICE|PRICE\s*(?:\/|PER)\s*(?:KG|KGS))\s*[:#-]?\s*(\d{1,3}(?:\.\d{1,3})?)/i);
  const suffix = normalized.match(/(\d{1,3}(?:\.\d{1,3})?)\s*(?:BD|BHD)?\s*\/\s*(?:KG|KGS)\b/i);
  const raw = labelled?.[1] || suffix?.[1];
  if (!raw) return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const fils = Math.round(amount * 1000);
  return Number.isSafeInteger(fils) ? fils : null;
}

/** A barcode-only match is insufficient evidence to stop reading the photo. */
export function verifiedReading(barcode:string,recipe:ProductionRecipe,text:string) {
  if(parseOcrWeight(text)===null && parseOcrUnitPrice(text)===null) return false;
  const values=inferOcrValues(barcode,recipe,text);
  return values.matched && !values.reason;
}

/** Use OCR weight and/or unit price as independent evidence to select one
 * candidate from all saved versions. The barcode total remains mandatory. */
export function inferOcrValues(barcode: string, recipe: ProductionRecipe, ocrText: string) {
  const decoded = decodeBarcode(barcode, recipe);
  if ("error" in decoded) return { weight: "", unit: "", printed: "", profileId: "", matched: false, reason: decoded.error };

  if (!recipe.issue && recipe.reviewGrn?.[decoded.code]) {
    const total=decodeLearningBarcodePrice(decoded.barcode,"price5_verified");
    return {weight:"",unit:"",printed:total ? formatMoney(total) : "",profileId:"",matched:false,
      reason:"GRN · Edit to enter printed weight and price, then confirm."};
  }
  const versions = recipe.priceVersions[decoded.code] ?? [];
  if (versions.length === 1) {
    const match = nearestSingleVersionMatch(barcode, recipe);
    if (!match) {
      return { weight: "", unit: "", printed: "", profileId: "", matched: false, reason: "The barcode total could not be matched to one valid configured weight increment." };
    }
    const detectedWeight = parseOcrWeight(ocrText);
    const detectedUnit = parseOcrUnitPrice(ocrText);
    const ocrAgrees = (detectedWeight === null || detectedWeight === match.grams) &&
      (detectedUnit === null || detectedUnit === match.version.unitPriceFils);
    return {
      ...valuesFromMatch(match),
      matched: true,
      reason: ocrAgrees
        ? ""
        : "Printed values differ from the barcode. Check the sticker before confirming."
    };
  }

  const candidates = enumerateBarcodeCandidates(barcode, recipe);
  if (!candidates.length) {
    return { weight: "", unit: "", printed: "", profileId: "", matched: false, reason: "The barcode total could not be matched to any saved price profile and allowed weight." };
  }

  // OCR is supporting evidence, not a prerequisite. Prefer it when it uniquely
  // identifies a candidate, but fall back to the encoded total and saved prices
  // whenever OCR is missing, incomplete, or unreliable.
  const detectedWeight = parseOcrWeight(ocrText);
  const detectedUnit = parseOcrUnitPrice(ocrText);
  const ocrMatches = candidates.filter(match =>
    (detectedWeight === null || match.grams === detectedWeight) &&
    (detectedUnit === null || match.version.unitPriceFils === detectedUnit)
  );
  if ((detectedWeight !== null || detectedUnit !== null) && ocrMatches.length === 1) {
    return { ...valuesFromMatch(ocrMatches[0]), matched: true, reason: "" };
  }

  // If the barcode and saved recipe identify exactly one possible pair, use it
  // even when OCR failed. Keep it in Review so the operator can visually check
  // the physical sticker once before confirming.
  if (candidates.length === 1) {
    return {
      ...valuesFromMatch(candidates[0]),
      matched: true,
      reason: "OCR could not reliably verify this label. Weight and prices were calculated from the barcode and the saved recipe. Please review the sticker once and confirm."
    };
  }

  const remaining = ocrMatches.length ? ocrMatches : candidates;
  const uniqueGrams = [...new Set(remaining.map(match => match.grams))];
  const uniqueUnits = [...new Set(remaining.map(match => match.version.unitPriceFils))];
  const uniqueProfiles = [...new Set(remaining.map(match => match.version.id))];
  const weight = uniqueGrams.length === 1 ? formatKg(uniqueGrams[0]) : "";
  const unit = uniqueUnits.length === 1 ? formatMoney(uniqueUnits[0]) : "";
  const profileId = uniqueProfiles.length === 1 ? uniqueProfiles[0] : "";
  const printed = formatMoney(remaining[0].total);
  const reason = !ocrText.trim()
    ? "OCR did not detect readable text. Barcode total was checked against saved recipe prices, but more than one weight/price combination remains. Only the missing value needs review."
    : "OCR could not uniquely identify the saved price version and weight. Barcode total was checked against saved recipe prices. Review only the value that is still blank.";
  return { weight, unit, printed, profileId, matched: false, reason };
}

/** Manual review uses both printed weight and unit price to identify one saved
 * profile. OCR evidence, when available, remains a hard cross-check. */
export function inferManualValues(barcode: string, recipe: ProductionRecipe, weightText: string, unitText: string, ocrText = "") {
  const decoded = decodeBarcode(barcode, recipe);
  if ("error" in decoded) return { weight: "", unit: "", printed: "", profileId: "", matched: false, reason: decoded.error };
  const enteredGrams = fixed3(weightText);
  const enteredUnit = fixed3(unitText);
  if (enteredGrams === null || enteredUnit === null) {
    return { weight: weightText, unit: unitText, printed: "", profileId: "", matched: false, reason: "Enter both the label weight in kg and unit price in BD/kg." };
  }
  const review=!recipe.issue && recipe.reviewGrn?.[decoded.code];
  if(review && !recipe.priceVersions[decoded.code]?.length){
    const total=decodeLearningBarcodePrice(decoded.barcode,"price5_verified");
    if(total && enteredGrams>0 && enteredGrams%review.step===0 && enteredUnit>0 &&
       roundedLearningPrice(enteredGrams,enteredUnit,review.rounding)===total)
      return {weight:formatKg(enteredGrams),unit:formatMoney(enteredUnit),printed:formatMoney(total),
        profileId:review.id,matched:true,reason:""};
    return {weight:weightText,unit:unitText,printed:"",profileId:"",matched:false,
      reason:"Check the printed weight and price against the GRN barcode total."};
  }
  // OCR is advisory only. The manual values must match the barcode's encoded
  // total and exactly one saved price-version/weight pair.
  const matches = enumerateBarcodeCandidates(barcode, recipe).filter(match =>
    match.grams === enteredGrams && match.version.unitPriceFils === enteredUnit
  );
  if (matches.length !== 1) {
    return {
      weight: weightText, unit: unitText, printed: "", profileId: "", matched: false,
      reason: matches.length
        ? "These values still match more than one active price profile. This label remains Under Review."
        : "The entered weight and unit price do not match the barcode's encoded total and any saved price profile. Check the printed label and barcode."
    };
  }
  return { ...valuesFromMatch(matches[0]), matched: true, reason: "" };
}

// A manual product has no EAN. Validate it separately and recheck the
// active profile whenever the draft, paper or PDF is validated.
export function manualProduct(recipe:ProductionRecipe,code:string,profile:string,weight:string){
  const rate=recipe.priceVersions[code]?.find(v=>v.id===profile);
  if(!code || !(recipe.issue?.code===code || recipe.outputs.some(p=>p.code===code)))
    return {ok:false as const,reason:"Choose a product in this recipe"};
  if(!rate || !Number.isSafeInteger(rate.unitPriceFils) || rate.unitPriceFils<=0 ||
      !Number.isSafeInteger(rate.weightStepGrams) || rate.weightStepGrams<=0 || ![1,5].includes(rate.roundingFils))
    return {ok:false as const,reason:"Choose an active price"};
  const grams=fixed3(weight);
  if(!grams || grams%rate.weightStepGrams)
    return {ok:false as const,reason:"Enter weight in "+rate.weightStepGrams+" g steps"};
  const printed=roundedLearningPrice(grams,rate.unitPriceFils,rate.roundingFils);
  if(!Number.isSafeInteger(printed) || printed<=0) return {ok:false as const,reason:"Check the total"};
  return {ok:true as const,code,grams,unit:rate.unitPriceFils,printed,profileId:rate.id,priceIgnored:false};
}

// Only prefill when a distinct weight, rate and total agree for this PLU.
export function printedProduct(recipe:ProductionRecipe,code:string,text:string){
  const values=new Set([...text.matchAll(/\b\d{1,2}[.,]\d{3}\b/g)].map(m=>fixed3(m[0])));
  const hits=[];
  for(const rate of recipe.priceVersions[code]??[]){
    if(!values.has(rate.unitPriceFils)) continue;
    for(const grams of values){
      if(!grams || grams===rate.unitPriceFils) continue;
      const hit=manualProduct(recipe,code,rate.id,formatKg(grams));
      if(hit.ok && hit.printed!==grams && hit.printed!==hit.unit && values.has(hit.printed)) hits.push(hit);
    }
  }
  return hits.length===1 ? hits[0] : undefined;
}

export function verifyProductionLabel(entry: LabelEntry, recipe: ProductionRecipe) {
  if(entry.manualPlu){
    const match=manualProduct(recipe,entry.manualPlu,entry.matchedProfileId??"",entry.weight);
    if(!match.ok) return match;
    if(entry.barcode || !entry.manualEvidence || entry.autoConfirmed || entry.recipeId!==recipe.id ||
       fixed3(entry.unit)!==match.unit || formatMoney(match.printed)!==entry.printed)
      return {ok:false as const,reason:"Check manual product and total"};
    return match;
  }
  const decoded = decodeBarcode(entry.barcode, recipe);
  if ("error" in decoded) return { ok: false as const, reason: decoded.error };
  const inferred = entry.manualEvidence
    ? inferManualValues(entry.barcode, recipe, entry.weight, entry.unit, entry.ocrText || "")
    : entry.ocrText
      ? inferOcrValues(entry.barcode, recipe, entry.ocrText)
      : { ...inferOutputValues(entry.barcode, recipe), matched: true, reason: "" };
  const expectedGrams = fixed3(inferred.weight);
  const expectedUnit = fixed3(inferred.unit);
  const expectedPrinted = fixed3(inferred.printed);
  const enteredGrams = fixed3(entry.weight);
  const enteredUnit = fixed3(entry.unit);
  const enteredPrinted = fixed3(entry.printed);
  if (!inferred.matched || expectedGrams === null || expectedUnit === null || expectedPrinted === null) {
    return { ok: false as const, reason: inferred.reason || entry.reviewReason || "Confirmation blocked: the barcode and detected label values do not identify exactly one saved price version and weight." };
  }
  const hasEnteredWeight = Boolean(String(entry.weight || "").trim());
  const hasEnteredUnit = Boolean(String(entry.unit || "").trim());
  const hasEnteredPrinted = Boolean(String(entry.printed || "").trim());
  if ((hasEnteredWeight && enteredGrams !== expectedGrams) ||
      (hasEnteredUnit && enteredUnit !== expectedUnit) ||
      (hasEnteredPrinted && enteredPrinted !== expectedPrinted)) {
    return { ok: false as const, reason: "Confirmation blocked: the label's weight or price does not match the barcode and saved price profile. Correct the label information before confirming." };
  }
  return { ok: true as const, code: decoded.code, grams: expectedGrams, unit: expectedUnit, printed: expectedPrinted, profileId: inferred.profileId || "", priceIgnored: false };
}

export type ProductionTotals = {
  issueGrams: number;
  standaloneGrams: number;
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
    if (entry.confirmed && verified.code !== recipe.issue?.code) {
      outputGrams[verified.code] = (outputGrams[verified.code] || 0) + verified.grams;
      finishedValueFils += verified.printed ?? 0;
    }
  });

  if (!recipe.issue) {
    const finishedGrams = Object.values(outputGrams).reduce((sum, grams) => sum + grams, 0);
    return { issueGrams: 0, standaloneGrams: 0, outputGrams, pairedOutputGrams: 0, wastageGrams: 0,
      finishedGrams, finishedValueFils, pending, errors, batches: 0 };
  }

  // Pair the recipe input with the first recipe output below it in the same
  // column of the same sheet. Vertical gaps are allowed; labels are not.
  // Standalone cuts consume their own weight of the issue product.
  // A cut below an input is covered by that input, even while under review.
  let standaloneGrams = 0;
  const columns = new Map<string, typeof valid>();
  for (const item of valid) {
    if (item.code === recipe.issue?.code && (!item.entry.sheetId || item.entry.sheetColumn === undefined)) {
      errors.push("Input label " + item.entry.barcode + " needs a sheet and column position so its output can be matched below it.");
      continue;
    }
    if (!item.entry.sheetId || item.entry.sheetColumn === undefined) {
      if (item.confirmed) standaloneGrams += item.grams;
      continue;
    }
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
      if (item.code === recipe.issue?.code) {
        if (waitingInput) errors.push("Input label " + waitingInput.entry.barcode + " in " + columnKey + " has no output label below it before the next input.");
        waitingInput = item;
        continue;
      }
      if (!waitingInput) {
        if (item.confirmed) standaloneGrams += item.grams;
        continue;
      }
      // Rows are numbered before splitting a photo into recipes. Never jump
      // over a foreign, excluded or deleted sticker to manufacture a pair.
      const input = waitingInput.entry;
      if (input.fromPhoto && input.sheetRow !== undefined && item.entry.sheetRow !== undefined &&
          item.entry.sheetRow !== input.sheetRow + 1) {
        errors.push("Check the label immediately below input " + input.barcode + " in " + columnKey + ".");
        waitingInput = null;
        continue;
      }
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
  issueGrams += standaloneGrams;
  return { issueGrams, standaloneGrams, outputGrams, pairedOutputGrams, wastageGrams, finishedGrams, finishedValueFils, pending, errors, batches };
}
