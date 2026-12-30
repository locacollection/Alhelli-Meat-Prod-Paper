import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
const hooks=registerHooks({resolve(s,c,next){return next(s.startsWith("./")&&!s.endsWith(".ts")?s+".ts":s,c)}});
const {inferManualValues,checkTotal,checkRate,verifyProductionLabel,enumerateBarcodeCandidates,calculateProduction,printEvidence,verifiedReading}=await import("../lib/production-core.ts");
const {inspectRead,scanEntry}=await import("../lib/scan-status.ts");
const {priceChoices,applyPriceChoice}=await import("../lib/quick-review.ts");
hooks.deregister();

const barcode="9650472076204",code="5047";
const recipe=(rates)=>({id:"veal",name:"Veal",issue:null,outputs:[{code,name:"Veal without bone"}],
 priceVersions:{[code]:rates.map(unitPriceFils=>({id:String(unitPriceFils),unitPriceFils,weightStepGrams:5,roundingFils:5,barcodePrefix:"965047",patternMode:"price5_verified"}))}});
const both=recipe([5500,5200]);
const printed="WEIGHT 1.465\nUNIT PRICE 5.200\nTOTAL PRICE 7.620";
function scan(recipe,ocrText,smartText=""){
 const read={barcode,photoUri:"sticker",ocrText,smartText},owners=new Map([[code,recipe]]);
 const mark=inspectRead(read,owners,new Set([code]),true);
 return scanEntry(read,mark,owners,recipe,{id:"1",sheetId:"A"});
}
test("rounded 7.620 admits two prices, the sticker selects 1.465 at 5.200 in either profile order",()=>{
 for(const r of [both,recipe([5200,5500])]){
   assert.equal(enumerateBarcodeCandidates(barcode,r).length,2);
   for(const entry of [scan(r,printed),scan(r,"",printed),scan(r,printed.replaceAll(".",","))]){
     assert.deepEqual([entry.weight,entry.unit,entry.printed,entry.matchedProfileId,entry.autoConfirmed],["1.465","5.200","7.620","5200",true]);
     assert.equal(calculateProduction([entry],r).finishedGrams,1465);
   }
 }
});
test("wrong active rate cannot substitute 1.385, even for a manually selected or stale confirmed row",()=>{
 const single=recipe([5500]),row=scan(single,printed);
 assert.equal(row.confirmed,false);
 assert.equal(row.weight,"1.465");assert.equal(row.unit,"5.200");
 assert.deepEqual(priceChoices(row,single),[]);
 const wrong={...row,weight:"1.385",unit:"5.500",matchedProfileId:"5500",confirmed:true};
 for(const r of [single,both])for(const manualEvidence of [true,false]){
   const entry={...wrong,manualEvidence};
   assert.equal(verifyProductionLabel(entry,r).ok,false);
   assert.equal(calculateProduction([entry],r).finishedGrams,0);
 }
 const restored={...wrong,confirmed:false};
 const choices=priceChoices(restored,both,"5.500");
 assert.deepEqual(choices.map(c=>c.unit),["5.200"]);
 assert.ok(applyPriceChoice(restored,both,choices[0]));
});
test("conflicting reads and totals block both direct confirmation and a suggested rate",()=>{
 for(const text of ["WEIGHT 1.385","UNIT PRICE 5.500","TOTAL PRICE 7.625"]){
   const row=scan(both,printed,text);
   assert.equal(row.confirmed,false);
   assert.equal(verifyProductionLabel({...row,manualEvidence:true,weight:"1.465",unit:"5.200"},both).ok,false);
   assert.equal(verifiedReading(barcode,both,printed+"\n"+text),false);
   assert.deepEqual(priceChoices(row,both),[]);
 }
});
test("missing OCR or a single field requires review and explicit selection",()=>{
 const single=recipe([5200]);
 for(const text of ["","UNIT PRICE 5.200","WEIGHT 1.465","TOTAL PRICE 7.620"]){
   const row=scan(single,text);
   assert.equal(row.confirmed,false);
   assert.equal(verifyProductionLabel(row,single).ok,false);
   const choice=priceChoices(row,single)[0];
   assert.equal(verifyProductionLabel(applyPriceChoice(row,single,choice),single).ok,true);
 }
 assert.deepEqual(printEvidence("WEIGHT 1465 G\nUNIT PRICE BD 5.200\nTOTAL PRICE BD 7.620"),{weight:[1465],unit:[5200],printed:[7620]});
});

