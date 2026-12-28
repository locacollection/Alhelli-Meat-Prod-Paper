import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanRecipeProductName, isProductionProfile, preferredRecipeProfiles,
  resolveRecipeProfiles, recipePriceVersions
} from "../lib/recipe-profiles.ts";
import { readAllLearningPages } from "../lib/learning-history.ts";

const profile = (id, code, extra = {}) => ({
  id,
  item_code: code,
  product_name: code === "6777" ? "Beef With Bone" : "Beef Minced",
  unit_price_fils: 3190,
  weight_step_grams: 1,
  rounding_fils: 5,
  barcode_prefix: "96" + code,
  pattern_mode: "price5_verified",
  review_status: "validated",
  archived_at: null,
  price_version: 1,
  price_series_id: "series-" + code,
  created_at: "2026-11-01",
  ...extra
});
const oldInput = profile("input-old", "6777", { archived_at: "2026-12-01" });
const newInput = profile("input-new", "6777", { unit_price_fils: 3500, price_version: 2, review_status: "collecting" });
const activeInput = { ...newInput, review_status: "validated" };
const output = profile("output", "6780", { unit_price_fils: 4500 });
const oldOutput = profile("output-old", "6780", { archived_at: "2026-11-30", price_version: 0, product_name: "Beef Minced (4.000 BD)", unit_price_fils: 4000 });

test("archived prices are excluded even when the active price is still training", () => {
  assert.deepEqual(preferredRecipeProfiles([newInput, oldInput]), []);
  assert.deepEqual(recipePriceVersions([newInput, oldInput], "6777"), []);
  assert.equal(isProductionProfile(oldInput), false);
});
test("once the new price is validated it becomes the preferred product", () => {
  const verified = { ...newInput, review_status: "validated" };
  assert.equal(preferredRecipeProfiles([oldInput, verified])[0].id, "input-new");
});
test("PLU identity merges renamed historical price variants", () => {
  assert.deepEqual(preferredRecipeProfiles([output, oldOutput]).map(p => p.id), ["output"]);
  assert.equal(cleanRecipeProductName(oldOutput.product_name), "Beef Minced");
});
test("only verified, supported, usable four-digit PLU profiles are selectable", () => {
  for (const bad of [
    { review_status: "proposed" }, { pattern_mode: "unknown" }, { pattern_mode: "weight6" },
    { barcode_prefix: "966781" }, { unit_price_fils: 0 }, { weight_step_grams: 0 },
    { rounding_fils: 10 }, { item_code: "ABC" }
  ]) assert.equal(isProductionProfile({ ...output, ...bad }), false);
  assert.equal(isProductionProfile({ ...output, barcode_prefix: null }), true);
  assert.equal(isProductionProfile({ ...output, pattern_mode: "price6" }), true);
});
test("saved recipe referring to historical price resolves the active verified rate by PLU", () => {
  const result = resolveRecipeProfiles({ issue_profile_id: oldInput.id, output_profile_ids: [output.id] }, [activeInput, oldInput, output]);
  assert.deepEqual(result.errors, []);
  assert.equal(result.issue.id, activeInput.id);
  assert.deepEqual(result.outputs.map(p => p.id), ["output"]);
});
test("archiving the last verified price keeps the recipe reference but blocks scanning", () => {
  const refs = { issue_profile_id: oldInput.id, output_profile_ids: [output.id] };
  const result = resolveRecipeProfiles(refs, [oldInput, newInput, output]);
  assert.equal(result.issue, undefined);
  assert.match(result.errors[0], /no active verified price/);
  assert.equal(refs.issue_profile_id, oldInput.id);
  const restored = { ...oldInput, archived_at: null };
  const resumed = resolveRecipeProfiles(refs, [restored, { ...newInput, archived_at: "2026-12-28" }, output]);
  assert.deepEqual(resumed.errors, []);
  assert.equal(resumed.issue.id, oldInput.id);
  assert.equal(recipePriceVersions([restored, { ...newInput, archived_at: "2026-12-28" }], "6777")[0].unitPriceFils, 3190);
});
test("missing or unverified output cannot be silently removed from a recipe", () => {
  const untrained = profile("untrained", "6781", { review_status: "collecting" });
  const result = resolveRecipeProfiles({ issue_profile_id: oldInput.id, output_profile_ids: [output.id, "gone", untrained.id] }, [oldInput, activeInput, output, untrained]);
  assert.equal(result.errors.length, 2);
  assert.match(result.errors[0], /missing/);
  assert.match(result.errors[1], /6781/);
});
test("missing input and empty outputs are reported", () => {
  const result = resolveRecipeProfiles({ issue_profile_id: "gone", output_profile_ids: [] }, []);
  assert.equal(result.issue, undefined);
  assert.equal(result.errors.length, 2);
});
test("same PLU cannot become both input and output through a different price ID", () => {
  const result = resolveRecipeProfiles({ issue_profile_id: oldInput.id, output_profile_ids: [newInput.id] }, [oldInput, activeInput]);
  assert.match(result.errors[0], /same PLU/);
  assert.equal(result.outputs.length, 0);
});
test("historical outputs collapse to the active product and archived scanner candidates are removed", () => {
  const result = resolveRecipeProfiles({ issue_profile_id: oldInput.id, output_profile_ids: [oldOutput.id, output.id] }, [oldInput, activeInput, oldOutput, output]);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.outputs.map(p => p.id), [output.id]);
  const versions = recipePriceVersions([oldInput, newInput, { ...newInput, id: "verified-new", review_status: "validated" }, output], "6777");
  assert.deepEqual(versions.map(p => [p.id, p.unitPriceFils]), [["verified-new", 3500]]);
  assert.equal(versions[0].barcodePrefix, "966777");
});

