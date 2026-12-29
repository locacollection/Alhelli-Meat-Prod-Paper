import test from "node:test";
import assert from "node:assert/strict";
import {bahrainDate,blankOrderData,buildOrderMessage,defaultOrderFormat,cleanOrderInput,compatibleValues,displayOrderDate,displayUnit,fieldKey,
 formatCutOrder,formatOrderQuantity,makeOrderProduct,orderFields,orderProducts,orderStatus,previousOrder,productConfig,productsForOrder,putOrderProduct,
 quantity,readOrderData,replaceOrderCatalog,saveOrderValues,setOrderDisplayUnit,shareOrderText,validateOrderFormat,validOrderDate,whatsappOrderUrl} from "../lib/meat-order.ts";

const k=fieldKey;
const sample={
  [k("kenya","received")]:"10",[k("kenya","display")]:"4",[k("kenya","store")]:"13",
  [k("pakistani","received")]:"2",[k("pakistani","display")]:"55",
  [k("arabic-mutton","display")]:"4.500",
  [k("arabic-veal","display")]:"11",[k("arabic-veal","leg")]:"1",
  [k("veal-liver","order")]:"5"
};
test("daily date follows Bahrain midnight regardless of host timezone",()=>{
  assert.equal(bahrainDate(new Date("2026-12-28T20:59:59Z")),"2026-12-28");
  assert.equal(bahrainDate(new Date("2026-12-28T21:00:00Z")),"2026-12-29");
  assert.equal(bahrainDate(new Date("2026-12-31T21:00:00Z")),"2027-01-01");
  assert.equal(displayOrderDate("2026-12-29"),"29/12/2026");
  assert.equal(validOrderDate("2026-02-29"),false);
  assert.equal(validOrderDate("2028-02-29"),true);
});
test("six saved product codes stay in the catalogue, while default exports contain only names and quantities",()=>{
  assert.deepEqual(orderProducts.map(p=>p.code),["7187","6773","6777","5060","5876","5088"]);
  assert.deepEqual(orderStatus(sample),{invalid:[],completed:6,ordered:2,filled:9,total:26,ready:true});
  assert.equal(buildOrderMessage("2026-12-28",sample),`*MEAT.ORDER.SEEF.ARAD*
*Date:* 28/12/2026

*KENYA MUTTON*
Received: 10 pcs
Display balance: 4 pcs
Store balance: 13 pcs
*Order:* No

*AFRICAN DROPER LAMB*
Received: No
Display balance: No
Store balance: No
*Order:* No

*PAKISTANI BEEF*
Received: 2 pcs
Display balance: 55 kg
Store balance: No
*Order:* No

*ARABIC MUTTON*
Received: No
Display balance: 4.500 kg
Store balance: No
*Order:* No

*ARABIC VEAL BEEF*
Received: No
Display balance: 11 kg
Store balance: No
*Order:* 1 pcs Leg

*ARABIC VEAL LIVER*
Received: No
Display balance: No
Store balance: No
*Order:* 5 kg`);
  const exported=buildOrderMessage("2026-12-28",sample);
  for(const p of orderProducts)assert.ok(!exported.includes(p.code));
  assert.match(buildOrderMessage("2026-12-29",{...sample,"arabic-veal:shoulder":"2"}),/\*Order:\* 1 pcs Leg · 2 pcs Shoulder/);
});
test("entire untouched order shares as No without falsely counting edited fields",()=>{
  const status=orderStatus({});
  assert.deepEqual(status,{invalid:[],completed:6,ordered:0,filled:0,total:26,ready:true});
  const message=buildOrderMessage("2026-12-29",{});
  assert.equal((message.match(/Received: No/g)??[]).length,6);
  assert.equal((message.match(/Store balance: No/g)??[]).length,6);
  assert.match(message,/\*Order:\* No/);
});
test("zero, no and empty quantities are No, while invalid entries still block sharing",()=>{
  for(const value of [""," ","0","No",undefined])assert.equal(quantity(value,"pcs"),0);
  assert.equal(quantity("-", "kg"),null);
  assert.equal(quantity(".", "kg"),null);
  assert.equal(quantity("1.5","pcs"),null);
  assert.equal(quantity("4.5001","kg"),null);
  assert.equal(quantity("1e5","kg"),null);
  assert.equal(quantity("4.500","kg"),4.5);
  assert.equal(quantity(".5","kg"),.5);
  assert.equal(cleanOrderInput("٤٫٥٠٠"),"4.500");
  assert.equal(cleanOrderInput("۱,۵۰۰"),"1.500");
  assert.equal(formatOrderQuantity("0","kg"),"No");
  assert.equal(formatOrderQuantity(".5","kg"),"0.500 kg");
  assert.equal(formatOrderQuantity("55","kg"),"55 kg");
  assert.equal(formatOrderQuantity("1","pcs"),"1 pc");
  assert.throws(()=>buildOrderMessage("2026-12-28",{...sample,"kenya:received":"1.5"}),/Correct/);
});
const customConfig={code:"01234",name:"Fresh Chicken",received:"kg",display:"pcs",store:"kg",orderUnit:"kg",orderType:"quantity"};
test("custom product code, name, independent units and order type generate correct fields and formatted output",()=>{
  const product=makeOrderProduct("custom-1",customConfig);
  const products=putOrderProduct(orderProducts,product);
  assert.equal(products.length,7);
  assert.equal(product.code,"01234");
  assert.equal(product.name,"FRESH CHICKEN");
  assert.deepEqual(product.fields.map(f=>f.unit),["kg","pcs","kg","kg"]);
  assert.match(buildOrderMessage("2026-12-29",{"custom-1:received":"2.5","custom-1:display":"3","custom-1:order":"1.125"},products),
    /\*FRESH CHICKEN\*\nReceived: 2.500 kg\nDisplay balance: 3 pcs\nStore balance: No\n\*Order:\* 1.125 kg/);
  const cuts=makeOrderProduct("custom-cuts",{...customConfig,code:"1111",orderType:"cuts"});
  assert.deepEqual(cuts.fields.filter(f=>f.order).map(f=>[f.id,f.unit]),[["leg","pcs"],["shoulder","pcs"]]);
  assert.throws(()=>putOrderProduct(products,makeOrderProduct("another",{...customConfig,code:"7187"})),/already exists/);
  assert.throws(()=>makeOrderProduct("x",{...customConfig,code:"abc"}),/numeric/);
  assert.throws(()=>makeOrderProduct("x",{...customConfig,name:"CHICKEN\nFORGED"}),/valid product name/);
});
test("V1 orders migrate all original values and codes, including blank new shoulder, with no silent conversion",()=>{
  const legacy={"2026-12-28":{date:"2026-12-28",updatedAt:100,values:{...sample,"veal-liver:store":"3.75","kenya:order":"0"}}};
  const data=readOrderData(JSON.stringify(legacy));
  assert.equal(data.version,2);
  const entry=data.book["2026-12-28"];
  assert.deepEqual(entry.values,legacy["2026-12-28"].values);
  assert.match(buildOrderMessage(entry.date,entry.values,entry.products),/\*ARABIC VEAL BEEF\*[\s\S]*1 pcs Leg/);
  assert.match(buildOrderMessage(entry.date,entry.values,entry.products),/Store balance: 3.750 kg/);
  assert.deepEqual(readOrderData(JSON.stringify(data)),data);
  assert.deepEqual(readOrderData(null),blankOrderData());
  assert.throws(()=>readOrderData('{"nonsense":{}}'),/Invalid/);
  assert.throws(()=>readOrderData('{"version":3}'),/Unsupported/);
});
test("saved dates snapshot their catalog, adding/removing/editing products only changes today",()=>{
  const oldDate="2026-12-28",today="2026-12-29";
  const initial={...blankOrderData(),book:saveOrderValues({},oldDate,sample,orderProducts,100)};
  const custom=makeOrderProduct("custom-1",customConfig);
  const seven=putOrderProduct(initial.products,custom);
  const todayBook=saveOrderValues(initial.book,today,{"kenya:received":"8","kenya:display":"2","custom-1:order":"2.500"},seven,200);
  const current={...initial,products:seven,book:todayBook};
  const changed=makeOrderProduct("kenya",{...productConfig(seven[0]),display:"kg",name:"Kenya Mutton New"});
  const revised=replaceOrderCatalog(current,today,putOrderProduct(seven,changed));
  assert.equal(revised.book[oldDate].products[0].name,"KENYA MUTTON");
  assert.equal(revised.book[today].products[0].name,"KENYA MUTTON NEW");
  assert.equal(revised.book[today].values["kenya:received"],"8");
  assert.equal(revised.book[today].values["kenya:display"],undefined);
  assert.equal(revised.book[today].values["custom-1:order"],"2.500");
  const removed=replaceOrderCatalog(revised,today,revised.products.filter(p=>p.id!=="custom-1"));
  assert.equal(removed.book[today].values["custom-1:order"],undefined);
  assert.equal(removed.book[oldDate].products.length,6);
  assert.deepEqual(readOrderData(JSON.stringify(removed)),removed);
  assert.throws(()=>replaceOrderCatalog(current,today,[]),/at least one/);
});
test("previous-order copy only copies matching fields and units instead of mixing piece and kg counts",()=>{
  const previous=saveOrderValues({},"2026-12-28",sample,orderProducts,100)["2026-12-28"];
  const changed=makeOrderProduct("kenya",{...productConfig(orderProducts[0]),display:"kg"});
  const products=putOrderProduct(orderProducts,changed);
  const copied=compatibleValues(previous.values,previous.products,products);
  assert.equal(copied["kenya:received"],"10");
  assert.equal(copied["kenya:display"],undefined);
  assert.equal(copied["arabic-veal:leg"],"1");
  const book=saveOrderValues({[previous.date]:previous},"2026-12-29",copied,products,200);
  assert.equal(book["2026-12-28"].values["kenya:display"],"4");
  assert.equal(previousOrder(book,"2026-12-29").date,"2026-12-28");
  assert.match(buildOrderMessage("2026-12-29",copied,products),/\*Date:\* 29\/12\/2026/);
});
test("WhatsApp deep link carries bold markers and full encoded message",()=>{
  const text=buildOrderMessage("2026-12-28",sample);
  const url=new URL(whatsappOrderUrl(text));
  assert.equal(url.protocol,"whatsapp:");
  assert.equal(url.host,"send");
  assert.equal(url.searchParams.get("text"),text);
  assert.equal(new Set(orderFields.map(f=>f.key)).size,orderFields.length);
});

 test("custom reusable format controls header, wording, field order, line breaks and split order style without codes",()=>{
  const format={
    header:"MEAT DAILY ORDER | {date}",
    product:"*{product}*\nRequested: {order}\nStore: {store}\nReceived: {received}\nDisplay: {display}\n────────",
    cuts:"Shoulder {shoulder} / Leg {leg}",legOnly:"Leg requested: {leg}",shoulderOnly:"Shoulder requested: {shoulder}"
  };
  const out=buildOrderMessage("2026-12-29",sample,orderProducts,format);
  assert.match(out,/^MEAT DAILY ORDER \| 29\/12\/2026\n\n\*KENYA MUTTON\*\nRequested: No\nStore: 13 pcs\nReceived: 10 pcs\nDisplay: 4 pcs\n────────/);
  assert.match(out,/\*ARABIC VEAL BEEF\*\nRequested: Leg requested: 1 pcs/);
  assert.match(buildOrderMessage("2026-12-29",{...sample,"arabic-veal:shoulder":"2"},orderProducts,format),/Requested: Shoulder 2 pcs \/ Leg 1 pcs/);
  for(const p of orderProducts)assert.ok(!out.includes(p.code));
  assert.ok(!out.includes("{date}"));
  assert.deepEqual(validateOrderFormat(format),format);
});
test("template validation rejects unknown placeholders, product-code placeholders and lost dynamic quantities",()=>{
  assert.throws(()=>validateOrderFormat({...defaultOrderFormat,header:"MEAT ORDER"}),/include/);
  assert.throws(()=>validateOrderFormat({...defaultOrderFormat,product:defaultOrderFormat.product+" {code}"}),/unknown field/);
  assert.throws(()=>validateOrderFormat({...defaultOrderFormat,product:defaultOrderFormat.product.replace("{order}","")}),/include/);
  assert.throws(()=>validateOrderFormat({...defaultOrderFormat,cuts:"Leg {leg}"}),/shoulder/);
  assert.throws(()=>validateOrderFormat({...defaultOrderFormat,header:"{date}}"}),/placeholders/);
});
test("saved format survives reload, previous v2 data migrates to code-free default, and catalogue editing preserves the format",()=>{
  const original=blankOrderData();
  const {format:_unused,...v2Before}=original;
  const migrated=readOrderData(JSON.stringify(v2Before));
  assert.deepEqual(migrated.format,defaultOrderFormat);
  const format={...defaultOrderFormat,header:"SEEF ARAD\n{date}"};
  const data=readOrderData(JSON.stringify({...original,format}));
  assert.deepEqual(data.format,format);
  const custom=makeOrderProduct("custom-1",customConfig);
  assert.deepEqual(replaceOrderCatalog(data,"2026-12-29",putOrderProduct(data.products,custom)).format,format);
});
test("one-time manual editing sends the exact edited text, reset uses generated text, empty edits cannot send",()=>{
  const generated=buildOrderMessage("2026-12-29",sample);
  const edited=generated.replace("Received: 10 pcs","Received: 10 pieces")+"\nThank you";
  assert.equal(shareOrderText(generated,edited),edited);
  assert.equal(shareOrderText(generated,null),generated);
  assert.throws(()=>shareOrderText(generated,"  "),/Enter a message/);
  assert.equal(new URL(whatsappOrderUrl(shareOrderText(generated,edited))).searchParams.get("text"),edited);
});

