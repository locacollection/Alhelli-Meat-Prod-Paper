import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
const hooks=registerHooks({resolve(spec,ctx,next){return next(spec==="./meat-order"?spec+".ts":spec,ctx);}});
const {stockMovements,stockMovementsForData,smartOrderRecommendations,supplierStatistics,weeklyOrderReport,orderCalendar,shiftOrderDate,shiftOrderMonth}=await import("../lib/order-analytics.ts");
hooks.deregister();
import {blankOrderData,buildOrderMessage,deleteOrderFromHistory,makeOrderProduct,markOrderShare,orderProducts,orderStatus,productConfig,productsForOrder,readOrderData,saveOrderValues,setOrderPlanningValue} from "../lib/meat-order.ts";

const product=id=>orderProducts.find(p=>p.id===id),kenya=product("kenya"),date="2026-12-29",prev="2026-12-28";
const entry=(data,when,values,products=orderProducts)=>({...data,book:saveOrderValues(data.book,when,values,products,100)});
const counts=(display,store,received,order="0")=>({"kenya:display":String(display),"kenya:store":String(store),"kenya:received":String(received),"kenya:order":String(order)});
const movement=(data,when=date,id="kenya")=>stockMovements(data.book,when,productsForOrder(data,when)).find(x=>x.product.id===id);
const recommendation=(data,when=date,id="kenya",smart=true,field="order")=>smartOrderRecommendations(data,when,smart).find(r=>r.product.id===id&&r.field.id===field);
const target=(data,qty,id="kenya",field="order")=>setOrderPlanningValue(data,date,recommendation(data,date,id,false,field).key,"target",String(qty));

test("opening + actual receipts - closing uses the previous calendar day's combined stock, not the prior request",()=>{
  let data=entry(blankOrderData(),prev,counts(3,2,9,100));
  data=entry(data,date,counts(4,2,7,0));
  const row=movement(data);
  assert.equal(row.status,"complete");
  assert.equal(row.opening,5); assert.equal(row.received.value,7);
  assert.equal(row.available,12); assert.equal(row.closing,6); assert.equal(row.used,6); assert.equal(row.unit,"pcs");
  assert.equal(orderStatus(data.book[date].values).ready,true);
  data=entry(data,prev,counts(3,2,9,1));
  assert.equal(movement(data).used,6);
});

test("stock movement does not learn from missing, malformed, inconsistent, mismatched unit or missing yesterday records",()=>{
  let data=entry(blankOrderData(),"2026-12-27",counts(3,2,7));
  data=entry(data,date,counts(4,2,7));
  assert.equal(movement(data).status,"missing-opening");
  data=entry(data,prev,counts(3,2,7));
  for(const [values,status] of [
    [{"kenya:display":"4","kenya:store":"2"},"missing-count"],
    [counts(4,2,"bad"),"invalid"],
    [counts(9,9,1),"inconsistent"],
  ]){
    const row=movement(entry(data,date,values));
    assert.equal(row.status,status);
    assert.equal(row.used,null);
  }
  const kg=makeOrderProduct("kenya",{...productConfig(kenya),display:"kg"});
  const mixed=entry(data,date,counts(4,2,7),[kg]);
  assert.equal(movement(mixed).status,"mixed-unit");
  const zero=entry(data,date,counts(0,2,7),[kg]);
  assert.equal(movement(zero).status,"complete");
  assert.equal(movement(zero).unit,"pcs");
  const changed=makeOrderProduct("kenya",{...productConfig(kenya),code:"9999"});
  assert.equal(movement(entry(data,date,counts(4,2,7),[changed])).status,"missing-opening");
});

test("three complete recent stock days learn a one-day target from actual depletions and do not include today",()=>{
  let data=entry(blankOrderData(),"2026-12-25",counts(5,0,0,999));
  for(const [when,used] of [["2026-12-26",4],["2026-12-27",6],["2026-12-28",5]])
    data=entry(data,when,counts(5,0,used,999));
  data=entry(data,date,counts(2,0,100,999));
  let row=recommendation(data);
  assert.equal(row.forecast.samples,3);
  assert.equal(row.forecast.method,"average");
  assert.equal(row.forecast.target,5);assert.equal(row.recommended,3);assert.equal(row.source,"learned");
  assert.equal(recommendation(data,date,"kenya",false).recommended,null);
  data=target(data,8);
  row=recommendation(data);
  assert.equal(row.effectiveTarget,8);assert.equal(row.recommended,6);
  assert.equal(recommendation(data,date,"kenya",false).recommended,6);
  assert.equal(data.book[date].values["kenya:order"],"999"); // advisory only
});

