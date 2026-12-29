import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {blankOrderData,readOrderData,displayUnit,deliveryChecks,buildOrderMessage} from "../lib/meat-order.ts";
const hooks=registerHooks({resolve(s,c,next){return next(s.startsWith("./")&&!s.endsWith(".ts")?s+".ts":s,c)}});
const {prepareOrderImport}=await import("../lib/order-import.ts");
hooks.deregister();
const date="2025-01-02",today="2025-01-03";
const row="|3 2 0 7|0 0 0 0|1 12 1 3 2|0 2p 0 1|1 0 0 0 0|? 2.5 0 3";
const batch="SEEF1 2\n2025-01-01"+row+"\n"+date+row;
test("archive import preserves units, unknowns and prior records across reload",()=>{
 const original=blankOrderData();
 const result=prepareOrderImport(original,batch,today);
 assert.deepEqual(original.book,{});
 assert.equal(result.added.length,2);
 const saved=readOrderData(JSON.stringify(result.next)),entry=saved.book[date];
 assert.equal(displayUnit(entry.products[3]),"pcs");
 assert.equal(displayUnit(saved.products[3]),"kg");
 assert.equal(entry.values["pakistani:shoulder"],"2");
 assert.equal(entry.values["veal-liver:received"],undefined);
 assert.match(buildOrderMessage(date,entry.values,entry.products,saved.format,entry.imported),/Unknown/);
 assert.equal(deliveryChecks(saved.book,date,entry.products)[5].status,"not-entered");
 const again=prepareOrderImport(saved,batch.replaceAll("12","15"),today);
 assert.deepEqual(again.next,saved);
 assert.equal(again.skipped.length,2);
});
test("reject incomplete, repeated, invalid and current orders atomically",()=>{
 const data=blankOrderData();
 for(const input of [batch.slice(0,-1),batch.replace(date,today),batch.replace(date,"2025-01-01"),batch.replace("2p","2.5p"),batch.replace("SEEF1 2","SEEF1 3")])
   assert.throws(()=>prepareOrderImport(data,input,today));
 assert.deepEqual(data.book,{});
});
