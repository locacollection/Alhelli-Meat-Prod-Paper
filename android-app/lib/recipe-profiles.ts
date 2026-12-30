import type { ProductionPriceVersion } from "./production-core";

export type RecipeProfile = {
  grn_only?: boolean;
  id: string;
  item_code: string;
  product_name: string;
  unit_price_fils: number;
  weight_step_grams: number;
  rounding_fils: number;
  barcode_prefix: string | null;
  pattern_mode: string | null;
  review_status: string;
  archived_at: string | null;
  price_version: number;
  created_at?: string;
  price_series_id?: string;
};

export type RecipeProfileRefs = {
  issue_profile_id: string;
  output_profile_ids: string[] | null;
};

export function cleanRecipeProductName(name: string): string {
  return String(name || "").replace(/\s+\(\d+\.\d{3} BD\)$/, "").trim();
}

/** Archived prices remain in history but are never eligible for Production. */
export function isProductionProfile(profile: RecipeProfile): boolean {
  const code = String(profile.item_code);
  const prefix = String(profile.barcode_prefix || "");
  return profile.archived_at === null && profile.review_status === "validated" &&
    /^\d{4}$/.test(code) &&
    (!prefix || prefix.startsWith("96" + code)) &&
    ["price5_verified", "price5_unverified", "price6"].includes(profile.pattern_mode || "") &&
    Number.isSafeInteger(Number(profile.unit_price_fils)) && Number(profile.unit_price_fils) > 0 &&
    Number.isSafeInteger(Number(profile.weight_step_grams)) && Number(profile.weight_step_grams) > 0 &&
    [1, 5].includes(Number(profile.rounding_fils));
}

/** One product per PLU, using only active verified prices. */
export function preferredRecipeProfiles<T extends RecipeProfile>(profiles: readonly T[]): T[] {
  const byCode = new Map<string, T>();
  const compare = (a: T, b: T) =>
    Number(b.price_version || 1) - Number(a.price_version || 1) ||
    String(b.created_at || "").localeCompare(String(a.created_at || "")) ||
    a.id.localeCompare(b.id);
  for (const profile of profiles) {
    if (!isProductionProfile(profile)) continue;
    const code = String(profile.item_code);
    const current = byCode.get(code);
    if (!current || compare(profile, current) < 0) byCode.set(code, profile);
  }
  return [...byCode.values()].sort((a, b) =>
    cleanRecipeProductName(a.product_name).localeCompare(cleanRecipeProductName(b.product_name)) ||
    String(a.item_code).localeCompare(String(b.item_code)));
}

// An input can supply the name and PLU on a paper without supplying a scanner rate.
export function inputProfiles<T extends RecipeProfile>(profiles: readonly T[]): T[] {
  const active = new Map(preferredRecipeProfiles(profiles).map(p => [String(p.item_code), p]));
  for (const p of [...profiles].sort((a,b)=>b.price_version-a.price_version)) {
    const code = String(p.item_code);
    if (!active.has(code) && p.archived_at === null && p.review_status !== "validated" &&
        /^\d{4}$/.test(code) && p.product_name.trim()) active.set(code,p);
  }
  return [...active.values()].sort((a,b)=>a.product_name.localeCompare(b.product_name));
}

export function resolveRecipeProfiles<T extends RecipeProfile>(refs: RecipeProfileRefs, profiles: readonly T[], training?: (profiles:T[],code:string)=>T[]) {
  const byId = new Map(profiles.map(profile => [profile.id, profile]));
  const preferredByCode = new Map(preferredRecipeProfiles(profiles).map(profile => [String(profile.item_code), profile]));
  const errors: string[] = [];
  const resolve = (id: string, role: string) => {
    const saved = byId.get(id);
    const replacement = saved && (preferredByCode.get(String(saved.item_code)) ??
      training?.([...profiles],String(saved.item_code))[0] ??
      (role === "Input" && saved.archived_at === null && saved.review_status !== "validated" &&
        /^\d{4}$/.test(String(saved.item_code)) && saved.product_name.trim() ? saved : undefined));
    if (!replacement) errors.push(saved
      ? role + " PLU " + saved.item_code + " has no active verified price. Train or restore a price in Barcode Learning."
      : role + " profile is missing. Choose a replacement in Recipe Book.");
    return replacement;
  };
  const issue = resolve(refs.issue_profile_id, "Input");
  const outputs: T[] = [];
  const outputCodes = new Set<string>();
  if (!refs.output_profile_ids?.length) errors.push("Choose at least one output product.");
  for (const id of refs.output_profile_ids ?? []) {
    const output = resolve(id, "Output");
    if (!output) continue;
    const code = String(output.item_code);
    if (issue && code === String(issue.item_code)) {
      errors.push("Input and output cannot use the same PLU (" + code + ").");
      continue;
    }
    if (!outputCodes.has(code)) {
      outputs.push(output);
      outputCodes.add(code);
    }
  }
  return { issue, outputs, errors };
}

