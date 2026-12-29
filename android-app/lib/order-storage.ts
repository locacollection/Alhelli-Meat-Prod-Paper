import AsyncStorage from "@react-native-async-storage/async-storage";
import {readOrderData,type OrderData} from "./meat-order";

// Keep the legacy store untouched. The first new save writes the migrated
// catalogue and order snapshots to v2, so an interrupted upgrade is recoverable.
const key="alhelli.daily-orders.v2",legacyKey="alhelli.daily-orders.v1";
let pending:Promise<unknown>=Promise.resolve();
export async function loadOrders(){
  await pending.catch(()=>undefined);
  const current=await AsyncStorage.getItem(key);
  return readOrderData(current===null?await AsyncStorage.getItem(legacyKey):current);
}
const listeners=new Set<()=>void>();
export function onOrdersSaved(listener:()=>void){
  listeners.add(listener);
  return ()=>{listeners.delete(listener);};
}
export function storeOrders(data:OrderData){
  const snapshot=JSON.stringify(data);
  const result=pending.catch(()=>undefined).then(()=>AsyncStorage.setItem(key,snapshot));
  pending=result;
  void result.then(()=>{if(pending===result)for(const listener of listeners)listener();},()=>{});
  return result;
}
