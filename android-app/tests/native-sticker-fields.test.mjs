import test from "node:test";
import assert from "node:assert/strict";
import {nativeStickerFields} from "../lib/native-sticker-fields.ts";
const observation=(text,left,top,width=72,height=18)=>({text,frame:{left,top,width,height}});
const sticker=[
  observation("WEIGHT",40,100),observation("3.310",120,100,65),
  observation("UNIT PRICE",210,100,95),observation("3.500",310,100,65),
  observation("TOTAL PRICE",210,160,100),observation("11.585",320,160,80)
];
test("native OCR field geometry reads unambiguous weight rate and total without image processing",()=>{
  assert.equal(nativeStickerFields(sticker),"WEIGHT 3.310\nUNIT PRICE 3.500\nTOTAL PRICE 11.585");
  assert.equal(nativeStickerFields(sticker.concat(sticker[1])),nativeStickerFields(sticker));
});
test("reject ambiguous or inconsistent numeric cells instead of guessing",()=>{
  assert.equal(nativeStickerFields(sticker.concat(observation("7.000",132,100,65))),"");
  assert.equal(nativeStickerFields(sticker.map((x,i)=>i===5?{...x,text:"10.000"}:x)),"");
  assert.equal(nativeStickerFields(sticker.slice(0,4)),"");
});
