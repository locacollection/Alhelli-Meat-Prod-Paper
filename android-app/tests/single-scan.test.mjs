import test from "node:test";
import assert from "node:assert/strict";
import { checkLearningSample, learningBarcodePrefix, learningPriceVerifier, prepareSingleLearningScan } from "../lib/barcode-learning-core.ts";
import { createSheetRotationCache } from "../lib/sheet-rotation-cache.ts";

function ean(payload) {
  const sum = [...payload].reduce((total, digit, i) => total + Number(digit) * (i % 2 ? 3 : 1), 0);
  return payload + ((10 - sum % 10) % 10);
}
function label(code, fils) {
  return ean("96" + code + learningPriceVerifier(fils) + String(fils).padStart(5, "0"));
}
const selected = {
  item_code: "6777", product_name: "Beef With Bone", unit_price_fils: 3500,
  weight_step_grams: 1, rounding_fils: 5, barcode_prefix: "966777", pattern_mode: "price5_verified"
};
const previous = { ...selected, unit_price_fils: 3190, archived_at: "2026-12-01" };

test("single live scan fills barcode and unambiguous values, then the existing checker validates the printed sample", () => {
  const barcode = label("6777", 3500);
  const result = prepareSingleLearningScan(" " + barcode + " ", selected, [selected]);
  assert.equal(result.ok, true);
  assert.equal(result.barcode, barcode);
  assert.equal(result.totalPriceFils, 3500);
  assert.equal(result.weightGrams, 1000);
  assert.equal(checkLearningSample({ barcode, total_price_fils: result.totalPriceFils, weight_grams: result.weightGrams }, selected).ok, true);
  assert.equal(checkLearningSample({ barcode, total_price_fils: result.totalPriceFils, weight_grams: 1100 }, selected).ok, false);
});

test("wrong PLU and invalid EAN checksums are rejected while the camera stays open", () => {
  const other = prepareSingleLearningScan(label("6780", 3500), selected, [selected]);
  assert.equal(other.ok, false);
  assert.match(other.reason, /Wrong PLU/);
  const barcode = label("6777", 3500);
  const corrupt = barcode.slice(0, -1) + ((Number(barcode.at(-1)) + 1) % 10);
  assert.equal(prepareSingleLearningScan(corrupt, selected, [selected]).ok, false);
  assert.equal(prepareSingleLearningScan("123", selected, [selected]).ok, false);
});

test("archived prices cannot create learning ambiguity",()=>{
  assert.equal(prepareSingleLearningScan(label("6777",3500),selected,[selected,previous]).weightGrams,1000);
  assert.equal(prepareSingleLearningScan(label("6777",3500),previous,[selected,previous]).ok,false);
});
test("different active rates keep ambiguous training weights blank", () => {
  const result = prepareSingleLearningScan(label("6777", 3500), selected, [selected, {...previous,archived_at:null}]);
  assert.equal(result.ok, true);
  assert.equal(result.totalPriceFils, 3500);
  assert.equal(result.weightGrams, null);
  assert.match(result.reason, /different weights/);
});

test("other PLUs do not create false weight ambiguity", () => {
  const result = prepareSingleLearningScan(label("6777", 3500), selected, [selected, { ...previous, item_code: "6780" }]);
  assert.equal(result.ok, true);
  assert.equal(result.weightGrams, 1000);
});

test("unverified price format opens manual review without guessing weight or total", () => {
  const price = 3500;
  const wrongVerifier = (learningPriceVerifier(price) + 1) % 10;
  const barcode = ean("966777" + wrongVerifier + String(price).padStart(5, "0"));
  const result = prepareSingleLearningScan(barcode, selected, [selected]);
  assert.equal(result.ok, true);
  assert.equal(result.weightGrams, null);
  assert.equal(result.totalPriceFils, null);
  assert.match(result.reason, /could not be verified/);
});

test("different supported price layouts require printed total instead of guessing", () => {
  const price = 3500;
  assert.notEqual(learningPriceVerifier(price), 0);
  const result = prepareSingleLearningScan(label("6777", price), selected, [selected, { ...selected, pattern_mode: "price6" }]);
  assert.equal(result.ok, true);
  assert.equal(result.totalPriceFils, null);
  assert.equal(result.weightGrams, null);
  assert.match(result.reason, /different totals/);
});

test("saved six-digit prefix is used when the profile has a non-standard PLU", () => {
  const custom = { ...selected, item_code: "CUSTOM", barcode_prefix: "966777" };
  assert.equal(learningBarcodePrefix(custom), "966777");
  assert.equal(prepareSingleLearningScan(label("6777", 3500), custom, [custom]).ok, true);
  assert.equal(prepareSingleLearningScan(label("6777", 3500), { ...custom, barcode_prefix: "" }, []).ok, false);
});

test("many labels reuse each full-sheet rotation once, including concurrent requests", async () => {
  const calls = [];
  const upright = { uri: "original", width: 4000, height: 3000 };
  const rotate = createSheetRotationCache(upright, async turn => {
    calls.push(turn);
    return { uri: "rotated-" + turn, width: turn === 2 ? 4000 : 3000, height: turn === 2 ? 3000 : 4000 };
  });
  assert.equal(await rotate(0), upright);
  const results = await Promise.all(Array.from({ length: 60 }, (_, i) => rotate([0, 1, 2, 3][i % 4])));
  assert.deepEqual(calls.sort(), [1, 2, 3]);
  assert.equal(results[1], results[5]);
  assert.equal(results[2].width, 4000);
  assert.equal(results[3].height, 4000);
});

test("failed native rotation can be retried without changing later crop results", async () => {
  let attempts = 0;
  const rotate = createSheetRotationCache("upright", async turn => {
    if (++attempts === 1) throw new Error("native rotation failed");
    return "rotation-" + turn;
  });
  await assert.rejects(rotate(2), /native rotation failed/);
  assert.equal(await rotate(2), "rotation-2");
  assert.equal(await rotate(2), "rotation-2");
  assert.equal(attempts, 2);
});
