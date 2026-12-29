import test from "node:test";
import assert from "node:assert/strict";
import {bahrainDate,buildOrderMessage,cleanOrderInput,displayOrderDate,fieldKey,fillOrderBlanks,formatOrderQuantity,
  orderFields,orderProducts,orderStatus,previousOrder,quantity,readOrderBook,saveOrderValues,validOrderDate,whatsappOrderUrl} from "../lib/meat-order.ts";
const k=fieldKey;
const sample={
  [k("kenya","received")]:"10",[k("kenya","display")]:"4",[k("kenya","store")]:"13",[k("kenya","order")]:"0",
  [k("droper","received")]:"0",[k("droper","display")]:"0",[k("droper","store")]:"0",[k("droper","order")]:"0",
  [k("pakistani","received")]:"2",[k("pakistani","display")]:"55",[k("pakistani","store")]:"0",
  [k("pakistani","leg")]:"0",[k("pakistani","shoulder")]:"0",
  [k("arabic-mutton","received")]:"0",[k("arabic-mutton","display")]:"4.500",[k("arabic-mutton","store")]:"0",[k("arabic-mutton","order")]:"0",
  [k("arabic-veal","received")]:"0",[k("arabic-veal","display")]:"11",[k("arabic-veal","store")]:"0",[k("arabic-veal","leg")]:"1",
  [k("veal-liver","received")]:"0",[k("veal-liver","display")]:"0",[k("veal-liver","order")]:"5"
};
test("daily date follows Bahrain midnight regardless of host timezone",()=>{
  assert.equal(bahrainDate(new Date("2026-12-28T20:59:59Z")),"2026-12-28");
  assert.equal(bahrainDate(new Date("2026-12-28T21:00:00Z")),"2026-12-29");
  assert.equal(bahrainDate(new Date("2026-12-31T21:00:00Z")),"2027-01-01");
  assert.equal(displayOrderDate("2026-12-29"),"29/12/2026");
  assert.equal(validOrderDate("2026-02-29"),false);
  assert.equal(validOrderDate("2028-02-29"),true);
});
test("six independent products generate the user's WhatsApp format with stock balance, cuts and kg precision",()=>{
  assert.equal(orderProducts.length,6);
  assert.deepEqual(orderStatus(sample),{invalid:[],completed:6,ordered:2,filled:24,total:24,ready:true});
  assert.equal(buildOrderMessage("2026-12-28",sample),`MEAT.ORDER.SEEF.ARAD
DATE:  28/12/2026

KENYA MUTTON
Received : 10 pcs
BALANCE in Display : 4 pcs
Balance in store : 13 pcs
ORDER : no pcs

AFRICAN DROPER LAMB
Received : no pcs
BALANCE in Display : no kg
Balance in store : no pcs
ORDER : no pcs

PAKISTANI BEEF
Received : 2 pcs
BALANCE in Display : 55 kg
Balance in store : no pcs
ORDER : no pcs leg, no pcs shoulder

ARABIC MUTTON
Received : no pcs
BALANCE in Display : 4.500 kg
Balance in store : no pcs
ORDER : no pcs

ARABIC VEAL BEEF
Received : no pcs
BALANCE in Display : 11 kg
Balance in store : no pcs
ORDER : 1 pcs leg

ARABIC VEAL LIVER
Received : no kg
BALANCE : no kg
ORDER : 5 kg`);
});
test("weights and piece counts keep units and cannot silently convert blank, invalid or fractional pieces",()=>{
  assert.equal(quantity("", "pcs"),null);
  assert.equal(quantity("-", "kg"),null);
  assert.equal(quantity("1.5","pcs"),null);
  assert.equal(quantity("4.5001","kg"),null);
  assert.equal(quantity("1e5","kg"),null);
  assert.equal(quantity("4.500","kg"),4.5);
  assert.equal(quantity(".5","kg"),.5);
  assert.equal(cleanOrderInput("٤٫٥٠٠"),"4.500");
  assert.equal(cleanOrderInput("۱,۵۰۰"),"1.500");
  assert.equal(formatOrderQuantity("0","kg"),"no kg");
  assert.equal(formatOrderQuantity(".5","kg"),"0.500 kg");
  assert.equal(formatOrderQuantity("55","kg"),"55 kg");
  assert.throws(()=>buildOrderMessage("2026-12-28",{...sample,"kenya:received":""}),/Complete/);
  assert.throws(()=>buildOrderMessage("2026-12-28",{...sample,"kenya:received":"1.5"}),/Complete/);
});
test("blank-to-No is explicit and preserves all entered amounts, invalid entries and optional liver store",()=>{
  const partial={"kenya:received":"10","kenya:display":"1.5"};
  assert.equal(orderStatus(partial).ready,false);
  const filled=fillOrderBlanks(partial);
  assert.equal(filled["kenya:received"],"10");
  assert.equal(filled["kenya:display"],"1.5");
  assert.equal(filled["kenya:store"],"0");
  assert.equal(filled["veal-liver:store"],undefined);
  assert.equal(orderStatus(filled).ready,false);
  assert.equal(orderStatus(fillOrderBlanks({})).ready,true);
  assert.equal(orderStatus({...sample,"veal-liver:store":"3.750"}).ready,true);
  assert.match(buildOrderMessage("2026-12-29",{...sample,"veal-liver:store":"3.750"}),/ARABIC VEAL LIVER\nReceived : no kg\nBALANCE : no kg\nBalance in store : 3.750 kg/);
});
test("today is a distinct record and copying an older order never changes or overwrites history",()=>{
  const first=saveOrderValues({},"2026-12-28",sample,100);
  const previous=previousOrder(first,"2026-12-29");
  const next=saveOrderValues(first,"2026-12-29",{...previous.values,"kenya:order":"3"},200);
  assert.equal(next["2026-12-28"].values["kenya:order"],"0");
  assert.equal(next["2026-12-29"].values["kenya:order"],"3");
  assert.equal(previousOrder(next,"2026-12-29").date,"2026-12-28");
  assert.match(buildOrderMessage("2026-12-29",next["2026-12-29"].values),/DATE:  29\/12\/2026/);
  assert.deepEqual(readOrderBook(JSON.stringify(next)),next);
  assert.throws(()=>readOrderBook('{"nonsense":{}}'),/Invalid/);
  assert.deepEqual(readOrderBook(null),{});
});
test("WhatsApp deep link carries the complete encoded message including line breaks and special characters",()=>{
  const text=buildOrderMessage("2026-12-28",sample);
  const url=new URL(whatsappOrderUrl(text));
  assert.equal(url.protocol,"whatsapp:");
  assert.equal(url.host,"send");
  assert.equal(url.searchParams.get("text"),text);
  assert.equal(new Set(orderFields.map(f=>f.key)).size,orderFields.length);
});
