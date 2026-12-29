import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {registerHooks} from "node:module";
const loader=registerHooks({resolve(s,c,next){return next(["./production-core","./barcode-learning-core"].includes(s)?s+".ts":s,c);}});
const {pendingBatch,barcodeReviewError,priceChoices,applyPriceChoice,reviewCursor,moveReviewCursor,filteredReviewItems,reviewCategory,reopenReviewLabel,reviewPriceKey,quickReviewPhotoHeight}=await import("../lib/quick-review.ts");
const {verifyProductionLabel}=await import("../lib/production-core.ts");
const {learningPriceVerifier}=await import("../lib/barcode-learning-core.ts");
loader.deregister();
const rate=(id,unitPriceFils)=>({id,unitPriceFils,weightStepGrams:10,roundingFils:5,barcodePrefix:"966777",patternMode:"price5_verified"});
const recipe={id:"beef",name:"Beef",issue:{code:"6777",name:"Beef with bone"},outputs:[],priceVersions:{"6777":[rate("three",3500),rate("four",4500)]}};
const total=15750;
const raw="966777"+learningPriceVerifier(total)+String(total).padStart(5,"0");
const barcode=raw+(10-[...raw].reduce((sum,n,i)=>sum+Number(n)*(i%2?3:1),0)%10)%10;
const entry={id:"five",recipeId:"beef",barcode,weight:"",unit:"",printed:"",sheetId:"sheet-3",sheetRow:5,sheetColumn:2,sheetOrder:12,kind:"input",confirmed:false,fromPhoto:true,photoUri:"file:///label.jpg"};
test("all active matching price choices are offered without confirming or guessing",()=>{
  const options=priceChoices(entry,recipe);
  assert.equal(options.length,2);
  assert.deepEqual(options.map(c=>[c.weight,c.unit,c.printed]),[["4.500","3.500","15.750"],["3.500","4.500","15.750"]]);
  assert.equal(priceChoices(entry,recipe,"4.500")[0].unit,"4.500");
  assert.equal(reviewPriceKey(entry,recipe),"beef:6777");
  assert.equal(entry.confirmed,false);
  const selected=applyPriceChoice(entry,recipe,options[1]);
  assert.equal(selected.confirmed,false);
  assert.equal(selected.manualEvidence,true);
  assert.equal(selected.sheetOrder,12);
  assert.equal(selected.photoUri,entry.photoUri);
  assert.equal(verifyProductionLabel(selected,recipe).ok,true);
});
test("incorrect, outdated or duplicate profile choices cannot bypass the verifier",()=>{
  const [choice]=priceChoices(entry,recipe);
  assert.equal(applyPriceChoice(entry,recipe,{...choice,weight:"1.000"}),null);
  assert.equal(applyPriceChoice(entry,recipe,{...choice,printed:"10.000"}),null);
  const noRate={...recipe,priceVersions:{"6777":[rate("four",4500)]}};
  assert.equal(applyPriceChoice(entry,noRate,choice),null);
  const duplicate={...recipe,priceVersions:{"6777":[rate("three",3500),rate("duplicate",3500),rate("four",4500)]}};
  assert.deepEqual(priceChoices(entry,duplicate).map(c=>c.unit),["4.500"]);
  assert.equal(applyPriceChoice(entry,duplicate,choice),null);
  assert.equal(priceChoices({...entry,barcode:"x"},recipe).length,0);
  assert.equal(priceChoices({...entry,reviewReason:"Conflicting reads"},recipe).length,0);
  assert.equal(applyPriceChoice({...entry,reviewReason:"Conflicting reads"},recipe,choice),null);
  assert.equal(priceChoices({...entry,confirmed:true},recipe).length,0);
});
test("a correction retains label identity; confirmation advances to the next remaining sticker",()=>{
  const items=["a","b","c"].map((id,i)=>({entry:{...entry,id},number:i+1}));
  let current=reviewCursor(items,{id:"b",index:0});
  assert.equal(current.index,1);
  assert.equal(reviewCursor([items[2],items[1],items[0]],current).id,"b");
  assert.equal(reviewCursor([items[0],items[2]],current).id,"c");
  assert.equal(reviewCursor([items[0]],{id:"c",index:1}).id,"a");
  assert.equal(moveReviewCursor(items,current,1).id,"c");
  assert.equal(moveReviewCursor(items,{id:"c",index:2},1).id,"a");
  assert.equal(moveReviewCursor(items,{id:"a",index:0},-1).id,"c");
  assert.equal(reviewCursor([],current).id,"");
  assert.equal(items[1].number,2);
});
test("filters distinguish invalid barcodes from price conflicts and confirmed math",()=>{
  const selected=applyPriceChoice(entry,recipe,priceChoices(entry,recipe)[0]);
  const rows=[entry,{...entry,id:"missing",barcode:""},{...selected,id:"matched"}].map((entry,number)=>({entry,number:number+1}));
  const recipes=new Map([["beef",recipe]]);
  assert.equal(reviewCategory(entry,recipe),"price");
  assert.deepEqual(filteredReviewItems(rows,"barcode",recipes).map(r=>r.number),[2]);
  assert.deepEqual(filteredReviewItems(rows,"price",recipes).map(r=>r.number),[1]);
  assert.deepEqual(filteredReviewItems(rows,"other",recipes).map(r=>r.number),[3]);
});
test("undo revokes confirmation without destroying verified readings or sheet geometry",()=>{
  const selected=applyPriceChoice(entry,recipe,priceChoices(entry,recipe)[0]);
  const confirmed={...selected,confirmed:true,autoConfirmed:true};
  const reopened=reopenReviewLabel(confirmed);
  assert.equal(reopened.confirmed,false);
  assert.equal(reopened.autoConfirmed,false);
  assert.equal(reopened.weight,confirmed.weight);
  assert.equal(reopened.sheetRow,confirmed.sheetRow);
  assert.equal(reopened.sheetOrder,confirmed.sheetOrder);
  assert.equal(reopened.barcode,confirmed.barcode);
  assert.equal(verifyProductionLabel(reopened,recipe).ok,true);
});

