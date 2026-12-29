import test from "node:test";
import assert from "node:assert/strict";
import {
  blankOrderData,buildOrderMessage,deliveryChecks,makeOrderProduct,orderProducts,orderRecommendations,orderStatus,productConfig,productsForOrder,
  readOrderData,saveOrderValues,setOrderDisplayUnit,setOrderPlanningValue,shareOrderText,stockChecks
} from "../lib/meat-order.ts";

const date="2026-12-29",prev="2026-12-28";
const revise=(data,values,when=date)=>({...data,book:saveOrderValues(data.book,when,values,productsForOrder(data,when))});
const delivery=(book,p="kenya",when=date)=>deliveryChecks(book,when,orderProducts).find(row=>row.product.id===p);
const rec=(data,p="kenya",field="order",when=date)=>orderRecommendations(data,when).find(row=>row.product.id===p&&row.field.id===field);
const plan=(data,p,field,kind,value,when=date)=>setOrderPlanningValue(data,when,rec(data,p,field,when).key,kind,value);

test("all five requested delivery variations are informational and never prevent sharing",()=>{
  for(const [ordered,received,status,difference] of [
    ["10","10","matched",0],["10","7","short",-3],["10","12","extra",2],
    ["10","0","not-received",-10],["0","5","unplanned",5]
  ]){
    const yesterday={"kenya:order":ordered};
    const today={"kenya:received":received,"kenya:display":"0","kenya:store":"0"};
    const book=saveOrderValues(saveOrderValues({},prev,yesterday),date,today);
    const row=delivery(book);
    assert.equal(row.status,status);
    assert.equal(row.difference,difference);
    assert.equal(row.received.value,+received);
    assert.equal(orderStatus(today).ready,true);
    const message=buildOrderMessage(date,today);
    assert.equal(shareOrderText(message,null),message);
    assert.doesNotMatch(message,/Delivered less|Delivered more|No recorded order/);
  }
});

test("delivery history reads the exact day before each archived receipt and retains old variations after reload",()=>{
  let data=revise(blankOrderData(),{"kenya:order":"10"},prev);
  data=revise(data,{"kenya:received":"7","kenya:order":"4"});
  data=revise(data,{"kenya:received":"6"},"2026-12-30");
  const reloaded=readOrderData(JSON.stringify(data));
  assert.equal(delivery(reloaded.book,"kenya",date).status,"short");
  assert.equal(delivery(reloaded.book,"kenya","2026-12-30").status,"extra");
  assert.equal(delivery(reloaded.book,"kenya","2027-01-01").status,"no-history");
  assert.equal(delivery(reloaded.book,"kenya","2026-12-31").status,"not-entered");
});

test("manual deliveries with no recorded order and stock-entry mistakes remain distinct",()=>{
  const book=saveOrderValues(saveOrderValues({},prev,{"kenya:order":"0"}),date,{"kenya:received":"5","kenya:display":"1"});
  assert.equal(delivery(book).status,"unplanned");
  assert.equal(stockChecks(book,date,book[date].values,orderProducts)[0].status,"not-applicable");
  const mismatch=saveOrderValues(book,date,{"kenya:received":"0","kenya:display":"1"});
  assert.equal(delivery(mismatch).status,"none");
  assert.equal(stockChecks(mismatch,date,mismatch[date].values,orderProducts)[0].status,"review");
  const invalid=saveOrderValues(book,date,{"kenya:received":"1.5"});
  assert.equal(delivery(invalid).status,"invalid");
  assert.equal(orderStatus(invalid[date].values).ready,false);
});

test("nonzero cut and mismatched-unit deliveries do not invent a numerical comparison",()=>{
  const changed=makeOrderProduct("kenya",{...productConfig(orderProducts[0]),received:"kg"});
  const mixed=orderProducts.map(p=>p.id==="kenya"?changed:p);
  const prior=saveOrderValues({},prev,{"kenya:order":"10","pakistani:leg":"3","pakistani:shoulder":"1"});
  const current=saveOrderValues(prior,date,{"kenya:received":"30","pakistani:received":"2"},mixed);
  const rows=deliveryChecks(current,date,mixed);
  for(const id of ["kenya","pakistani"]){
    const row=rows.find(r=>r.product.id===id);
    assert.equal(row.status,"not-comparable");
    assert.equal(row.difference,null);
  }
  const noReceipt=saveOrderValues(prior,date,{"pakistani:received":"0"},mixed);
  assert.equal(deliveryChecks(noReceipt,date,mixed).find(r=>r.product.id==="pakistani").status,"not-received");
});

test("recommendations require a configured target and actual balances; no guessed default or shortage carry",()=>{
  let data=revise(blankOrderData(),{"kenya:order":"10"},prev);
  data=revise(data,{"kenya:received":"7","kenya:display":"2","kenya:store":"1"});
  assert.equal(rec(data).recommended,null);
  data=plan(data,"kenya","order","target","10");
  assert.equal(rec(data).remaining,3);
  assert.equal(rec(data).recommended,7);
  // Change supplier delivery history only; actual remaining stock determines the same result.
  data=revise(data,{"kenya:order":"100"},prev);
  assert.equal(rec(data).recommended,7);
  data=revise(data,{"kenya:received":"12","kenya:display":"2","kenya:store":"1"});
  assert.equal(rec(data).recommended,7);
  assert.equal(data.book[date].values["kenya:order"],undefined);
  data=revise(data,{"kenya:received":"12","kenya:display":"8","kenya:store":"5"});
  assert.equal(rec(data).recommended,0);
  data=revise(data,{"kenya:received":"12","kenya:display":"0"});
  assert.equal(rec(data).recommended,null);
  assert.match(rec(data).reason,/Enter both/);
  data=revise(data,{"kenya:received":"0","kenya:display":"0","kenya:store":"0"});
  assert.equal(rec(data).recommended,10);
  assert.equal(orderStatus(data.book[date].values).ready,true);
});

