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
  training?:Record<string,ProductionPriceVersion[]>;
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
  checkedPhotoTotal?: string;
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

// Keep every distinct captioned observation. The barcode and a computed
// quotient are not independent readings from the sticker.
export function printEvidence(text:string){
  // A caption followed by a whole row of numbers does not identify
  // which cell belongs to it. Use isolated cells or a labelled retry.
  const normalized=text.replace(/,/g,".").replace(/^[ \t]*\d{1,3}\.\d{3}(?:[ \t]+\d{1,3}\.\d{3})+[ \t]*$/gm,"[numeric row]");
  function collect(pattern:RegExp,grams=false){
    const seen=new Set<number>();
    for(const match of normalized.matchAll(pattern)){
      const factor=grams&&/^G/i.test(match[2]??"")?1:1000;
      seen.add(Math.round(Number(match[1])*factor));
    }
    return [...seen];
  }
  const weight=collect(/\b(?:WEIGHT|WGT|WT)\s*[:#-]?\s*(\d{1,5}(?:\.\d{1,3})?)\b(?![./]\d)\s*(KGS?|GRAMS?|GR|G)?\b/gi,true);
  const unit=collect(/\b(?:UNIT\s*PRICE|PRICE\s*(?:\/|PER)\s*KGS?)\s*[:#-]?\s*(?:BHD|BD)?\s*(\d{1,3}(?:\.\d{1,3})?)\b(?![./]\d)/gi);
  const printed=collect(/\bTOTAL(?:\s*PRICE)?\s*[:#-]?\s*(?:BHD|BD)?\s*(\d{1,3}\.\d{1,3})\b/gi);
  if(!weight.length)weight.push(...collect(/(?:^|[^\d./])(\d{1,5}(?:\.\d{1,3})?)\s*(KGS?|GRAMS?|GR|G)\b/gi,true));
  if(!unit.length)unit.push(...collect(/\b(\d{1,3}(?:\.\d{1,3})?)\s*(?:BD|BHD)?\s*\/\s*KGS?\b/gi));
  return {weight,unit,printed};
}
export type Evidence=ReturnType<typeof printEvidence>;
export function stickerText(entry:{ocrText?:string;smartText?:string}){
  return [entry.ocrText,entry.smartText].filter(Boolean).join("\n");
}
export function printConflict(e:Evidence,grams:number,unit:number,total:number){
  return e.weight.some(v=>v!==grams)||e.unit.some(v=>v!==unit)||e.printed.some(v=>v!==total);
}
// These exceptions are suggestions for visual review only. Neither can
// verify a scan. Keep the original OCR for edits and draft revalidation.
export const checkTotal="Check the barcode total against the sticker.";
export const checkOtherTotal="Compare the total on this sticker with the barcode. OCR may have read another sticker.";
export const checkRate="Check the unit price against the sticker. OCR may have read a nearby amount.";
type Pair=ReturnType<typeof enumerateBarcodeCandidates>[number];
function reviewIssue(pair:Pair,e:Evidence,versions:ProductionPriceVersion[]){
  const rate=pair.version.unitPriceFils;
  if(e.weight.some(v=>v!==pair.grams))return null;
  if(e.unit.every(v=>v===rate) && pair.total!==rate && e.printed.includes(rate) &&
     e.printed.every(v=>v===rate||v===pair.total))return checkTotal;
  if(e.unit.length===1 && !versions.some(v=>v.unitPriceFils===e.unit[0]) &&
     e.printed.every(v=>v===pair.total))return checkRate;
  return null;
}
function isolatedTotalConflict(pair:Pair,e:Evidence){
  return e.printed.length===1 && e.printed[0]!==pair.total &&
    e.weight.every(v=>v===pair.grams) && e.unit.every(v=>v===pair.version.unitPriceFils);
}
function visualPair(candidates:Pair[],e:Evidence,versions:ProductionPriceVersion[]){
  const pairs=candidates.filter(pair=>!printConflict(e,pair.grams,pair.version.unitPriceFils,pair.total)||
    reviewIssue(pair,e,versions));
  return pairs.length===1?pairs[0]:null;
}
export const printWarning="Printed values conflict. Check the active price or rescan this sticker.";
export function verifiedReading(barcode:string,recipe:ProductionRecipe,text:string) {
  const evidence=printEvidence(text);
  if(evidence.weight.length!==1||evidence.unit.length!==1)return false;
  const values=inferOcrValues(barcode,recipe,text,evidence);
  return values.matched&&!values.reason;
}

export function inferOcrValues(barcode:string,recipe:ProductionRecipe,ocrText:string,e=printEvidence(ocrText)){
  const decoded=decodeBarcode(barcode,recipe);
  const empty={weight:"",unit:"",printed:"",profileId:"",matched:false};
  if("error" in decoded)return {...empty,reason:decoded.error};
  const pending=recipe.training?.[decoded.code]?.find(v=>e.unit.includes(v.unitPriceFils));
  if(pending){
    const total=decodeLearningBarcodePrice(decoded.barcode,pending.patternMode);
    return {...empty,weight:e.weight.length===1?formatKg(e.weight[0]):"",
      unit:e.unit.length===1?formatMoney(e.unit[0]):"",printed:total?formatMoney(total):"",
      reason:"Edit to check the printed weight and learning price."};
  }
  if (!recipe.issue && recipe.reviewGrn?.[decoded.code]) {
    const total=decodeLearningBarcodePrice(decoded.barcode,"price5_verified");
    return {weight:"",unit:"",printed:total ? formatMoney(total) : "",profileId:"",matched:false,
      reason:"GRN · Edit to enter printed weight and price, then confirm."};
  }
  const versions=recipe.priceVersions[decoded.code]??[];
  const candidates=enumerateBarcodeCandidates(barcode,recipe);
  const remaining=candidates.filter(m=>!printConflict(e,m.grams,m.version.unitPriceFils,m.total));
  if(!remaining.length){
    const pair=visualPair(candidates,e,versions);
    if(pair)return {...valuesFromMatch(pair),matched:false,reason:reviewIssue(pair,e,versions)??printWarning};
    if(e.weight.length||e.unit.length||e.printed.length){
      // Preserve the sticker reading, never substitute a different saved rate.
      const totals=new Set(candidates.map(m=>m.total));
      return {...empty,weight:e.weight.length===1?formatKg(e.weight[0]):"",
        unit:e.unit.length===1?formatMoney(e.unit[0]):"",
        printed:totals.size===1?formatMoney(candidates[0].total):e.printed.length===1?formatMoney(e.printed[0]):"",
        reason:printWarning};
    }
    return {...empty,reason:"The barcode total could not be matched to any saved price profile and allowed weight."};
  }
  if(remaining.length===1){
    const evidence=e.weight.length||e.unit.length;
    return {...valuesFromMatch(remaining[0]),matched:true,
      reason:evidence||versions.length===1?"":"Check the calculated price and weight against the sticker."};
  }
  const common=(values:number[])=>new Set(values).size===1?formatMoney(values[0]):"";
  return {weight:common(remaining.map(m=>m.grams)),unit:common(remaining.map(m=>m.version.unitPriceFils)),
    printed:common(remaining.map(m=>m.total)),profileId:new Set(remaining.map(m=>m.version.id)).size===1?remaining[0].version.id:"",
    matched:false,reason:"Multiple possible matches. Check the printed price and weight."};
}

/** Manual review uses both printed weight and unit price to identify one saved
 * profile. Only reviewable OCR mix-ups may proceed to a separate confirmation. */
export function inferManualValues(barcode: string, recipe: ProductionRecipe, weightText: string, unitText: string, ocrText = "", photoEdit=false) {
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
    if(total && !printConflict(printEvidence(ocrText),enteredGrams,enteredUnit,total) && enteredGrams>0 && enteredGrams%review.step===0 && enteredUnit>0 &&
       roundedLearningPrice(enteredGrams,enteredUnit,review.rounding)===total)
      return {weight:formatKg(enteredGrams),unit:formatMoney(enteredUnit),printed:formatMoney(total),
        profileId:review.id,matched:true,reason:""};
    return {weight:weightText,unit:unitText,printed:"",profileId:"",matched:false,
      reason:"Check the printed weight and price against the GRN barcode total."};
  }
  // A manual pair still needs a unique active profile and a matching total.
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
  const evidence=printEvidence(ocrText);
  if(printConflict(evidence,enteredGrams,enteredUnit,matches[0].total) &&
     (review||(!reviewIssue(matches[0],evidence,recipe.priceVersions[decoded.code]) &&
       !(photoEdit&&isolatedTotalConflict(matches[0],evidence)))))
    return {weight:weightText,unit:unitText,printed:formatMoney(matches[0].total),profileId:"",matched:false,reason:printWarning};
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

// Only the explicit editor and a human-confirmed photo can use training rates.
export function editRecipe(recipe:ProductionRecipe,code:string):ProductionRecipe{
  const pending=recipe.training?.[code];
  if(!pending?.length)return recipe;
  const reviewGrn={...recipe.reviewGrn};
  delete reviewGrn[code];
  return {...recipe,reviewGrn,training:{...recipe.training,[code]:[]},priceVersions:{...recipe.priceVersions,
    [code]:[...(recipe.priceVersions[code]??[]),...pending]}};
}

export function verifyProductionLabel(entry: LabelEntry, recipe: ProductionRecipe, mode:"validate"|"review"|"photo"="validate") {
  const plu=entry.barcode.slice(2,6);
  if(entry.fromPhoto && entry.manualEvidence && !entry.autoConfirmed && !entry.manualPlu &&
     recipe.training?.[plu]?.some(v=>v.id===entry.matchedProfileId)){
    recipe=editRecipe(recipe,plu);
  }
  const text=stickerText(entry);
  const evidence=printEvidence(text);
  if(entry.fromPhoto && recipe.training?.[plu]?.some(v=>evidence.unit.includes(v.unitPriceFils)))
    return {ok:false as const,reason:"Edit to check the printed weight and learning price."};
  if(entry.manualPlu){
    const match=manualProduct(recipe,entry.manualPlu,entry.matchedProfileId??"",entry.weight);
    if(!match.ok) return match;
    if(entry.barcode || !entry.manualEvidence || entry.autoConfirmed || entry.recipeId!==recipe.id ||
       fixed3(entry.unit)!==match.unit || formatMoney(match.printed)!==entry.printed)
      return {ok:false as const,reason:"Check manual product and total"};
    if(printConflict(evidence,match.grams,match.unit,match.printed))return {ok:false as const,reason:printWarning};
    return match;
  }
  const decoded = decodeBarcode(entry.barcode, recipe);
  if ("error" in decoded) return { ok: false as const, reason: decoded.error };
  // Allow a person to attest to the displayed values without first
  // retyping them. The automatic scanner never takes this path.
  if(entry.fromPhoto&&!entry.autoConfirmed&&(mode!=="validate"||entry.confirmed)&&
     !entry.reviewReason?.startsWith("Conflicting reads")&&!entry.reviewReason?.startsWith("Possible missed")&&
     !recipe.reviewGrn?.[decoded.code]&&(!entry.recipeId||entry.recipeId===recipe.id)&&
     (!evidence.weight.length||!evidence.unit.length||printConflict(evidence,
       fixed3(entry.weight)??-1,fixed3(entry.unit)??-1,fixed3(entry.printed)??-1))){
    const versions=recipe.priceVersions[decoded.code]??[];
    const candidates=enumerateBarcodeCandidates(entry.barcode,recipe);
    const displayed=candidates.filter(p=>p.grams===fixed3(entry.weight)&&
      p.version.unitPriceFils===fixed3(entry.unit)&&p.total===fixed3(entry.printed));
    const pair=displayed.length===1?displayed[0]:undefined;
    if(pair){
      const photoKey=[entry.barcode,pair.grams,pair.version.unitPriceFils,pair.total,evidence.printed[0]].join(":");
      const explicit=entry.photoUri && isolatedTotalConflict(pair,evidence) &&
        (mode==="photo"|| (entry.confirmed&&entry.checkedPhotoTotal===photoKey));
      const issue=reviewIssue(pair,evidence,versions)??(explicit?checkOtherTotal:null);
      if(issue || (pair===visualPair(candidates,evidence,versions)&&
         (!entry.matchedProfileId||entry.matchedProfileId===pair.version.id))){
        return {ok:true as const,code:decoded.code,grams:pair.grams,unit:pair.version.unitPriceFils,
          printed:pair.total,profileId:pair.version.id,priceIgnored:false,visualIssue:issue,photoKey:issue===checkOtherTotal?photoKey:undefined};
      }
    }
  }
  const inferred = entry.manualEvidence
    ? inferManualValues(entry.barcode, recipe, entry.weight, entry.unit, text)
    : text
      ? inferOcrValues(entry.barcode, recipe, text,evidence)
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
  if(printConflict(evidence,expectedGrams,expectedUnit,expectedPrinted))
    return {ok:false as const,reason:printWarning};
  if(entry.fromPhoto&&!entry.manualEvidence&&(!evidence.weight.length||!evidence.unit.length)&&(!entry.confirmed||entry.autoConfirmed))
    return {ok:false as const,reason:"Select the printed weight and price or enter them manually."};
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

export type LabelIssue = {entryId:string;reason:string};
export type ProductionTotals = {
  issues:LabelIssue[];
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
  const issues:LabelIssue[]=[];
  const errors:string[]=[];
  function report(entry:LabelEntry,reason:string){
    issues.push({entryId:entry.id,reason});
    errors.push(reason);
  }
  let issueGrams = 0, pairedOutputGrams = 0, wastageGrams = 0, finishedValueFils = 0, pending = 0, batches = 0;
  const valid: Array<{ entry: LabelEntry; code: string; grams: number; confirmed: boolean; printed?: number }> = [];

  entries.forEach((entry, index) => {
    const verified = verifyProductionLabel(entry, recipe);
    if (!verified.ok) {
      pending++;
      report(entry,"Label " + (index + 1) + ": " + verified.reason);
      return;
    }
    if (!entry.confirmed) {
      pending++;
      report(entry,"Label " + (index + 1) + ": Confirm this label before calculating.");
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
      finishedGrams, finishedValueFils, pending, errors, issues, batches: 0 };
  }

  // Pair the recipe input with the first recipe output below it in the same
  // column of the same sheet. Vertical gaps are allowed; labels are not.
  // Standalone cuts consume their own weight of the issue product.
  // A cut below an input is covered by that input, even while under review.
  let standaloneGrams = 0;
  const columns = new Map<string, typeof valid>();
  for (const item of valid) {
    if (item.code === recipe.issue?.code && (!item.entry.sheetId || item.entry.sheetColumn === undefined)) {
      report(item.entry,"Input label " + item.entry.barcode + " needs a sheet and column position so its output can be matched below it.");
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
        if (waitingInput) report(waitingInput.entry,"Input label " + waitingInput.entry.barcode + " in " + columnKey + " has no output label below it before the next input.");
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
        report(input,"Check the label immediately below input " + input.barcode + " in " + columnKey + ".");
        waitingInput = null;
        continue;
      }
      if (waitingInput.confirmed && item.confirmed) {
        if (item.grams > waitingInput.grams) {
          report(item.entry,"Output " + item.entry.barcode + " is heavier than its paired input " + waitingInput.entry.barcode + ".");
        } else {
          issueGrams += waitingInput.grams;
          pairedOutputGrams += item.grams;
          wastageGrams += waitingInput.grams - item.grams;
          batches++;
        }
      }
      waitingInput = null;
    }
    if (waitingInput) report(waitingInput.entry,"Input label " + waitingInput.entry.barcode + " has no output label below it in the same column. Add the matching recipe output label to complete this pair.");
  }

  const finishedGrams = Object.values(outputGrams).reduce((sum, grams) => sum + grams, 0);
  issueGrams += standaloneGrams;
  return { issueGrams, standaloneGrams, outputGrams, pairedOutputGrams, wastageGrams, finishedGrams, finishedValueFils, pending, errors, issues, batches };
}