test("learning history reads past the old 200-row cap", async () => {
  const history = Array.from({ length: 473 }, (_, i) => ({ id: i, profile_id: i === 472 ? "older-profile" : "other" }));
  const ranges = [];
  const rows = await readAllLearningPages(async (from, to) => {
    ranges.push([from, to]);
    return { data: history.slice(from, to + 1), error: null };
  });
  assert.deepEqual(ranges, [[0, 199], [200, 399], [400, 599]]);
  assert.deepEqual(rows, history);
  assert.equal(rows.filter(x => x.profile_id === "older-profile").length, 1);
});
test("learning history handles empty and exact page boundaries", async () => {
  let calls = 0;
  const rows = await readAllLearningPages(async (from, to) => {
    calls++;
    return { data: [1, 2, 3, 4].slice(from, to + 1), error: null };
  }, 2);
  assert.deepEqual(rows, [1, 2, 3, 4]);
  assert.equal(calls, 3);
  assert.deepEqual(await readAllLearningPages(async () => ({ data: [], error: null })), []);
});
test("page failure rejects instead of silently using partial training data", async () => {
  const error = new Error("network error");
  await assert.rejects(readAllLearningPages(async from => from === 0
    ? { data: [1, 2], error: null }
    : { data: null, error }, 2), /network error/);
});

import { analyzeLearning, learningPriceVerifier, roundedLearningPrice } from "../lib/barcode-learning-core.ts";
import { registerHooks } from "node:module";

// The app uses Expo's extensionless TypeScript imports. Resolve the single
// relative import in the production core in this standalone Node test.
const loader = registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(specifier === "./barcode-learning-core" && context.parentURL?.endsWith("/production-core.ts")
      ? "./barcode-learning-core.ts" : specifier, context);
  }
});
const { canSkipPriceOcr, inferOutputValues, inferOcrValues, inferManualValues, verifyProductionLabel } = await import("../lib/production-core.ts");
loader.deregister();

function pricedLabel(fils) {
  const payload="966777"+learningPriceVerifier(fils)+String(fils).padStart(5,"0");
  const sum=[...payload].reduce((s,d,i)=>s+Number(d)*(i%2?3:1),0);
  return payload+(10-sum%10)%10;
}
const rates=[5200,5500,5600,5800,5900,6100].map((unit_price_fils,i)=>
  profile("rate"+i,"6777",{unit_price_fils,price_version:i+1,archived_at:i<2?null:"2026-12-01"}));
