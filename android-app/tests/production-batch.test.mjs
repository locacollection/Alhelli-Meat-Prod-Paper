import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { learningPriceVerifier } from "../lib/barcode-learning-core.ts";
const loader = registerHooks({resolve(s,c,next) {
  return next(["./production-core","./barcode-learning-core","./paper-logo"].includes(s) ? s+".ts" : s,c);
}});
const {indexRecipes,routeLabel,groupPapers} = await import("../lib/production-batch.ts");
const {buildBatchHtml,buildProductionPaperPayload} = await import("../lib/production-paper.ts");
const {manualProduct,printedProduct,verifyProductionLabel}=await import("../lib/production-core.ts");
loader.deregister();

function recipe(name,input,minced,boneless) {
  return {id:input,name,issue:{code:input,name:name+" With Bone"},
    outputs:[{code:minced,name:name+" Minced"},{code:boneless,name:name+" Without Bone"}],
    priceVersions:Object.fromEntries([input,minced,boneless].map(code => [code,[{
      id:code,unitPriceFils:1000,weightStepGrams:1,roundingFils:1,
      barcodePrefix:"96"+code,patternMode:"price5_verified"
    }]]))};
}
const veal=recipe("Arabic Veal","5876","5061","5047");
const beef=recipe("Pakistani Beef","6777","6780","6781");
const third=recipe("Third","1111","2222","3333");
const recipes=[veal,beef,third];
const {owners}=indexRecipes(recipes);
const details={productionDate:"2026-12-28",plant:"SEEF ARAD / DELI (Meat)",staffName:"",reference:""};
function label(code,g,row,column=1) {
  const raw="96"+code+learningPriceVerifier(g)+String(g).padStart(5,"0");
  const sum=[...raw].reduce((a,b,i)=>a+Number(b)*(i%2?3:1),0);
  const barcode=raw+(10-sum%10)%10;
  const hit=routeLabel(barcode,owners);
  assert.ok(hit.recipe,hit.error);
  return {id:column+"-"+row,barcode,recipeId:hit.recipe.id,fromPhoto:true,sheetId:"mixed",sheetColumn:column,
    sheetRow:row,confirmed:true,weight:(g/1000).toFixed(3),unit:"1.000",printed:(g/1000).toFixed(3),
    kind:code===hit.recipe.issue.code?"input":"normal"};
}
const labels=[label("5876",84755,1),label("5061",66735,2),label("5047",11905,3),
  label("6777",16675,4),label("6780",10295,5),label("6781",5635,6)];
const papers=groupPapers(recipes,labels).filter(p=>p.entries.length);
test("mixed sheet yields two independent cloud rows and A4 forms with all cuts accounted for",()=>{
  assert.equal(papers.length,2);
  const rows=papers.map(p=>buildProductionPaperPayload(p.entries,p.recipe,p.totals,details,"test"));
  assert.deepEqual(rows.map(r=>r.wastage_weight_grams),[18020,6380]);
  assert.deepEqual(rows.map(r=>r.label_details.map(l=>l.product_code)),[["5876","5061","5047"],["6777","6780","6781"]]);
  const html=buildBatchHtml(papers,{...details,staffName:"A < B"});
  const parts=html.split("<section>");
  assert.equal(parts.length,3);
  assert.match(parts[1],/الحلي/);
  assert.match(parts[1],/A &lt; B/);
  assert.doesNotMatch(parts[1],/Pakistani/);
  assert.doesNotMatch(parts[2],/Arabic Veal/);
});
test("third paper and repeated identical stickers remain distinct",()=>{
  const all=groupPapers(recipes,[...labels,label("1111",1000,1,2),label("2222",500,2,2),label("2222",500,3,2)]);
  assert.ok(all.every(p=>p.ready));
  assert.equal(all[2].totals.finishedGrams,1000);
  assert.equal(buildBatchHtml(all,details).split("<section>").length,4);
});
test("shared PLUs, invalid checksums and intervening labels cannot create false pairs",()=>{
  const shared=indexRecipes([veal,{...third,outputs:veal.outputs}]);
  assert.ok(!shared.owners.has("5061"));
  assert.ok(routeLabel(labels[0].barcode.slice(0,12)+"X",owners).error);
  assert.ok(!groupPapers(recipes,[labels[0],labels[2]])[0].ready);
  assert.ok(!groupPapers(recipes,[labels[0],{...labels[1],sheetColumn:2}])[0].ready);
  assert.ok(!groupPapers(recipes,[labels[3],label("6780",16680,5)])[1].ready);
});
export const preview=buildBatchHtml(papers,details);