function veal(barcode,rate,ocrText,input=false){
 const code=barcode.slice(2,6),product={code,name:"Veal"};
 const r={id:"veal",name:"Veal",issue:input?product:null,outputs:input?[]:[product],
   priceVersions:{[code]:[{id:"rate",unitPriceFils:rate,weightStepGrams:5,roundingFils:5,barcodePrefix:"96"+code,patternMode:"price5_verified"}]}};
 const owners=new Map([[code,r]]),read={barcode,photoUri:"sticker",ocrText};
 const mark=inspectRead(read,owners,new Set([code]),true);
 return {r,row:scanEntry(read,mark,owners,r,{id:"row",sheetId:"A"})};
}
test("19 · incomplete OCR permits direct visual confirmation of the unique input pair",()=>{
 for(const text of ["","WEIGHT 3.140","UNIT PRICE 3.650","TOTAL PRICE 11.460"]){
   const {r,row}=veal("9658767114600",3650,text,true);
   assert.equal(row.confirmed,false);
   assert.equal(verifyProductionLabel(row,r).ok,false);
   const check=verifyProductionLabel(row,r,"review");
   assert.deepEqual([check.ok,check.grams,check.unit,check.printed],[true,3140,3650,11460]);
   assert.equal(verifyProductionLabel({...row,confirmed:true},r).ok,true);
   assert.equal(verifyProductionLabel({...row,weight:"3.145"},r,"review").ok,false);
 }
});
test("25 · a copied rate in total requires a tap, retains barcode total and survives draft revalidation",()=>{
 for(const text of ["TOTAL PRICE 5.200","WEIGHT 0.640 UNIT PRICE 5.200 TOTAL PRICE 5.200","WEIGHT 0.640 UNIT PRICE 5.200 TOTAL PRICE 3.330\nTOTAL PRICE 5.200"]){
   const {r,row}=veal("9650613033301",5200,text);
   assert.equal(row.confirmed,false);
   assert.equal(verifiedReading(row.barcode,r,text),false);
   const check=verifyProductionLabel(row,r,"review");
   assert.deepEqual([check.ok,check.grams,check.unit,check.printed],[true,640,5200,3330]);
   assert.equal(verifyProductionLabel({...row,confirmed:true,autoConfirmed:true},r).ok,false);
   const totals=calculateProduction([{...row,confirmed:true}],r);
   assert.deepEqual([totals.pending,totals.finishedGrams,totals.finishedValueFils],[0,640,3330]);
 }
});
test("visual review does not excuse wrong weights, price, barcode totals or ambiguous matches",()=>{
 for(const text of ["TOTAL PRICE 3.335","TOTAL PRICE 5.200\nTOTAL PRICE 3.335","WEIGHT 0.645 TOTAL PRICE 5.200","UNIT PRICE 5.500 TOTAL PRICE 5.200"]){
   const {r,row}=veal("9650613033301",5200,text);
   assert.equal(verifyProductionLabel(row,r,"review").ok,false);
 }
 const ambiguous={...scan(both,""),weight:"1.385",unit:"5.500",printed:"7.620"};
 assert.equal(verifyProductionLabel(ambiguous,both,"review").ok,false);
 assert.equal(verifyProductionLabel({...ambiguous,ocrText:printed},both,"review").ok,false);
});

const minced={...recipe([]),outputs:[{code:"5061",name:"Minced"}],priceVersions:{
 "5061":both.priceVersions[code].map(rate=>({...rate,barcodePrefix:"965061"}))
}};
for(const [ean,ocrText,weight,total,notice] of [
 ["9650613033301","TOTAL PRICE 5.200","0.640","3.330",checkTotal],
 ["9650610191608","UNIT PRICE 11.745","3.685","19.160",checkRate]
]){
 test("two active rates · review, edit and reopen "+ean,()=>{
  const owners=new Map([["5061",minced]]),read={barcode:ean,photoUri:"crop",ocrText};
  const mark=inspectRead(read,owners,new Set(["5061"]),true);
  const row=scanEntry(read,mark,owners,minced,{id:"9",sheetId:"4"});
  assert.equal(row.confirmed,false);
  assert.deepEqual([row.weight,row.unit,row.printed],[weight,"5.200",total]);
  const edit=inferManualValues(ean,minced,weight,"5.200",ocrText);
  assert.equal(edit.matched,true);
  assert.equal(edit.printed,total);
  for(const entry of [row,{...row,matchedProfileId:undefined,manualEvidence:true,reviewReason:"Printed values conflict."}]){
    const result=verifyProductionLabel(entry,minced,"review");
    assert.equal(result.visualIssue,notice);
    assert.equal(verifyProductionLabel(entry,minced).ok,false);
    assert.equal(verifyProductionLabel({...entry,confirmed:true,autoConfirmed:true},minced).ok,false);
    assert.equal(verifyProductionLabel({...entry,confirmed:true},minced).ok,true);
    assert.equal(verifyProductionLabel({...entry,reviewReason:"Conflicting reads · check barcode"},minced,"review").ok,false);
    assert.equal(verifyProductionLabel({...entry,weight:"0.650"},minced,"review").ok,false);
    assert.equal(verifyProductionLabel({...entry,ocrText:ocrText+"\nTOTAL PRICE 7.620"},minced,"review").ok,false);
  }
 });
}

test("sheet 5 · stray 15.575 needs explicit photo confirmation of 7.620 in both rate orders",()=>{
 for(const r of [both,recipe([5200,5500])]){
  const text="TOTAL PRICE 15.575";
  const row={...scan(r,text),weight:"1.465",unit:"5.200",printed:"7.620"};
  const edit=inferManualValues(barcode,r,row.weight,row.unit,text,true);
  assert.equal(edit.matched,true);
  assert.equal(edit.printed,"7.620");
  assert.equal(verifyProductionLabel(row,r).ok,false);
  const checked=verifyProductionLabel(row,r,"photo");
  assert.ok(checked.photoKey);
  assert.equal(checked.printed,7620);
  const saved={...row,confirmed:true,checkedPhotoTotal:checked.photoKey};
  assert.equal(verifyProductionLabel(saved,r).ok,true);
  assert.equal(calculateProduction([saved],r).finishedGrams,1465);
  for(const change of [{checkedPhotoTotal:undefined},{autoConfirmed:true},{weight:"1.385"},
    {ocrText:"TOTAL PRICE 15.580"},{photoUri:""},{ocrText:text+"\nUNIT PRICE 5.500"}]){
    assert.equal(verifyProductionLabel({...saved,...change},r).ok,false);
  }
 }
});