function makeRecipe(list) {
  return {issue:{code:"6777"},outputs:[],priceVersions:{"6777":recipePriceVersions(list,"6777")}};
}
test("two active out of six: same total resolved by sticker, never by archived rates",()=>{
  const recipe=makeRecipe(rates);
  const barcode=pricedLabel(28600);
  assert.equal(recipe.priceVersions["6777"].length,2);
  assert.equal(canSkipPriceOcr(barcode,recipe),false);
  assert.equal(inferOcrValues(barcode,recipe,"").matched,false);
  for(const [unit,weight,id] of [["5.200","5.500","rate0"],["5.500","5.200","rate1"]]){
    const ocrText="UNIT PRICE "+unit;
    const result=inferOcrValues(barcode,recipe,ocrText);
    assert.equal(result.reason,"");
    assert.equal(result.profileId,id);
    assert.equal(result.weight,weight);
    assert.equal(result.printed,"28.600");
    assert.equal(verifyProductionLabel({...result,barcode,ocrText},recipe).ok,true);
  }
  assert.equal(inferOcrValues(barcode,recipe,"UNIT PRICE 5.600").matched,false);
  assert.equal(inferOcrValues(barcode,recipe,"UNIT PRICE 5.500 WEIGHT 5.500 KG").matched,false);
});
test("one active price uses barcode only, archived and untrained prices do not block it",()=>{
  const recipe=makeRecipe([rates[0],newInput,...rates.slice(2)]);
  const barcode=pricedLabel(5200);
  assert.equal(canSkipPriceOcr(barcode,recipe),true);
  assert.deepEqual(inferOutputValues(barcode,recipe),{weight:"1.000",unit:"5.200",printed:"5.200",profileId:"rate0"});
  assert.equal(canSkipPriceOcr(pricedLabel(5201),recipe),false);
  assert.equal(canSkipPriceOcr(barcode,makeRecipe([])),false);
});
test("all six prices can be active and identified independently",()=>{
  const recipe=makeRecipe(rates.map(p=>({...p,archived_at:null})));
  for(const rate of rates){
    const result=inferOcrValues(pricedLabel(rate.unit_price_fils),recipe,"UNIT PRICE "+(rate.unit_price_fils/1000).toFixed(3)+" WEIGHT 1.000 KG");
    assert.equal(result.profileId,rate.id);
    assert.equal(result.reason,"");
  }
});
test("rounded interval includes lower boundary and excludes upper boundary",()=>{
  const recipe=makeRecipe([profile("low","6777",{unit_price_fils:500,rounding_fils:1})]);
  const barcode=pricedLabel(500);
  for(const [weight,ok] of [["0.998",false],["0.999",true],["1.000",true],["1.001",false]]){
    assert.equal(inferManualValues(barcode,recipe,weight,"0.500").matched,ok);
  }
});

test("production decoding uses only the active price even with hundreds of archived prices", () => {
  const historical = Array.from({ length: 300 }, (_, i) => ({ ...oldInput, id: "old-" + i, unit_price_fils: 3190 + i }));
  const versions = recipePriceVersions([...historical, activeInput], "6777");
  assert.equal(versions.length, 1);
  const recipe = { id: "recipe", name: "Beef", issue: { code: "6777", name: "Beef With Bone" },
    outputs: [{ code: "6780", name: "Beef Minced" }],
    priceVersions: { "6777": versions, "6780": recipePriceVersions([output, oldOutput], "6780") } };
  const fils = 3500;
  const payload = "966777" + learningPriceVerifier(fils) + String(fils).padStart(5, "0");
  const sum = [...payload].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  const barcode = payload + (10 - sum % 10) % 10;
  assert.deepEqual(inferOutputValues(barcode, recipe), { weight: "1.000", unit: "3.500", printed: "3.500", profileId: "input-new" });
  assert.equal(inferOcrValues(barcode, recipe, "").profileId, "input-new");
  assert.equal(inferManualValues(barcode, recipe, "1.097", "3.190").matched, false);
  assert.equal(verifyProductionLabel({ barcode, weight: "1.097", unit: "3.190", printed: "3.500", confirmed: true, manualEvidence: true }, recipe).ok, false);
  const noActive = { ...recipe, priceVersions: { ...recipe.priceVersions, "6777": [] } };
  assert.equal(inferOutputValues(barcode, noActive).profileId, "");
  assert.equal(inferOcrValues(barcode, noActive, "").matched, false);
});

test("older verified samples still participate in barcode learning after hundreds of newer rows", async () => {
  const samples = [1000, 1500, 2000, 2500].map(grams => {
    const fils = roundedLearningPrice(grams, 4500, 5);
    const payload = "966780" + learningPriceVerifier(fils) + String(fils).padStart(5, "0");
    const sum = [...payload].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
    return { profile_id: "selected", barcode: payload + (10 - sum % 10) % 10, weight_grams: grams, total_price_fils: fils };
  });
  const manyRows = [...Array.from({ length: 250 }, () => ({ profile_id: "other" })), ...samples];
  const history = await readAllLearningPages(async (from, to) => ({ data: manyRows.slice(from, to + 1), error: null }));
  const analysis = analyzeLearning(history.filter(row => row.profile_id === "selected"), {
    item_code: "6780", product_name: "Beef Minced", weight_step_grams: 5,
    unit_price_fils: 4500, rounding_fils: 5, barcode_prefix: "966780", pattern_mode: "price5_verified"
  });
  assert.equal(analysis.status, "validated");
  assert.equal(analysis.sample_count, 4);
  assert.equal(analysis.holdout_count, 1);
});