import {chickenItems,grnBundling,chickenSamples,grnProfiles,preferredRecipeProfiles} from "../lib/recipe-profiles.ts";
import {checkLearningSample,analyzeLearning} from "../lib/barcode-learning-core.ts";
const {inferOcrValues} = await import("../lib/production-core.ts");
const profiles=chickenItems.map(({code,name})=>({
  grn_only:true,
  id:code,item_code:code,product_name:name,review_status:"validated",archived_at:null,
  price_version:1,unit_price_fils:3750,weight_step_grams:5,rounding_fils:5,
  barcode_prefix:"96"+code,pattern_mode:"price5_verified"
}));
const chickenBundling=items=>grnBundling(items,items.filter(p=>!p.archived_at).map(p=>p.item_code));
const chicken=chickenBundling(profiles);
const chickenLabels=chickenSamples.map(({barcode},i)=>{
  const inferred=inferOcrValues(barcode,chicken,"");
  return {barcode,id:"c"+i,recipeId:chicken.id,sheetId:"mixed",sheetColumn:3,sheetRow:i+1,
    confirmed:inferred.matched,kind:"normal",...inferred};
});
const [grn]=groupPapers([chicken],chickenLabels);
export const chickenPreview=buildBatchHtml([grn],{...details,productionDate:"2026-12-16",plant:"SEEF ARAD / MEAT"});

test("three real stickers pass learning checks, one sample alone cannot validate",()=>{
  chickenSamples.forEach((sample,i)=>{
    assert.equal(checkLearningSample(sample,profiles[i]).ok,true);
    assert.notEqual(analyzeLearning([sample],profiles[i]).status,"validated");
  });
  assert.equal(chickenBundling(profiles.map(p=>({...p,review_status:"collecting"}))),null);
  const partial=chickenBundling([{...profiles[0],archived_at:"2026-12-28"},profiles[1]]);
  assert.deepEqual(partial.outputs.map(p=>p.code),["6544"]);
  assert.ok(routeLabel(chickenLabels[0].barcode,indexRecipes([partial]).owners).error);
});
test("one GRN form for three PLUs without issue, wastage or pairing",()=>{
  assert.ok(grn.ready);
  assert.deepEqual(grn.totals.outputGrams,{"5671":3795,"6544":2025,"5244":1830});
  assert.equal(grn.totals.finishedGrams,7650);
  assert.equal(grn.totals.finishedValueFils,28690);
  assert.equal(grn.totals.batches,0);
  assert.doesNotMatch(chickenPreview,/Recipe Issue|Wastage/);
  assert.match(chickenPreview,/Item Code/);
  const saved=buildProductionPaperPayload(grn.entries,chicken,grn.totals,details,"test");
  assert.equal(saved.label_details.length,3);
  assert.ok(saved.label_details.every(l=>l.recipe.mode==="grn-only" && l.recipe.issue===null && l.source==="normal"));
});
test("mixed sheet preserves meat pair and adds distinct stickers with identical EAN",()=>{
  const batch=[beef,veal,chicken];
  const [b,v,c]=groupPapers(batch,[...labels,...chickenLabels,{...chickenLabels[0],id:"more",sheetRow:4}]);
  assert.ok([b,v,c].every(p=>p.ready));
  assert.equal(c.counts["5671"],2);
  assert.equal(c.totals.outputGrams["5671"],7590);
  assert.equal(b.totals.wastageGrams,6380);
  assert.equal(v.totals.wastageGrams,18020);
  const html=buildBatchHtml([b,v,c],details);
  assert.equal(html.split("<section>").length,4);
  assert.equal(html.split(">5671<").length,2);
  assert.equal(html.split("Recipe Issue").length,3);
  assert.equal(groupPapers(batch,labels).filter(g=>g.entries.length).length,2);
});
test("no unconfirmed, incorrect or archived chicken weight can finalize",()=>{
  const entry=chickenLabels[0];
  for (const update of [{confirmed:false},{weight:"3.790"},{barcode:"9656717142308"}])
    assert.equal(groupPapers([chicken],[{...entry,...update}])[0].ready,false);
  assert.equal(groupPapers([chickenBundling(profiles.slice(1))],[entry])[0].ready,false);
});

const newProduct={...profiles[0],id:"fresh-2222",item_code:"2222",product_name:"Fresh Fish Fillet",
  barcode_prefix:"962222",unit_price_fils:1000,weight_step_grams:1,rounding_fils:1};