test("fractional kg recommendations are rounded to three decimals; zero in another unit is still zero",()=>{
  let data=revise(blankOrderData(),{"veal-liver:display":"1.100","veal-liver:store":"0.200","droper:display":"0","droper:store":"2"});
  data=plan(data,"veal-liver","order","target","3.000");
  assert.equal(rec(data,"veal-liver").recommended,1.7);
  data=plan(data,"droper","order","target","5");
  assert.equal(rec(data,"droper").needsCount,false);
  assert.equal(rec(data,"droper").recommended,3);
});

test("mixed-unit and split-cut recommendations require actual counts in the order unit, separately for each cut",()=>{
  let data=revise(blankOrderData(),{"droper:display":"8","droper:store":"2","pakistani:display":"10","pakistani:store":"3"});
  data=plan(data,"droper","order","target","8");
  data=plan(data,"pakistani","leg","target","5");
  data=plan(data,"pakistani","shoulder","target","4");
  assert.equal(rec(data,"droper").recommended,null);
  assert.equal(rec(data,"pakistani","leg").recommended,null);
  data=plan(data,"droper","order","count","4");
  data=plan(data,"pakistani","leg","count","2");
  data=plan(data,"pakistani","shoulder","count","1");
  assert.equal(rec(data,"droper").recommended,4);
  assert.equal(rec(data,"pakistani","leg").recommended,3);
  assert.equal(rec(data,"pakistani","shoulder").recommended,3);
  const reloaded=readOrderData(JSON.stringify(data));
  assert.deepEqual(reloaded,data);
  assert.equal(rec(reloaded,"droper").recommended,4);
  assert.equal(rec(reloaded,"droper","order","2026-12-30").recommended,null);
  assert.equal(rec(reloaded,"droper","order","2026-12-30").targetInput,"8");
  // A changed actual balance invalidates the old manually counted total.
  const changed=revise(reloaded,{...reloaded.book[date].values,"droper:display":"9"});
  assert.equal(rec(changed,"droper").recommended,null);
  assert.equal(rec(changed,"droper").countInput,"");
  assert.equal(rec(changed,"pakistani","leg").recommended,3);
});

test("target identity includes product code, order field and unit; auxiliary data cannot corrupt order exports",()=>{
  let data=revise(blankOrderData(),{"kenya:display":"2","kenya:store":"1","kenya:order":"4"});
  data=plan(data,"kenya","order","target","10");
  const previousMessage=buildOrderMessage(date,data.book[date].values);
  const malformed=readOrderData(JSON.stringify({...data,planning:{targets:{bad:"3"},counts:{bad:"invalid"}}}));
  assert.equal(buildOrderMessage(date,malformed.book[date].values),previousMessage);
  assert.equal(rec(malformed).recommended,null);
  const switched=setOrderDisplayUnit(data,date,"kenya","kg");
  assert.equal(rec(switched).targetInput,"10");
  assert.equal(rec(switched).recommended,null);
  const changed=makeOrderProduct("kenya",{...productConfig(orderProducts[0]),code:"9999"});
  const rewritten={...data,book:saveOrderValues(data.book,date,data.book[date].values,[changed])};
  assert.equal(rec(rewritten).targetInput,"");
});

test("explicitly reusing the previous request never copies old receipt or balance into today's actual stock",async()=>{
  const {copyPreviousRequests}=await import("../lib/meat-order.ts");
  const previous=saveOrderValues({},prev,{"kenya:received":"10","kenya:display":"3","kenya:store":"5","kenya:order":"7","pakistani:leg":"2"})[prev];
  const today={"kenya:received":"2","kenya:display":"0","kenya:store":"1","kenya:order":"1","pakistani:leg":"1","pakistani:shoulder":"2"};
  const result=copyPreviousRequests(today,previous,orderProducts);
  assert.equal(result["kenya:received"],"2");
  assert.equal(result["kenya:display"],"0");
  assert.equal(result["kenya:store"],"1");
  assert.equal(result["kenya:order"],"7");
  assert.equal(result["pakistani:leg"],"2");
  assert.equal(result["pakistani:shoulder"],undefined);
  assert.equal(today["kenya:order"],"1");
  const changedUnit=makeOrderProduct("kenya",{...productConfig(orderProducts[0]),orderUnit:"kg"});
  assert.equal(copyPreviousRequests(today,previous,[changedUnit])["kenya:order"],"1");
  const changed=makeOrderProduct("kenya",{...productConfig(orderProducts[0]),code:"9999"});
  assert.equal(copyPreviousRequests(today,previous,[changed])["kenya:order"],"1");
});
