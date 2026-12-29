import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
const hooks=registerHooks({resolve(spec,ctx,next){
  if(spec==="@react-native-async-storage/async-storage")return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(
    "export default {getItem:async key=>globalThis.orderStore.get(key)??null,setItem:async(key,value)=>{globalThis.orderStore.set(key,value);}}")};
  return next(spec==="./meat-order"?spec+".ts":spec,ctx);
}});
const {loadOrders,storeOrders,onOrdersSaved}=await import("../lib/order-storage.ts");
hooks.deregister();
const key1="alhelli.daily-orders.v1",key2="alhelli.daily-orders.v2";
test("legacy daily orders load without overwriting v1; subsequent reads use the new catalogue archive",async()=>{
  const raw=JSON.stringify({"2026-12-28":{date:"2026-12-28",updatedAt:100,values:{"kenya:received":"10"}}});
  globalThis.orderStore=new Map([[key1,raw]]);
  try{
    const data=await loadOrders();
    assert.equal(data.book["2026-12-28"].values["kenya:received"],"10");
    assert.equal(data.products[0].code,"7187");
    assert.equal(globalThis.orderStore.has(key2),false);
    await storeOrders(data);
    assert.equal(globalThis.orderStore.get(key1),raw);
    assert.deepEqual(await loadOrders(),data);
    globalThis.orderStore.delete(key1);
    assert.deepEqual(await loadOrders(),data);
  }finally{delete globalThis.orderStore;}
});
test("notify analytics after the latest queued write and detach on unmount",async()=>{
  globalThis.orderStore=new Map();
  let count=0;
  const unsubscribe=onOrdersSaved(()=>count++);
  try{
    const data=await loadOrders();
    await Promise.all([storeOrders(data),storeOrders(data)]);
    assert.equal(count,1);
    unsubscribe();
    await storeOrders(data);
    assert.equal(count,1);
  }finally{unsubscribe();delete globalThis.orderStore;}
});
