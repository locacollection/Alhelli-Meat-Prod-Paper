import type {LabelEntry,ProductionRecipe,ProductionTotals} from "./production-core";
import type {SavedPaper} from "./saved-paper";

type Group={recipe:ProductionRecipe;entries:LabelEntry[];totals:ProductionTotals};
type Page={sheetId:string;photoNumber:number;stickerCheckFailed?:boolean;detections:{barcode:string}[]};
type History=Pick<SavedPaper,"production_date"|"label_details">;
const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const signature=(codes:string[])=>codes.filter(c=>/^\d{13}$/.test(c)).sort().join("|");

export function auditBatch(groups:Group[],pages:Page[],date:string,today:string,history:History[]){
  const errors:string[]=[], warnings:string[]=[];
  const d=new Date(date+"T00:00:00Z");
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date)
    errors.push("Invalid production date");
  else if(date>today) errors.push("Production date is in the future");
  else if(date!==today) warnings.push("Production date · "+date);
  const weights=new Map<string,number[]>(),previous=new Set<string>();
  for(const paper of history){
    const labels=paper.label_details ?? [];
    if(paper.production_date===date && labels.length) previous.add(signature(labels.map(l=>l.barcode)));
    for(const label of labels){
      if(!label.product_code || !(label.weight_grams>0)) continue;
      const list=weights.get(label.product_code) ?? [];
      list.push(label.weight_grams);
      weights.set(label.product_code,list);
    }
  }
  const typical=new Map([...weights].filter(([,values])=>values.length>=10).map(([code,values])=>[code,median(values)]));
  const seen=new Map<string,number>();
  const entries=groups.flatMap(g=>g.entries);
  const firstPhoto = new Map<string,number>();
  for(const p of pages){
    if(p.stickerCheckFailed) warnings.push("Sheet "+p.photoNumber+" · sticker check unavailable");
    const codes=entries.filter(e=>e.sheetId===p.sheetId).map(e=>e.barcode);
    for(const code of new Set(codes.filter(c=>/^\d{13}$/.test(c)))){
      const first=firstPhoto.get(code);
      if(first!==undefined && first!==p.photoNumber)
        warnings.push("Possible repeat · sheets "+first+" and "+p.photoNumber+" · "+code);
      else firstPhoto.set(code,p.photoNumber);
    }
    const key=signature(codes);
    if(!key || !key.includes("|")) continue;
    if(seen.has(key)) warnings.push("Sheets "+seen.get(key)+" and "+p.photoNumber+" · same barcode list");
    else seen.set(key,p.photoNumber);
  }
  const locations=new Set<string>();
  for(const {recipe,entries,totals:t} of groups){
    if(recipe.issue && t.issueGrams!==t.finishedGrams+t.wastageGrams && !t.pending && !t.errors.length)
      errors.push(recipe.name+" · weights do not balance");
    if(t.batches && t.issueGrams>t.standaloneGrams){
      const percent=100*t.wastageGrams/(t.issueGrams-t.standaloneGrams);
      if(percent<1 || percent>30) warnings.push(recipe.name+" · paired wastage "+percent.toFixed(1)+"%");
    }
    if(entries.some(e=>e.barcode) && previous.has(signature(entries.map(e=>e.barcode)))) warnings.push(recipe.name+" · same labels saved on this date");
    entries.forEach((entry,i)=>{
      if(entry.fromPhoto && entry.sheetColumn!=null && entry.sheetRow!=null){
        const key=JSON.stringify([entry.sheetId,entry.sheetColumn,entry.sheetRow]);
        if(locations.has(key)) errors.push("Two labels occupy the same sticker position");
        locations.add(key);
      }
      if(!entry.confirmed) return;
      const plu=entry.manualPlu ?? entry.barcode.slice(2,6);
      const normal=typical.get(plu);
      if(normal){
        const grams=Math.round(Number(entry.weight)*1000);
        if(grams>normal*4 || grams<normal/4)
          warnings.push(recipe.name+" #"+(i+1)+" · "+entry.weight+" kg vs typical "+(normal/1000).toFixed(3)+" kg");
      }
    });
  }
  return {errors:[...new Set(errors)],warnings:[...new Set(warnings)]};
}

// Removing an OCR suggestion must close only its own row. A genuinely
// deleted label still occupies its physical position on a sheet.
export function adjustSuggestionRow(n:number,row:number,undo:boolean){
  return n+(undo ? Number(n>=row) : -Number(n>row));
}