test("quick review photo adapts to the measured body on short and tall phones",()=>{
  assert.equal(quickReviewPhotoHeight(260),108);
  assert.equal(quickReviewPhotoHeight(400),152);
  assert.equal(quickReviewPhotoHeight(590),224);
  assert.equal(quickReviewPhotoHeight(1000),224);
  assert.equal(quickReviewPhotoHeight(0),152);
});

test("quick review confirmation is a fixed sibling of the scrollable detail body",()=>{
  const component=readFileSync(new URL("../components/ProductionReview.tsx",import.meta.url),"utf8");
  const layout=component.slice(component.indexOf("if(quick) return <View style={s.quickFrame}>"),component.indexOf("return <View style={s.card}>{content}</View>"));
  assert.match(layout,/<ScrollView style=\{s\.quickBody\}[\s\S]*?<\/ScrollView>\s*\{!entry\.confirmed && <View style=\{s\.quickDock\}>/);
  assert.match(layout,/<View style=\{s\.quickDock\}>[\s\S]*?Confirm & Next/);
  assert.doesNotMatch(layout.slice(0,layout.indexOf("</ScrollView>")),/Confirm & Next/);
  assert.match(component,/quickDock:\{flexShrink:0/);
  assert.match(component,/quickBody:\{flex:1,minHeight:0/);
  assert.match(layout,/disabled=\{!canQuickConfirm\} onPress=\{confirm\}/);
});

test("quick review occupies a separate full-screen modal instead of the batch scroll view",()=>{
  const screen=readFileSync(new URL("../app/(tabs)/production.tsx",import.meta.url),"utf8");
  const modal=screen.indexOf('{quickReviewOpen && <Modal visible animationType="fade" presentationStyle="fullScreen"');
  const batchEnd=screen.indexOf("</ScrollView>",screen.indexOf('<ScrollView ref={scroll}'));
  assert.ok(modal>batchEnd);
  const quick=screen.slice(modal,screen.indexOf("</Modal>",modal));
  assert.match(quick,/<SafeAreaView style=\{\{flex:1/);
  assert.match(quick,/<QuickReviewQueue[\s\S]*?items=\{quickItems\}/);
  assert.ok(screen.includes("pendingBatch(allEntries,quickSheet,priorityRow)"));
  assert.ok(!screen.slice(0,batchEnd).includes("<QuickReviewQueue"));
});
test("batch review includes unresolved labels across recipes, preserves repeats and supports sheet scope",()=>{
  const batch=[entry,{...entry,id:"other",recipeId:"veal",sheetId:"sheet-4",sheetOrder:1},{...entry,id:"repeat"},{...entry,id:"saved",confirmed:true}];
  assert.deepEqual(pendingBatch(batch).map(r=>r.entry.id),["five","other","repeat"]);
  assert.deepEqual(pendingBatch(batch,"sheet-3","repeat").map(r=>r.entry.id),["repeat","five"]);
  assert.equal(pendingBatch(batch,"sheet-4")[0].number,1);
  assert.equal(batch[0],entry);
});
test("conflict resolution only accepts full valid EANs owned by selected products",()=>{
  const owners=new Map([["6777",recipe]]);
  assert.equal(barcodeReviewError(barcode,owners),"");
  assert.match(barcodeReviewError(barcode.slice(1),owners),/13/);
  assert.match(barcodeReviewError(barcode,new Map()),/PLU/);
  assert.match(barcodeReviewError(barcode.slice(0,12)+(Number(barcode[12])+1)%10,owners),/check digit/);
});
test("checking a conflicting reading keeps its evidence and still requires confirmation",()=>{
  const screen=readFileSync(new URL("../app/(tabs)/production.tsx",import.meta.url),"utf8");
  const resolve=screen.slice(screen.indexOf("function correctBarcode"),screen.indexOf("function confirmLabel"));
  assert.ok(resolve.includes('result.barcode===entry.barcode'));
  assert.ok(resolve.includes('replaceSticker({...entry,reviewReason:"Barcode checked · verify printed values",confirmed:false,autoConfirmed:false})'));
  assert.ok(!resolve.includes("confirmLabel("));
});