test("GRN supports a new non-chicken PLU alone, with no recipe register or implicit selections",()=>{
  const catalog=[...profiles,newProduct];
  assert.equal(grnBundling(catalog,[]),null);
  const bundle=grnBundling(catalog,["2222","2222"]);
  assert.equal(bundle.issue,null);
  assert.deepEqual(bundle.outputs,[{code:"2222",name:"Fresh Fish Fillet"}]);
  const map=indexRecipes([bundle]).owners;
  assert.ok(routeLabel(chickenSamples[0].barcode,map).error);
  const entries=[label("2222",1500,1),label("2222",1500,2)].map(e=>({...e,recipeId:routeLabel(e.barcode,map).recipe.id}));
  const [paper]=groupPapers([bundle],entries);
  assert.ok(paper.ready);
  assert.equal(paper.counts["2222"],2);
  assert.equal(paper.totals.outputGrams["2222"],3000);
  const html=buildBatchHtml([paper],details);
  assert.match(html,/Fresh Fish Fillet/);
  assert.doesNotMatch(html,/Chicken|Recipe Issue|Wastage/);
});
test("one mixed GRN groups selected PLUs alongside a regular recipe and blocks double assignment",()=>{
  const bundle=grnBundling([...profiles,newProduct],["5671","2222"]);
  const [meat,grn]=groupPapers([beef,bundle],[...labels.filter(e=>e.recipeId===beef.id),chickenLabels[0],
    {...label("2222",1200,1,4),recipeId:bundle.id}]);
  assert.ok(meat.ready && grn.ready);
  assert.equal(grn.totals.finishedGrams,4995);
  assert.equal(buildBatchHtml([meat,grn],details).split("<section>").length,3);
  assert.deepEqual(indexRecipes([third,bundle]).conflicts,["2222"]);
});
test("GRN requires a verified price for every selected PLU after refresh",()=>{
  for (const invalid of [{archived_at:"2026-12-28"},{review_status:"collecting"}])
    assert.equal(grnBundling([...profiles,{...newProduct,...invalid}],["5671","2222"]),null);
  assert.equal(grnBundling(profiles,["5671","9999"]),null);
});

test("GRN picker requires an explicit mark and a verified active price",()=>{
  const standard={...profiles[0],grn_only:false};
  const legacy={...profiles[1]}; delete legacy.grn_only;
  const catalog=[standard,legacy,profiles[2],{...newProduct,review_status:"collecting"}];
  assert.deepEqual(grnProfiles(catalog).map(p=>p.item_code),["5244"]);
  assert.equal(grnBundling(catalog,["5671"]),null);
  assert.equal(grnBundling(catalog,["6544"]),null);
  assert.equal(grnBundling(catalog,["2222"]),null);
  assert.equal(preferredRecipeProfiles(catalog).length,3);
});
test("removing the GRN mark blocks stale selections and unmarked price variants",()=>{
  const other={...newProduct,id:"regular",grn_only:false,unit_price_fils:2750};
  const bundle=grnBundling([newProduct,other],["2222"]);
  assert.deepEqual(bundle.priceVersions["2222"].map(p=>p.id),[newProduct.id]);
  assert.equal(grnBundling([{...newProduct,grn_only:false},other],["2222"]),null);
  assert.equal(grnBundling([{...newProduct,archived_at:"2026-12-01"},other],["2222"]),null);
});

test("two beef sheets add standalone cuts once and retain bone loss in save and PDF",()=>{
  const pair=[label("6777",4210,1),label("6780",3655,2)];
  const cuts=[735,2925,2585,3050,3060,3275,1545,1280,1570,1340].map((g,i)=>({
    ...label(i<6?"6780":"6781",g,i%6+1,i<6?1:2),sheetId:"cuts",id:"cut"+i
  }));
  const [paper]=groupPapers([beef],[...pair,...cuts.slice(1)]);
  assert.ok(paper.ready);
  assert.equal(paper.totals.standaloneGrams,20630);
  assert.equal(paper.totals.finishedGrams,24285);
  const row=buildProductionPaperPayload(paper.entries,beef,paper.totals,details,"test");
  assert.equal(row.issue_weight_grams,24840);
  assert.equal(row.wastage_weight_grams,555);
  assert.equal(row.minced_weight_grams,18550);
  assert.equal(row.boneless_weight_grams,5735);
  assert.equal(row.label_count,11);
  const html=buildBatchHtml([paper],details);
  assert.match(html,/6777<.*?24\.840</);
  assert.match(html,/Wastage for Meat.*?0\.555</);
  const [pending]=groupPapers([beef],[...paper.entries,{...cuts[0],confirmed:false}]);
  assert.equal(pending.ready,false);
  assert.equal(pending.totals.issueGrams,24840);
  const [complete]=groupPapers([beef],[...pair,...cuts]);
  assert.equal(complete.totals.issueGrams,25575);
  assert.equal(complete.totals.finishedGrams,25020);
  assert.equal(complete.totals.wastageGrams,555);
});