/** Only active, compatible verified rates reach any Production decoder.
 * Archived prices and unverified training versions never enter this list. */
export function recipePriceVersions(profiles: readonly RecipeProfile[], code: string): ProductionPriceVersion[] {
  return profiles.filter(profile => String(profile.item_code) === code && isProductionProfile(profile))
    .map(profile => ({
      id: profile.id,
      unitPriceFils: Number(profile.unit_price_fils),
      weightStepGrams: Number(profile.weight_step_grams),
      roundingFils: Number(profile.rounding_fils),
      barcodePrefix: String(profile.barcode_prefix || ""),
      patternMode: String(profile.pattern_mode)
    }));
}

// Sticker values prefill training only. Production always resolves active prices.
export const chickenItems = [
  { code: "5671", name: "AlHelli Chicken Shawarma" },
  { code: "6544", name: "AlHelli Chicken Tandoori Tikka" },
  { code: "5244", name: "AlHelli Chicken Shish Taouk" }
];
export function grnProfiles(profiles: readonly RecipeProfile[]) {
  return profiles.filter(profile => profile.grn_only === true && isProductionProfile(profile));
}

/** A batch has one output-only form, containing explicitly chosen verified PLUs. */
export function grnBundling(profiles: readonly RecipeProfile[], selected: readonly string[]): import("./production-core").ProductionRecipe | null {
  if (!selected.length) return null;
  const eligible = grnProfiles(profiles);
  const active = new Map(preferredRecipeProfiles(eligible).map(p => [String(p.item_code), p]));
  const outputs = [];
  for (const code of new Set(selected)) {
    const profile = active.get(code);
    if (!profile) return null;
    outputs.push({code, name: cleanRecipeProductName(profile.product_name)});
  }
  return {
    id: "grn:products", name: "GRN products only", issue: null, outputs,
    priceVersions: Object.fromEntries(outputs.map(item => [item.code, recipePriceVersions(eligible, item.code)]))
  };
}

// Actual sticker observations. They are never used as production transactions.
export const chickenSamples = [
  { barcode: "9656717142307", weight_grams: 3795, total_price_fils: 14230 },
  { barcode: "9665448075952", weight_grams: 2025, total_price_fils: 7595 },
  { barcode: "9652449068656", weight_grams: 1830, total_price_fils: 6865 }
];

// Mixed sheets keep untrained GRN stickers visible for explicit printed-value review.
// Never send an unverified rate to the scanner.
export function mixedGrn(profiles: readonly RecipeProfile[]): import("./production-core").ProductionRecipe | null {
  const flagged = profiles.filter(p=>p.grn_only && p.archived_at===null);
  const verified = preferredRecipeProfiles(flagged);
  const result = grnBundling(profiles,verified.map(p=>String(p.item_code))) ??
    {id:"grn:products",name:"GRN products only",issue:null,outputs:[] as {code:string;name:string}[],priceVersions:{}};
  const review: NonNullable<import("./production-core").ProductionRecipe["reviewGrn"]> = {};
  for(const p of inputProfiles(flagged)){
    const code=String(p.item_code);
    if(p.review_status!=="collecting" || !(p.weight_step_grams>0) || ![1,5].includes(p.rounding_fils)) continue;
    review[code]={id:p.id,step:p.weight_step_grams,rounding:p.rounding_fils};
    result.outputs.push({code,name:cleanRecipeProductName(p.product_name)});
  }
  return result.outputs.length ? {...result,reviewGrn:review} : null;
}
