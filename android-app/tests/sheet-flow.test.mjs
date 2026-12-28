import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { adjust, fit, grip, pixels } from "../lib/crop-frame.ts";
import { learningPriceVerifier } from "../lib/barcode-learning-core.ts";

test("portrait and panorama fit with correct touch margins",()=>{
  assert.deepEqual(fit({width:1000,height:2000},{width:400,height:500}),{x:75,y:0,width:250,height:500});
  assert.deepEqual(fit({width:2000,height:1000},{width:400,height:500}),{x:0,y:150,width:400,height:200});
});
test("corners and edges clamp; center moves without changing the crop",()=>{
  const photo={width:1000,height:2000}, rect={x:100,y:300,width:700,height:1200};
  assert.deepEqual(adjust(rect,photo,grip(rect,100,300),9999,9999,80),{x:720,y:1420,width:80,height:80});
  assert.deepEqual(adjust(rect,photo,grip(rect,800,600),990,500,80),{...rect,width:900});
  assert.deepEqual(adjust(rect,photo,grip(rect,400,600),-990,5000,80),{...rect,x:0,y:800});
  assert.deepEqual(pixels({x:10.7,y:0,width:989.3,height:2000},photo),{originX:11,originY:0,width:989,height:2000});
});

const stubs={
  "@react-native-ml-kit/barcode-scanning":"export default {scan:uri=>globalThis.fixture.scan(uri)}",
  "@react-native-ml-kit/text-recognition":"export default {recognize:()=>globalThis.fixture.read()}",
  "expo-image-manipulator":`
    export const SaveFormat={JPEG:'jpeg'};
    export const ImageManipulator={manipulate:()=>globalThis.fixture.context()};
    export const manipulateAsync=async (uri,[action])=>({
      uri:uri+(action?.rotate?"/rotate"+action.rotate:action?.crop?"/crop":""),
      width:2000,height:1200
    });
  `
};
const hooks=registerHooks({resolve(spec,ctx,next){
  if(stubs[spec]) return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(stubs[spec])};
  return next(["./sheet-rotation-cache","./barcode-learning-core"].includes(spec)?spec+".ts":spec,ctx);
}});
const {scanAndCropSheetLabels}=await import("../lib/barcode-sheet.ts");
const {verifiedReading}=await import("../lib/production-core.ts");
hooks.deregister();

const raw="966777"+learningPriceVerifier(3500)+"03500";
const barcode=raw+(10-[...raw].reduce((s,c,i)=>s+Number(c)*(i%2?3:1),0)%10)%10;
const recipe={issue:{code:"6777"},outputs:[],priceVersions:{"6777":[{id:"a",unitPriceFils:3500,weightStepGrams:1,roundingFils:5,barcodePrefix:"966777",patternMode:"price5_verified"}]}};
const good="WEIGHT 1.000 KG UNIT PRICE 3.500";
test("barcode alone or contradictory sticker cannot short circuit OCR",()=>{
  assert.equal(verifiedReading(barcode,recipe,""),false);
  assert.equal(verifiedReading(barcode,recipe,"WEIGHT 2.000 KG"),false);
  assert.equal(verifiedReading(barcode,recipe,good),true);
});

async function run(text,{include=true,stop=99,vertical=false,skipOcr=false}={}) {
  let reads=0,tiles=0,releases=0;
  globalThis.fixture={
    scan:uri=>uri==="sheet" ? [300,600,900].map(y=>({rawValue:barcode,format:32,boundingBox:{x:300,y,width:vertical?50:150,height:vertical?150:50}})) : [],
    read:()=>{reads++;return {text:typeof text==="function"?text(reads):text}},
    context:()=>({crop(){return this},release(){releases++},async renderAsync(){return {release(){releases++},async saveAsync(){return {uri:"tile",width:500,height:500}}}}})
  };
  try {
    const labels=await scanAndCropSheetLabels("sheet",1200,1600,undefined,undefined,1,{
      skipOcr:()=>skipOcr,accept:(code,t)=>verifiedReading(code,recipe,t),include:()=>include,cancelled:()=>tiles>=stop,tile:n=>{tiles=n}
    });
    return {labels,reads,tiles,releases};
  } finally {delete globalThis.fixture}
}
test("three readable stickers use three OCR calls with all nine detection tiles",async()=>{
  const result=await run(good);
  assert.equal(result.tiles,9);
  assert.equal(result.reads,3);
  assert.equal(result.releases,20);
  assert.deepEqual(result.labels.map(l=>l.row),[1,2,3]);
});
test("uncertain readings retain all orientation retries",async()=>{
  assert.equal((await run("")).reads,24);
});
test("exclude without OCR; cancelling releases bitmap and returns no partial set",async()=>{
  const excluded=await run(good,{include:false});
  assert.equal(excluded.labels.length,3);
  assert.equal(excluded.reads,0);
  assert.deepEqual(await run(good,{stop:2}),{labels:[],reads:0,tiles:2,releases:6});
});

test("verified retry uses OCR text but never displays the sideways or inverted retry",async()=>{
  for(const attempt of [2,3,4]){
    const result=await run(n=>n%attempt===0?good:"");
    assert.equal(result.reads,attempt*3);
    for(const label of result.labels){
      assert.equal(label.ocrText,good);
      assert.equal(label.photoUri,"sheet/crop");
    }
  }
});
test("sideways OCR noise cannot rotate an upright sticker when all attempts fail",async()=>{
  const result=await run(n=>n%8===2?"sideways".repeat(100):"");
  assert.equal(result.reads,24);
  assert.ok(result.labels.every(l=>l.photoUri==="sheet/crop"));
});
test("vertical geometry and strong opposite-side text select aligned crops",async()=>{
  const sideways=await run(good,{vertical:true});
  assert.ok(sideways.labels.every(l=>l.photoUri==="sheet/rotate90/crop"));
  const reversed=await run(n=>n%5===0?good:"");
  assert.ok(reversed.labels.every(l=>l.photoUri==="sheet/rotate180/crop"));
});

test("barcode fast path retains review crops and does zero text recognition",async()=>{
  const result=await run("",{skipOcr:true});
  assert.equal(result.reads,0);
  assert.equal(result.labels.length,3);
  assert.ok(result.labels.every(l=>l.photoUri==="sheet/crop" && l.ocrText===""));
});
