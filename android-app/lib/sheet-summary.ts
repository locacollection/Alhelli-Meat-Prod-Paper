import type { LabelEntry } from "./production-core";
import type { ScanMark } from "./scan-status";

export const counters=["verified","review","excluded","possible"] as const;
type Mark=ScanMark & {dismissed?:boolean};
type Row=Pick<LabelEntry,"sheetId"|"sheetOrder"|"confirmed"|"barcode">;

// The marker number stays fixed even after an operator deletes a row.
// A finished report can be reopened after corrections or a draft restore.
export function sheetSummary<T extends Mark>(marks:T[],sheetId:string,entries?:Row[]){
  const rows=new Map(entries?.filter(e=>e.sheetId===sheetId && e.sheetOrder).map(e=>[e.sheetOrder,e]));
  const counts={verified:0,review:0,excluded:0,possible:0};
  const detections=marks.map((mark,i)=>{
    if(mark.dismissed) return mark;
    let item=mark;
    if(entries && mark.state!=="excluded"){
      const row=rows.get(i+1);
      if(!row) return {...mark,dismissed:true};
      if(row.confirmed && mark.state!=="verified")
        item={...mark,state:"verified",reason:"Confirmed",barcode:row.barcode};
      if(!row.confirmed && (mark.state==="verified" || mark.state==="reading" || (mark.state==="possible" && row.barcode)))
        item={...mark,state:"review",reason:"Check corrected label",barcode:row.barcode};
    }
    if(item.state!=="reading") counts[item.state]++;
    return item;
  });
  const pending=counts.review+counts.possible;
  return {counts,detections,pending,action:pending ? "Review "+pending+(pending===1?" label":" labels") : "Done"};
}

export function sheetRows<T extends Row>(entries:T[],sheetId:string){
  return entries.filter(e=>e.sheetId===sheetId && !!e.sheetOrder)
    .sort((a,b)=>a.sheetOrder!-b.sheetOrder!);
}
