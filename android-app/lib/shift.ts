export const lanes=["Receive","Stock","Request","All"] as const;
export type Lane=typeof lanes[number];
export function inLane(lane:Lane,f:{id:string;order?:boolean}){
 switch(lane){
  case "Receive":return f.id==="received";
  case "Stock":return f.id==="store"||f.id==="display";
  case "Request":return !!f.order;
  case "All":return true;
 }
}
export function adjacent(a:string,b:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(a)&&Date.parse(b)-Date.parse(a)===86400000;
}
export function scaleTop(values:(number|null)[]){
 const peak=values.reduce<number>((hi,v)=>Math.max(hi,v??0),0);
 if(!peak)return 1;
 const base=10**Math.floor(Math.log10(peak));
 return Math.ceil(peak/base*4)*base/4;
}
