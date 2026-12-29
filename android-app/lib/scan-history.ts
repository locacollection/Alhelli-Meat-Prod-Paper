import AsyncStorage from "@react-native-async-storage/async-storage";
import {bahrainDate} from "./meat-order";
import type {ScanLog} from "./analytics";
import type {LabelEntry} from "./production-core";
const key=(owner:string)=>"alhelli.scans.v1."+owner;
let pending=Promise.resolve();
async function read(owner:string):Promise<ScanLog[]>{
  const value=JSON.parse(await AsyncStorage.getItem(key(owner))??"[]");
  if(!Array.isArray(value))throw Error("Invalid scan history");
  return value;
}
export async function scanHistory(owner:string){await pending;return owner?read(owner):[];}
function update(owner:string,change:(logs:ScanLog[])=>ScanLog[]){
  if(!owner)return;
  pending=pending.then(async()=>{const logs=change(await read(owner));await AsyncStorage.setItem(key(owner),JSON.stringify(logs.slice(-1500)));})
    .catch(()=>console.warn("Could not save scan statistics"));
}
export function recordScan(owner:string,id:string,seconds:number,deep:boolean,marks:{state:string;barcode:string}[]){
  const count=(state:string)=>marks.filter(m=>m.state===state).length;
  const row:ScanLog={id,date:bahrainDate(),mode:deep?"deep":"fast",seconds,verified:count("verified"),review:count("review"),
    possible:count("possible"),excluded:count("excluded"),issues:marks.filter(m=>["review","possible"].includes(m.state)).map(m=>/^96\d{4}/.test(m.barcode)?m.barcode.slice(2,6):"Unknown"),corrections:[]};
  update(owner,logs=>[...logs.filter(s=>s.id!==id),row]);
}
export function recordCorrection(owner:string,entry:LabelEntry){
  if(!entry.fromPhoto||!entry.sheetOrder)return;
  const label=String(entry.sheetOrder);
  update(owner,logs=>logs.map(s=>s.id===entry.sheetId&&!s.corrections.includes(label)?{...s,corrections:[...s.corrections,label]}:s));
}