test("standalone cuts work across recipes and manual entries without a pair",()=>{
  const [a,b]=groupPapers([veal,beef],[labels[1],{...labels[4],sheetId:undefined,fromPhoto:false}]);
  for(const p of [a,b]){
    assert.ok(p.ready);
    assert.equal(p.totals.issueGrams,p.totals.finishedGrams);
    assert.equal(p.totals.wastageGrams,0);
    assert.throws(()=>buildProductionPaperPayload(p.entries,p.recipe,{...p.totals,issueGrams:0},details,"test"),/Input weight/);
  }
});

import {savedForm} from "../lib/saved-paper.ts";
const {paperLines}=await import("../lib/production-paper.ts");
test("archive reproduces the completed two-sheet beef form using stored weights",()=>{
  const entries=[label("6777",4210,1),label("6780",3655,2),
    ...[735,2925,2585,3050,3060,3275,1545,1280,1570,1340].map((g,i)=>label(i<6?"6780":"6781",g,i+3))];
  const [paper]=groupPapers([beef],entries);
  const meta={...details,productionDate:"2026-12-29",reference:"A&B",staffName:"F <H>"};
  const saved=buildProductionPaperPayload(entries,beef,paper.totals,meta,"test");
  const restored=savedForm(JSON.parse(JSON.stringify(saved)));
  assert.equal(restored.finishedGrams,25020);
  assert.deepEqual(paperLines(restored.printable).inputs,[["6777","Pakistani Beef With Bone",25575]]);
  assert.deepEqual(paperLines(restored.printable).outputs.map(([code,,g])=>[code,g]),[["6780",19285],["6781",5735],["",555]]);
  assert.equal(buildBatchHtml([restored.printable],restored.details),buildBatchHtml([paper],meta));
});
test("archive preserves standalone and GRN-only layouts without current product profiles",()=>{
  const [standalone]=groupPapers([beef],[labels[4],labels[5]]);
  for(const paper of [grn,standalone]){
    const row=buildProductionPaperPayload(paper.entries,paper.recipe,paper.totals,details,"test");
    const restored=savedForm(row);
    assert.equal(buildBatchHtml([restored.printable],restored.details),buildBatchHtml([paper],details));
  }
});
test("older archive records retain stored input and aggregate weights",()=>{
  const restored=savedForm({label_details:null,issue_weight_grams:3000,minced_weight_grams:1200,
    boneless_weight_grams:1400,wastage_weight_grams:400});
  assert.equal(restored.finishedGrams,2600);
  assert.equal(paperLines(restored.printable).inputs[0][2],3000);
  assert.deepEqual(paperLines(restored.printable).outputs.map(row=>row[2]),[1200,1400,400]);
});

const {formPages,pageSize}=await import("../lib/production-paper.ts");
test("preview and print share the monochrome masthead, form fields and writing rows",()=>{
  for(const [paper,rows] of [[papers[1],9],[grn,24]]){
    const [page]=formPages(paper,details);
    const html=buildBatchHtml([paper],details);
    assert.match(html,/data:image\/png;base64,/);
    assert.match(html,/ALI ATEYA/);
    const header=page.cells.find(c=>c.text===(rows===9?"BARCODE":"Item Code"));
    assert.ok(header);
    assert.equal(page.rules.filter(r=>r.x===57 && r.w>650 && r.y>=header.y && r.y<890).length,rows+2);
    for(const c of page.cells) {
      assert.ok(c.x+c.w<=pageSize.width && c.y+c.h<=pageSize.height);
      assert.ok(html.includes(">"+c.text+"<"));
    }
  }
});
test("GRN page overflow keeps each product once with repeated header and footer",()=>{
  const outputs=Array.from({length:25},(_,i)=>({code:String(1000+i),name:"Product "+i}));
  const large={recipe:{issue:null,outputs},totals:{outputGrams:Object.fromEntries(outputs.map(o=>[o.code,1000]))}};
  const pages=formPages(large,details);
  assert.equal(pages.length,2);
  assert.ok(pages.every(page=>page.cells.some(c=>c.text==="ALI ATEYA")));
  assert.equal(pages.flatMap(p=>p.cells).filter(c=>c.text.startsWith("Product ")).length,25);
  assert.equal(pages[1].cells.filter(c=>c.text==="1024").length,1);
});

