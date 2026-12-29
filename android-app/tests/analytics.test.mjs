import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {blankOrderData,orderProducts} from "../lib/meat-order.ts";
const hooks=registerHooks({resolve(s,c,next){return next(s.startsWith("./")&&!s.endsWith(".ts")?s+".ts":s,c)}});
const {report,previous,validPeriod}=await import("../lib/analytics.ts");
const {exportReport}=await import("../lib/analytics-export.ts");
hooks.deregister();
const date="2026-12-29",period={start:date,end:date},prior="2026-12-28";
const label={product_code:"6780",product_name:"Minced",source:"normal",weight_grams:9000,recipe:{issue:{code:"6777",name:"Beef"}}};
const paper={id:"paper1",production_date:date,label_details:[label],issue_weight_grams:10000,wastage_weight_grams:1000,finished_value_fils:40500};
const grn={...paper,id:"grn",label_details:[{...label,recipe:{mode:"grn-only"}}]};
test("equal length comparison and invalid dates",()=>{
 assert.deepEqual(previous(period),{start:prior,end:prior});
 assert.equal(validPeriod({start:date,end:prior}),false);
 assert.equal(validPeriod({start:"2026-02-30",end:date}),false);
});
test("separate GRNs, weighted yields, value in fils, recipe filter",()=>{
 const data=[paper,grn,{...paper,production_date:prior},{...paper,issue_weight_grams:9000,wastage_weight_grams:0}];
 const r=report("Production",period,data,null,[]);
 const cards=Object.fromEntries(r.cards);
 assert.equal(cards.Output,"18 kg");assert.equal(cards.Yield,"94.7%");assert.equal(cards["GRN only"],"9 kg");
 assert.equal(cards["Production value"],"81.000 BHD");
 assert.deepEqual(report("Production",period,data,null,[],"6777").plots[0].points[0].values,[19,18,1]);
 assert.equal(report("Production",period,data,null,[],"GRN only").cards.length,1);
});
const products=orderProducts.filter(p=>["kenya","veal-liver"].includes(p.id));
const book=()=>({...blankOrderData(),book:{
 [prior]:{date:prior,products,values:{"kenya:order":"10","kenya:store":"2","kenya:display":"1","veal-liver:order":"2.5"}},
 [date]:{date,products,values:{"kenya:received":"7","kenya:display":"2","kenya:store":"3","veal-liver:received":"3"}}
}});
test("actual receipts matched to yesterday, kg and pcs never combined, excess capped",()=>{
 const r=report("Orders",period,[],book(),[]);
 const cards=Object.fromEntries(r.cards);
 assert.equal(cards["Fulfilment · pcs"],"70.0%");assert.equal(cards["Fulfilment · kg"],"100.0%");
 assert.deepEqual(r.plots.find(x=>x.unit==="pcs"&&x.title.startsWith("Delivery")).points[0].values,[10,7]);
});
test("missing receipts are different from explicit zero and no record is mutated",()=>{
 const data=book();delete data.book[date].values["kenya:received"];
 const before=JSON.stringify(data);
 assert.equal(Object.fromEntries(report("Orders",period,[],data,[]).cards)["Short / missed"],"0 / 0");
 assert.equal(JSON.stringify(data),before);
 data.book[date].values["kenya:received"]="0";
 assert.equal(Object.fromEntries(report("Orders",period,[],data,[]).cards)["Short / missed"],"0 / 1");
});
test("estimated consumption uses actual receipt and closing counts",()=>{
 const r=report("Stock",period,[],book(),[],"kenya:7187");
 assert.deepEqual(r.plots[0].points[0].values,[5,5]);
});
test("scanner compares modes and excludes out of scope results from verification",()=>{
 const scan={id:"s",date,seconds:4,mode:"fast",verified:3,review:1,possible:0,excluded:2,issues:["6777"],corrections:["2"]};
 const r=report("Scanner",period,[],null,[scan,{...scan,id:"d",mode:"deep",seconds:10}]);
 assert.equal(Object.fromEntries(r.cards)["Auto-verified"],"75.0%");
 assert.deepEqual(r.plots[0].points[0].values,[4,10]);
});
test("empty records have no fabricated output and reports escape text",()=>{
 const r=report("Production",period,[],null,[]);
 assert.deepEqual(r.cards,[]);assert.deepEqual(r.plots,[]);
 const out=exportReport("=X<script>",report("Production",period,[paper],null,[]));
 assert.ok(!out.html.includes("<script>"));assert.ok(out.csv.includes("'=X"));assert.ok(out.csv.includes("40.5"));
});
test("historical demand estimate does not include order day or future observations",()=>{
 const data=book();data.book={};
 for(let d=20;d<=29;d++){
   const key="2026-12-"+d;
   data.book[key]={date:key,products:[products[0]],values:{"kenya:display":"2","kenya:store":"0","kenya:received":d===28?"50":d===29?"3":"2"}};
 }
 const r=report("Stock",period,[],data,[]);
 assert.deepEqual(r.plots.find(p=>p.title==="Demand backtest").points[0].values,[2,3]);
 assert.equal(Object.fromEntries(r.cards)["Mean forecast error · pcs"],"1 pcs");
});
