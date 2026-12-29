import test from "node:test";
import assert from "node:assert/strict";
import {amountText, parseMilliAmount} from "../lib/learning-amount.ts";
import {checkLearningSample} from "../lib/barcode-learning-core.ts";
import {labelCropRegion} from "../lib/label-crop.ts";

test("typing, deleting and correcting a printed weight preserves the exact text",()=>{
  assert.equal(amountText(undefined,5000),"5.000");
  for(const draft of ["5.00","5.0","5.","5","","5","5.","5.9","5.93","5.930","5,930","22.830"])
    assert.equal(amountText(draft,parseMilliAmount(draft)),draft);
  assert.equal(parseMilliAmount("5."),null);
  assert.equal(parseMilliAmount("5.9301"),null);
  assert.equal(parseMilliAmount("5,930"),5930);
});

test("5876 label 8 accepts the printed amount only at the matching rate",()=>{
  const label={barcode:"9658765228309",weight_grams:parseMilliAmount("5.930"),total_price_fils:parseMilliAmount("22.830")};
  const profile={item_code:"5876",weight_step_grams:5,rounding_fils:5,unit_price_fils:3850,pattern_mode:"price5_verified"};
  assert.ok(checkLearningSample(label,profile).ok);
  assert.equal(checkLearningSample({...label,weight_grams:5000},profile).ok,false);
  assert.equal(checkLearningSample(label,{...profile,unit_price_fils:3500}).ok,false);
});

test("adjacent stickers retain the right-hand total and exclude the next barcode",()=>{
  const a={x:50,y:200,width:100,height:33}, b={...a,x:330}, above={...a,y:10};
  const boxes=[a,b,above];
  const left=labelCropRegion(600,300,a,boxes), right=labelCropRegion(600,300,b,boxes);
  assert.ok(left.originX+left.width>=290);
  assert.ok(left.originX+left.width<=right.originX);
  assert.ok(right.originX<=b.x && right.originX+right.width<=600);
  assert.ok(left.originY>above.y+above.height && left.originY<=a.y);
});