const vealRate={...veal.priceVersions["5061"][0],unitPriceFils:5500,weightStepGrams:5,roundingFils:5};
const shop={...veal,priceVersions:{...veal.priceVersions,"5061":[vealRate,{...vealRate,id:"other",unitPriceFils:5200}]}};
const missing={...label("5061",4265,4),barcode:"",sheetOrder:4,manualPlu:"5061",manualEvidence:true,
  unit:"5.500",printed:"23.460",matchedProfileId:"5061",autoConfirmed:false};
test("sheet 4 manual PLU carries rounded weight and value into the paper without inventing an EAN",()=>{
  const hit=printedProduct(shop,"5061","4.265 5.500 23.460");
  assert.equal(hit.grams,4265);
  assert.equal(hit.printed,23460);
  assert.equal(hit.profileId,"5061");
  assert.equal(printedProduct(shop,"5061","4.265 5.500 23.465"),undefined);
  const [paper]=groupPapers([shop],[missing]);
  assert.ok(paper.ready);
  assert.equal(paper.counts["5061"],1);
  assert.equal(paper.totals.issueGrams,4265);
  assert.equal(paper.totals.finishedValueFils,23460);
  const [saved]=buildProductionPaperPayload([missing],shop,paper.totals,details,"test").label_details;
  assert.equal(saved.barcode,"");
  assert.equal(saved.product_code,"5061");
  assert.equal(saved.entry_method,"manual_plu");
  assert.equal(saved.sheet_row,4);
  assert.equal(saved.sheet_order,4);
  assert.equal(saved.unit_price_fils,5500);
  assert.equal(saved.price_fils,23460);
});
test("manual verification rejects wrong rates, totals, steps, recipes, barcode overrides and unconfirmed values",()=>{
  for(const patch of [{unit:"5.200"},{printed:"23.465"},{weight:"4.264"},{matchedProfileId:"archived"},
    {manualPlu:"6780"},{barcode:labels[0].barcode},{autoConfirmed:true},{manualEvidence:false}]){
    assert.equal(verifyProductionLabel({...missing,...patch},shop).ok,false,JSON.stringify(patch));
  }
  assert.equal(manualProduct(shop,"5061","5061","0").ok,false);
  const [pending]=groupPapers([shop],[{...missing,confirmed:false}]);
  assert.equal(pending.totals.finishedGrams,0);
  assert.equal(pending.ready,false);
  const [paired]=groupPapers([shop],[label("5876",5000,3),missing]);
  assert.equal(paired.totals.issueGrams,5000);
  assert.equal(paired.totals.wastageGrams,735);
});

const {mixedGrn,inputProfiles,resolveRecipeProfiles,recipePriceVersions}=await import("../lib/recipe-profiles.ts");
const {mixedRecipes}=await import("../lib/production-batch.ts");
const {auditBatch}=await import("../lib/batch-audit.ts");
const {inferManualValues}=await import("../lib/production-core.ts");
const product=(item_code,product_name,unit_price_fils,trained=true,grn_only=false)=>({
  id:item_code,item_code,product_name,unit_price_fils,grn_only,weight_step_grams:5,rounding_fils:5,
  review_status:trained?"validated":"collecting",archived_at:null,price_version:1,
  pattern_mode:trained?"price5_verified":"unknown",barcode_prefix:null
});
const catalog=[product("5060","Arabic Lamb With Bone",4900,false),product("7454","Arabic Lamb Fat",2250),
  product("5089","Arabic Mutton Liver",4900),product("6544","Tikka",3750,false,true)];
const lamb={id:"lamb",name:"Arabic Lamb",issue:{code:"5060",name:"Arabic Lamb With Bone"},
  outputs:catalog.slice(1,3).map(p=>({code:p.item_code,name:p.product_name})),
  priceVersions:Object.fromEntries(catalog.map(p=>[p.item_code,recipePriceVersions(catalog,p.item_code)]))};