test("only ordered beef cuts appear: leg only, shoulder only, both and neither",()=>{
  for(const product of orderProducts.filter(p=>p.fields.some(f=>f.id==="leg"))){
    const cases=[["1","","1 pcs Leg"],["","2","2 pcs Shoulder"],["1","2","1 pcs Leg · 2 pcs Shoulder"],["0","0","No"],["","No","No"]];
    for(const [leg,shoulder,expected] of cases){
      const values={[product.id+":leg"]:leg,[product.id+":shoulder"]:shoulder};
      assert.equal(buildOrderMessage("2026-12-29",values,[product]).split("\n").at(-1),"*Order:* "+expected);
    }
  }
  assert.throws(()=>formatCutOrder("-2","1"),/valid cut/);
  assert.throws(()=>formatCutOrder("1.5","0"),/valid cut/);
});
test("old default split template migrates, custom combined templates survive, and single-cut formats remain configurable",()=>{
  const old={header:defaultOrderFormat.header,product:defaultOrderFormat.product,cuts:"Leg: {leg} · Shoulder: {shoulder}"};
  const migrated=readOrderData(JSON.stringify({...blankOrderData(),format:old})).format;
  assert.deepEqual(migrated,defaultOrderFormat);
  const custom={...old,cuts:"Shoulder {shoulder}; Leg {leg}"};
  const updated=validateOrderFormat(custom);
  assert.equal(formatCutOrder("1","2",updated),"Shoulder 2 pcs; Leg 1 pcs");
  assert.equal(formatCutOrder("1","0",updated),"1 pcs Leg");
  assert.equal(formatCutOrder("0","2",updated),"2 pcs Shoulder");
  assert.equal(formatCutOrder("0","0",updated),"No");
  assert.throws(()=>validateOrderFormat({...updated,legOnly:"Order"}),/include/);
  assert.throws(()=>validateOrderFormat({...updated,shoulderOnly:"{leg}"}),/unknown field/);
  const {legOnly,...incomplete}=updated;
  assert.throws(()=>validateOrderFormat(incomplete),/Leg only must contain text/);
  assert.throws(()=>validateOrderFormat({cuts:old.cuts}),/Header must contain text/);
});

