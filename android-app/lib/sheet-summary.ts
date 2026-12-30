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

// Report indices are also the foreign keys used by sheetRows and review.
type Position={column:number;row:number;dismissed?:boolean};
export function recoveredPosition(marks:Position[],hit:Position){
  const index=marks.findIndex(d=>!d.dismissed && (d.column>hit.column||
    (d.column===hit.column&&d.row>=hit.row)));
  return index<0?marks.length+1:index+1;
}

export function insertSheetEntry(rows:LabelEntry[],sheetId:string,hit:Position,order:number,entry:LabelEntry|null){
  const shifted=rows.map(row=>{
    if(row.sheetId!==sheetId)return row;
    return {...row,sheetOrder:row.sheetOrder&&row.sheetOrder>=order?row.sheetOrder+1:row.sheetOrder,
      sheetRow:row.sheetColumn===hit.column&&row.sheetRow&&row.sheetRow>=hit.row?row.sheetRow+1:row.sheetRow};
  });
  if(entry){
    const next=shifted.findIndex(e=>e.sheetId===sheetId&&(e.sheetOrder??0)>order);
    const last=shifted.map(e=>e.sheetId).lastIndexOf(sheetId);
    shifted.splice(next>=0?next:last>=0?last+1:shifted.length,0,entry);
  }
  return shifted;
}

// Older drafts appended recovered stickers. Restore physical order without
// changing stable entry IDs, deleted slots, or the order of unrelated sheets.
export function restoreSheetOrder<T extends {sheetId:string;photoNumber:number;detections:Position[]}>(
  reports:T[],entries:LabelEntry[],excluded:string[]){
  const rows=[...entries];
  const pages=reports.map(page=>{
    const active=page.detections.map((d,i)=>({d,i})).filter(x=>!x.d.dismissed);
    const sorted=[...active].sort((a,b)=>a.d.column-b.d.column||a.d.row-b.d.row);
    if(active.every((v,i)=>v===sorted[i]))return page;
    const detections=[...page.detections],orders=new Map<number,number>();
    sorted.forEach(({d,i},j)=>{
      const slot=active[j].i;
      orders.set(i+1,slot+1);detections[slot]=d;
    });
    const indices=rows.flatMap((r,i)=>r.sheetId===page.sheetId&&r.sheetOrder?[i]:[]);
    const moved=indices.map(i=>({...rows[i],sheetOrder:orders.get(rows[i].sheetOrder!)??rows[i].sheetOrder!}))
      .sort((a,b)=>a.sheetOrder-b.sheetOrder);
    indices.forEach((i,j)=>rows[i]=moved[j]);
    excluded=excluded.map(v=>v.startsWith("Sheet "+page.photoNumber+" · #")
      ?v.replace(/#(\d+)/,(_,n)=>"#"+(orders.get(+n)??n)):v);
    return {...page,detections};
  });
  return {reports:pages,entries:rows,excluded};
}
