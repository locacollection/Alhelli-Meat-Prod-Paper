import AsyncStorage from "@react-native-async-storage/async-storage";
import {readOrderBook,type OrderBook} from "./meat-order";

// Device-only and separate from authentication and production data.
const key="alhelli.daily-orders.v1";
let pending:Promise<unknown>=Promise.resolve();
export async function loadOrders(){
  await pending.catch(()=>undefined);
  return readOrderBook(await AsyncStorage.getItem(key));
}
export function storeOrders(book:OrderBook){
  const snapshot=JSON.stringify(book);
  const result=pending.catch(()=>undefined).then(()=>AsyncStorage.setItem(key,snapshot));
  pending=result;
  return result;
}