test("daily display units can switch independently on every product while catalogue defaults remain intact",()=>{
  const date="2026-12-29";
  const data=blankOrderData();
  assert.deepEqual(data.products.map(displayUnit),["pcs","kg","kg","kg","kg","kg"]);
  let changed=data;
  for(const product of data.products){
    const selected=displayUnit(product)==="kg"?"pcs":"kg";
    changed=setOrderDisplayUnit(changed,date,product.id,selected);
    assert.equal(displayUnit(productsForOrder(changed,date).find(p=>p.id===product.id)),selected);
    assert.equal(displayUnit(changed.products.find(p=>p.id===product.id)),displayUnit(product));
    assert.deepEqual(productsForOrder(changed,date).find(p=>p.id===product.id).fields.filter(f=>f.id!=="display"),product.fields.filter(f=>f.id!=="display"));
  }
  assert.deepEqual(productsForOrder(changed,"2026-12-30"),data.products);
  assert.deepEqual(readOrderData(JSON.stringify(changed)),changed);
  assert.throws(()=>setOrderDisplayUnit(data,date,"kenya","lb"),/Select kg or pcs/);
  assert.throws(()=>setOrderDisplayUnit(data,date,"not-found","kg"),/not found/);
});
test("switching display balance unit clears just that quantity; chosen units validate and export, including after reload",()=>{
  const date="2026-12-29",oldDate="2026-12-28";
  const initial={...blankOrderData(),book:saveOrderValues(saveOrderValues({},oldDate,sample),date,sample)};
  const changed=setOrderDisplayUnit(initial,date,"kenya","kg");
  assert.deepEqual(changed.book[date].values,Object.fromEntries(Object.entries(sample).filter(([key])=>key!=="kenya:display")));
  const values={...changed.book[date].values,"kenya:display":"4.375"};
  const draft={...changed,book:saveOrderValues(changed.book,date,values,productsForOrder(changed,date))};
  const reloaded=readOrderData(JSON.stringify(draft));
  assert.equal(orderStatus(reloaded.book[date].values,productsForOrder(reloaded,date)).ready,true);
  assert.match(buildOrderMessage(date,reloaded.book[date].values,productsForOrder(reloaded,date)),/Display balance: 4.375 kg/);
  const switched=setOrderDisplayUnit(reloaded,date,"pakistani","pcs");
  const pieces={...switched.book[date].values,"pakistani:display":"3"};
  assert.match(buildOrderMessage(date,pieces,productsForOrder(switched,date)),/Display balance: 3 pcs/);
  assert.equal(orderStatus({...pieces,"pakistani:display":"3.5"},productsForOrder(switched,date)).ready,false);
  assert.deepEqual(switched.book[oldDate],initial.book[oldDate]);
  assert.equal(setOrderDisplayUnit(switched,date,"pakistani","pcs"),switched);
  assert.equal(compatibleValues(initial.book[oldDate].values,initial.book[oldDate].products,productsForOrder(switched,date))["kenya:display"],undefined);
});
test("catalogue edits preserve daily display overrides, update defaults for future days and keep archived unit snapshots",()=>{
  const date="2026-12-29",oldDate="2026-12-28";
  const initial={...blankOrderData(),book:saveOrderValues(saveOrderValues({},oldDate,sample),date,sample)};
  const override=setOrderDisplayUnit(initial,date,"kenya","kg");
  const data={...override,book:saveOrderValues(override.book,date,{...override.book[date].values,"kenya:display":"3.5"},productsForOrder(override,date))};
  const newKenya=makeOrderProduct("kenya",{...productConfig(data.products[0]),name:"Kenya Mutton New"});
  const edited=replaceOrderCatalog(data,date,putOrderProduct(data.products,newKenya));
  assert.equal(displayUnit(edited.products[0]),"pcs");
  assert.equal(displayUnit(productsForOrder(edited,date)[0]),"kg");
  assert.equal(edited.book[date].values["kenya:display"],"3.5");
  const newDefault=makeOrderProduct("kenya",{...productConfig(newKenya),display:"kg"});
  const revised=replaceOrderCatalog(edited,date,putOrderProduct(edited.products,newDefault));
  assert.equal(displayUnit(productsForOrder(revised,"2026-12-30")[0]),"kg");
  assert.equal(revised.book[date].values["kenya:display"],"3.5");
  assert.deepEqual(revised.book[oldDate],initial.book[oldDate]);
  const other=makeOrderProduct("pakistani",{...productConfig(revised.products[2]),display:"pcs"});
  const final=replaceOrderCatalog(revised,date,putOrderProduct(revised.products,other));
  assert.equal(displayUnit(productsForOrder(final,date)[2]),"pcs");
  assert.equal(final.book[date].values["pakistani:display"],undefined);
  assert.equal(final.book[date].values["kenya:display"],"3.5");
  assert.deepEqual(readOrderData(JSON.stringify(final)),final);
});