test("learned Wednesday demand uses at least two historical Wednesdays and ignores current/future, gaps and stockout days",()=>{
  let data=blankOrderData();
  // Tue 29 Dec -> Wed 30 Dec target. Two prior Wednesdays have higher depletion.
  for(const [when,qty] of [["2026-12-15",1],["2026-12-16",9],["2026-12-17",2],["2026-12-22",1],["2026-12-23",11],["2026-12-24",2]])data=entry(data,when,counts(5,0,qty));
  data=entry(data,"2026-12-25",counts(0,0,0)); // actual depletion 5
  data=entry(data,"2026-12-26",counts(0,0,0)); // out of stock, no observable demand
  data=entry(data,date,counts(4,0,0));
  data=entry(data,"2026-12-30",counts(4,0,999));
  const row=recommendation(data);
  assert.equal(row.forecast.method,"weekday");
  assert.equal(row.forecast.weekdaySamples,2);assert.equal(row.forecast.target,10);assert.equal(row.recommended,6);
  assert.equal(row.forecast.samples,5);
});

test("forecast falls back safely on fixed targets, rejects invalid targets and keeps split-cut recommendations separate",()=>{
  let data=entry(blankOrderData(),prev,counts(2,1,2));
  data=entry(data,date,{...counts(1,0,4),"pakistani:display":"3","pakistani:store":"1"});
  data=target(data,6);data=target(data,4,"pakistani","leg");
  const row=recommendation(data);
  assert.equal(row.forecast,null);assert.equal(row.recommended,5);assert.equal(row.source,"fixed");
  const leg=recommendation(data,date,"pakistani",true,"leg");
  assert.equal(leg.forecast,null);assert.equal(leg.recommended,null);assert.match(leg.learningNote,/cut usage/);
  data=setOrderPlanningValue(data,date,leg.key,"count","2");
  assert.equal(recommendation(data,date,"pakistani",true,"leg").recommended,2);
  data=target(data,"bad");
  assert.equal(recommendation(data).recommended,null);
  assert.equal(orderStatus(data.book[date].values).ready,true);
});

test("fractional kg historical depletion is rounded up to three decimals without combining incompatible stock",()=>{
  const liver=product("veal-liver"),values=(received)=>({"veal-liver:display":"1.000","veal-liver:store":"0","veal-liver:received":String(received)});
  let data=entry(blankOrderData(),"2026-12-25",values(0),[liver]);
  for(const [when,received] of [["2026-12-26",1.001],["2026-12-27",1.002],["2026-12-28",1.002]])data=entry(data,when,values(received),[liver]);
  data=entry(data,date,{"veal-liver:display":"0.5","veal-liver:store":"0.1","veal-liver:received":"0"},[liver]);
  const row=recommendation(data,date,"veal-liver");
  assert.equal(row.forecast.target,1.002);assert.equal(row.remaining,.6);assert.equal(row.recommended,.402);
});

test("supplier stats use exact previous requests and explicit receipts, treat five delivery cases neutrally, and track missing data",()=>{
  let data=blankOrderData();
  const records=[
    ["2026-12-20","0","10"],["2026-12-21","10","10"],["2026-12-22","7","10"],["2026-12-23","12","10"],
    ["2026-12-24","0","0"],["2026-12-25","5","10"],["2026-12-26","","10"],["2026-12-29","5","2"]
  ];
  for(const [when,received,order] of records)data=entry(data,when,{"kenya:received":received,"kenya:order":order},[kenya]);
  const stats=supplierStatistics(data.book,date,30);
  assert.equal(stats.daysRecorded,8);
  assert.equal(stats.counts.matched,1);assert.equal(stats.counts.short,1);assert.equal(stats.counts.extra,1);assert.equal(stats.counts["not-received"],1);
  assert.equal(stats.counts.unplanned,1);assert.equal(stats.counts["not-entered"],1);assert.equal(stats.counts["no-history"],2);
  assert.equal(stats.products.length,1);
  assert.equal(supplierStatistics(data.book,date,2).daysRecorded,1);
});

test("weekly report retains per-unit and per-cut totals, records complete usage days and ignores missing days",()=>{
  const leg=product("pakistani");
  let data=entry(blankOrderData(),"2026-12-22",counts(3,2,0,0),[kenya]);
  data=entry(data,"2026-12-23",{...counts(3,2,4,5),"pakistani:leg":"1","pakistani:shoulder":"2","pakistani:received":"3"},[kenya,leg]);
  const changed=makeOrderProduct("kenya",{...productConfig(kenya),received:"kg",orderUnit:"kg"});
  data=entry(data,"2026-12-24",{...counts(3,2,2.5,2.5),"pakistani:leg":"3","pakistani:shoulder":"0","pakistani:received":"0"},[changed,leg]);
  data=markOrderShare(markOrderShare(data,"2026-12-23",100),"2026-12-23",200);
  const report=weeklyOrderReport(data,date);
  assert.equal(report.start,"2026-12-23");assert.equal(report.daysRecorded,2);assert.equal(report.sharesOpened,2);
  const k=report.products.find(r=>r.product.id==="kenya");
  assert.deepEqual(k.ordered.map(x=>[x.unit,x.value]),[["pcs",5],["kg",2.5]]);
  assert.deepEqual(k.received.map(x=>[x.unit,x.value]),[["pcs",4],["kg",2.5]]);
  assert.equal(k.validUsageDays,1);assert.equal(k.used[0].value,4);
  const p=report.products.find(r=>r.product.id==="pakistani");
  assert.deepEqual(p.ordered.map(x=>[x.label,x.value]),[["Leg",4],["Shoulder",2]]);
});

