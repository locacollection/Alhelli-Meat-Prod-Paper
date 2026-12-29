import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {blankOrderData,buildOrderMessage,saveOrderValues,readOrderData,markOrderShare,orderProducts} from "../lib/meat-order.ts";
const hooks=registerHooks({resolve(s,c,next){return next(s.startsWith("./")&&!s.endsWith(".ts")?s+".ts":s,c)}});
const {applyOrderMessage}=await import("../lib/order-message-import.ts");
const {report}=await import("../lib/analytics.ts");
const {exportReport}=await import("../lib/analytics-export.ts");
hooks.deregister();
const today="2025-04-06",prior="2025-04-05";
const source=buildOrderMessage(today,{"kenya:display":"6","pakistani:leg":"2","arabic-veal:shoulder":"1","veal-liver:order":"1.25","arabic-mutton:display":"2.5","arabic-veal:received":"1"}).replaceAll("MEAT.ORDER.SEEF.ARAD","MEAT ORDER SEEF ARAD").replace("1 pc\n","1 pcs\n");
test("complete WhatsApp order round-trips with separate cuts, explicit zero and decimal kg",()=>{
 const data=blankOrderData();
 const {next,date,replacing}=applyOrderMessage(data,source,today);
 assert.equal(date,today);assert.equal(replacing,false);assert.deepEqual(data.book,{});
 const saved=readOrderData(JSON.stringify(next)),v=saved.book[today].values;
 assert.equal(v["pakistani:leg"],"2");assert.equal(v["pakistani:shoulder"],"0");
 assert.equal(v["arabic-veal:shoulder"],"1");assert.equal(v["veal-liver:order"],"1.250");
 assert.equal(v["kenya:received"],"0");
 const replaced=applyOrderMessage(saved,buildOrderMessage(today,v),today);
 assert.equal(replaced.replacing,true);assert.deepEqual(replaced.next.book[today].values,v);
});
test("refuse wrong units, incomplete, duplicate cuts, future dates and incompatible products",()=>{
 for(const text of [source+"\nextra",source.replace("Received: No","Received: 6 kg"),source.replace("2 pcs Leg","2 pcs Leg 2 pcs Leg"),source.replace("06/04","07/04"),source.replace("Received: No","")])
   assert.throws(()=>applyOrderMessage(blankOrderData(),text,today));
 assert.throws(()=>applyOrderMessage({...blankOrderData(),products:orderProducts.slice(1)},source,today));
});
test("past edit updates following delivery analytics without changing today's values, unknowns or share marks",()=>{
 const {next}=applyOrderMessage(blankOrderData(),source,today);
 next.book=saveOrderValues(next.book,prior,{"kenya:order":"1"});
 next.book[prior].imported=true;
 const data=markOrderShare(next,prior);
 const summary=d=>report("Orders",{start:today,end:today},[],d,[]);
 assert.equal(Object.fromEntries(summary(data).cards)["Short / missed"],"0 / 1");
 const edited={...data,book:saveOrderValues(data.book,prior,{"kenya:order":"0"})};
 assert.equal(edited.book[prior].imported,true);
 assert.equal(edited.book[today],data.book[today]);assert.equal(edited.shares[prior].count,1);
 const r=summary(edited);
 assert.equal(Object.fromEntries(r.cards)["Short / missed"],"0 / 0");
 assert.deepEqual(r.plots.find(p=>p.title==="Cuts requested").points[0].values,[2,1]);
 assert.ok(r.plots.every(p=>p.points.some(b=>b.values.some(Boolean))));
 assert.match(exportReport("Orders",r).csv,/Actual receipts/);
});