test("stock check uses the exact previous Bahrain calendar day and never guesses from an older order", async()=>{
  const {stockChecks,yesterdayOrderDate}=await import("../lib/meat-order.ts");
  assert.equal(yesterdayOrderDate("2027-01-01"),"2026-12-31");
  assert.equal(yesterdayOrderDate("2028-03-01"),"2028-02-29");
  const book=saveOrderValues({},"2026-12-27",{},orderProducts);
  assert.ok(stockChecks(book,"2026-12-29",{},orderProducts).every(c=>c.status==="no-history"));
  const exact=saveOrderValues(book,"2026-12-28",{},orderProducts);
  assert.ok(stockChecks(exact,"2026-12-29",{},orderProducts).every(c=>c.status==="zero"));
});

test("zero previous display and store plus no receipt marks expected zero without changing the message",async()=>{
  const {stockChecks}=await import("../lib/meat-order.ts");
  const date="2026-12-29",previousDate="2026-12-28";
  const yesterday={"kenya:display":"0","kenya:store":"No","kenya:order":"5"};
  const values={"kenya:received":"0","kenya:display":"0","kenya:store":"0"};
  const book=saveOrderValues({},previousDate,yesterday);
  const check=stockChecks(book,date,values,orderProducts)[0];
  assert.equal(check.status,"zero");
  assert.equal(check.yesterday.order,"5 pcs");
  assert.equal(check.today.display.value,0);
  assert.equal(check.today.store.value,0);
  assert.match(buildOrderMessage(date,values,orderProducts),/\*KENYA MUTTON\*\nReceived: No\nDisplay balance: No\nStore balance: No\n\*Order:\* No/);
  assert.equal(orderStatus(values).ready,true);
});