function sampleEAN(plu,total){
  const raw="96"+plu+learningPriceVerifier(total)+String(total).padStart(5,"0");
  return raw+(10-[...raw].reduce((a,b,i)=>a+Number(b)*(i%2?3:1),0)%10)%10;
}
test("untrained lamb input is selectable only as a paper input",()=>{
  assert.ok(inputProfiles(catalog).some(p=>p.id==="5060"));
  const refs={issue_profile_id:"5060",output_profile_ids:["7454","5089"]};
  assert.deepEqual(resolveRecipeProfiles(refs,catalog).errors,[]);
  assert.ok(resolveRecipeProfiles({...refs,output_profile_ids:["6544"]},catalog).errors.length);
  assert.equal(indexRecipes([lamb]).owners.has("5060"),false);
  assert.deepEqual(lamb.priceVersions["5060"],[]);
});
test("mixed photo batch generates only detected papers, with GRN manual check and output-only lamb",()=>{
  const grn=mixedGrn(catalog);
  const all=mixedRecipes([veal,beef,lamb,third],grn);
  const {owners,conflicts}=indexRecipes(all);
  assert.deepEqual(conflicts,[]);
  const chicken=sampleEAN("6544",5830);
  assert.equal(inferOcrValues(chicken,grn,"").matched,false);
  assert.equal(inferManualValues(chicken,grn,"2.355","3.750").matched,false);
  const rows=[["7454",1025,"0.455","2.250"],["5089",3235,"0.660","4.900"],["5089",3750,"0.765","4.900"],["6544",5830,"2.355","2.475"]].map(([code,total,weight,unit],i)=>{
    const barcode=sampleEAN(code,total),recipe=routeLabel(barcode,owners).recipe;
    const v=inferManualValues(barcode,recipe,weight,unit);
    assert.ok(v.matched,v.reason);
    return {id:"m"+i,barcode,recipeId:recipe.id,confirmed:true,manualEvidence:true,weight,unit,printed:v.printed,sheetId:"photo"+(i%2),sheetColumn:1,sheetRow:i+1};
  });
  const populated=groupPapers(all,[...labels,...rows]).filter(g=>g.entries.length);
  assert.equal(populated.length,4);
  assert.ok(populated.every(g=>g.ready));
  const issue=populated.find(g=>g.recipe.id==="lamb");
  assert.equal(issue.totals.wastageGrams,0);
  assert.deepEqual(paperLines(issue).inputs,[["5060","Arabic Lamb With Bone",1880]]);
  assert.equal(buildProductionPaperPayload(issue.entries,lamb,issue.totals,details,"test").issue_weight_grams,1880);
  assert.equal(populated.find(p=>!p.recipe.issue).totals.finishedGrams,2355);
});
test("shared outputs require an explicit assignment and overlapping photos warn",()=>{
  const alt={...third,outputs:veal.outputs};
  assert.equal(indexRecipes([alt,veal],{"5061":veal.id}).owners.get("5061").id,veal.id);
  const repeated=[{...labels[0],sheetId:"a"},{...labels[0],sheetId:"b"}];
  const result=auditBatch(groupPapers([veal],repeated),["a","b"].map((sheetId,i)=>({sheetId,photoNumber:i+1,detections:[]})),"2026-12-30","2026-12-30",[]);
  assert.ok(result.warnings.some(w=>w.includes("Possible repeat")));
});

test("missing output opens the exact confirmed input even when its barcode repeats on another sheet",()=>{
  const input=label("5876",17365,1);
  assert.equal(input.barcode,"9658768173651");
  const target={...input,id:"second-input",sheetId:"second",sheetOrder:5};
  const all=[input,label("5061",8000,2),target];
  const paper=groupPapers([veal],all)[0];
  assert.equal(paper.totals.issues.length,1);
  assert.equal(paper.totals.issues[0].entryId,target.id);
  assert.match(paper.totals.issues[0].reason,/has no output label below/);
  assert.equal(target.confirmed,true);
  const repaired=[...all,{...label("5061",7500,2),id:"recovered",sheetId:"second",sheetOrder:6}];
  assert.deepEqual(groupPapers([veal],repaired)[0].totals.issues,[]);
});
test("each warning retains its own target across pending, intervening and overweight stickers",()=>{
  const first=label("5876",8000,1),second=label("5876",8000,2),last=label("5061",9000,3);
  const issues=rows=>groupPapers([veal],rows)[0].totals.issues.map(i=>i.entryId);
  assert.deepEqual(issues([first,second,last]),[first.id,last.id]);
  assert.deepEqual(issues([first,last]),[first.id]);
  assert.deepEqual(issues([{...last,confirmed:false},{...last,id:"other",confirmed:false}]),[last.id,"other"]);
});