test("share markers record attempts without changing exported message, persist, and are deleted only with their exact date",()=>{
  let data=entry(blankOrderData(),prev,counts(2,3,4,5));
  data=entry(data,date,counts(3,2,5,1));
  data=target(data,10);
  const message=buildOrderMessage(date,data.book[date].values);
  data=markOrderShare(markOrderShare(markOrderShare(data,date,100),date,200),prev,300);
  assert.deepEqual(data.shares[date],{count:2,lastOpenedAt:200});
  assert.equal(buildOrderMessage(date,data.book[date].values),message);
  assert.deepEqual(readOrderData(JSON.stringify(data)),data);
  const noRecord=markOrderShare(data,"2027-01-01",400);
  assert.equal(noRecord,data);
  data=setOrderPlanningValue(data,date,recommendation(data).key,"count","4");
  const deleted=deleteOrderFromHistory(data,date);
  assert.equal(deleted.book[date],undefined);assert.equal(deleted.shares[date],undefined);assert.equal(deleted.planning.counts[date],undefined);
  assert.deepEqual(deleted.book[prev],data.book[prev]);assert.deepEqual(deleted.shares[prev],data.shares[prev]);assert.deepEqual(deleted.planning.targets,data.planning.targets);
  assert.deepEqual(readOrderData(JSON.stringify(deleted)),deleted);
  assert.equal(deleteOrderFromHistory(deleted,date),deleted);
});

test("deleting an erroneous prior order leaves a gap, removing dependent movement and delivery comparisons",()=>{
  let data=entry(blankOrderData(),prev,counts(5,0,0,10));
  data=entry(data,date,counts(3,0,7,3));
  assert.equal(movement(data).used,9);
  assert.equal(supplierStatistics(data.book,date,1).counts.short,1);
  const deleted=deleteOrderFromHistory(data,prev);
  assert.equal(movement(deleted).status,"missing-opening");
  assert.equal(supplierStatistics(deleted.book,date,1).counts["no-history"],1);
  assert.equal(deleted.book[date].values["kenya:received"],"7");
});

test("calendar uses Bahrain calendar dates, leap years, month boundaries and exact saved/share markers",()=>{
  let data=entry(blankOrderData(),"2024-02-29",counts(1,1,1));
  data=markOrderShare(data,"2024-02-29",123);
  const cells=orderCalendar(data,"2024-02","2024-02-29");
  assert.equal(cells.length%7,0);assert.equal(cells.filter(Boolean).length,29);
  const day=cells.find(x=>x?.date==="2024-02-29");
  assert.deepEqual(day,{date:"2024-02-29",day:29,saved:true,shareOpened:true,today:true});
  assert.equal(cells.find(x=>x?.date==="2024-02-28").saved,false);
  const deleted=orderCalendar(deleteOrderFromHistory(data,"2024-02-29"),"2024-02","2024-02-29");
  assert.equal(deleted.find(x=>x?.day===29).shareOpened,false);assert.equal(deleted.find(x=>x?.day===29).saved,false);
  assert.equal(shiftOrderDate("2027-01-01",-1),"2026-12-31");
  assert.equal(shiftOrderMonth("2027-01",-1),"2026-12");
});

test("explicit historical mixed-unit stock counts can support learning without estimating a weight conversion",()=>{
  const droper=product("droper");
  const physical=(received)=>({"droper:display":"15.5","droper:store":"1","droper:received":String(received)});
  let data=blankOrderData();
  for(const when of ["2026-12-25","2026-12-26","2026-12-27","2026-12-28",date]){
    data=entry(data,when,physical(3),[droper]);
    const row=recommendation(data,when,"droper",false);
    data=setOrderPlanningValue(data,when,row.key,"count",when===date?"1":"2");
  }
  const raw=stockMovements(data.book,date,[droper])[0];assert.equal(raw.status,"mixed-unit");
  const counted=stockMovementsForData(data,date,[droper])[0];assert.equal(counted.status,"complete");
  assert.equal(counted.source,"counted");assert.equal(counted.unit,"pcs");assert.equal(counted.used,4);
  const rec=recommendation(data,date,"droper");assert.equal(rec.forecast.target,3);assert.equal(rec.recommended,2);
  data=entry(data,date,{"droper:display":"18","droper:store":"1","droper:received":"3"},[droper]);
  assert.equal(stockMovementsForData(data,date,[droper])[0].status,"mixed-unit");
  assert.equal(recommendation(data,date,"droper").recommended,null);
});