test("unexpected nonzero stock is a non-blocking advisory, including manual orders, and does not mutate values",async()=>{
  const {stockChecks}=await import("../lib/meat-order.ts");
  const date="2026-12-29",book=saveOrderValues({},"2026-12-28",{},orderProducts);
  const values={"pakistani:received":"0","pakistani:display":"3.250","pakistani:store":"2","pakistani:leg":"1"};
  const before=JSON.stringify({book,values});
  const message=buildOrderMessage(date,values,orderProducts);
  const check=stockChecks(book,date,values,orderProducts).find(c=>c.product.id==="pakistani");
  assert.equal(check.status,"review");
  assert.equal(check.today.display.value,3.25);
  assert.equal(check.today.store.value,2);
  assert.equal(orderStatus(values).ready,true);
  assert.match(message,/Display balance: 3.250 kg\nStore balance: 2 pcs\n\*Order:\* 1 pcs Leg/);
  assert.equal(shareOrderText(message,null),message);
  assert.equal(new URL(whatsappOrderUrl(message)).searchParams.get("text"),message);
  assert.equal(JSON.stringify({book,values}),before);
});

test("receipts with no recorded order, previous stock, mixed units and missing product history are handled conservatively",async()=>{
  const {stockChecks}=await import("../lib/meat-order.ts");
  const date="2026-12-29",prev="2026-12-28";
  const book=saveOrderValues({},prev,{"kenya:display":"2"},orderProducts);
  const checks=stockChecks(book,date,{"pakistani:received":"2","pakistani:display":"15"},orderProducts);
  assert.equal(checks.find(c=>c.product.id==="kenya").status,"not-applicable");
  assert.equal(checks.find(c=>c.product.id==="pakistani").status,"not-applicable");
  const old={...blankOrderData(),book};
  const updated=setOrderDisplayUnit(old,date,"pakistani","pcs");
  const switched=stockChecks(book,date,{"pakistani:display":"3"},productsForOrder(updated,date)).find(c=>c.product.id==="pakistani");
  assert.equal(switched.status,"review");
  assert.equal(switched.yesterday.display.unit,"kg");
  assert.equal(switched.today.display.unit,"pcs");
  const changed=makeOrderProduct("kenya",{...productConfig(orderProducts[0]),code:"9999"});
  const added=makeOrderProduct("new",customConfig);
  assert.deepEqual(stockChecks(book,date,{},[changed,added]).map(c=>c.status),["no-history","no-history"]);
});

test("invalid stock inputs are never read as zero and remain ordinary validation errors",async()=>{
  const {stockChecks}=await import("../lib/meat-order.ts");
  const date="2026-12-29",book=saveOrderValues({},"2026-12-28",{"kenya:store":"1.5"});
  const values={"pakistani:display":"invalid"};
  const checks=stockChecks(book,date,values,orderProducts);
  assert.equal(checks.find(c=>c.product.id==="kenya").status,"invalid");
  assert.equal(checks.find(c=>c.product.id==="pakistani").status,"invalid");
  assert.equal(orderStatus(values).ready,false);
});
