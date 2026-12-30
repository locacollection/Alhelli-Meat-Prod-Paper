import {printConflict,printEvidence,stickerText,decodeBarcode, enumerateBarcodeCandidates, fixed3, formatKg, formatMoney, verifyProductionLabel, type LabelEntry, type ProductionRecipe} from "./production-core";

export type ReviewItem = {entry:LabelEntry;number:number};
export type ReviewFilter = "all" | "barcode" | "price" | "other";
export const reviewFilters: {key:ReviewFilter;label:string}[] = [
  {key:"all",label:"All"}, {key:"barcode",label:"Barcode"}, {key:"price",label:"Price / weight"}, {key:"other",label:"Other"}
];

export function reviewCategory(entry:LabelEntry, recipe?:ProductionRecipe):Exclude<ReviewFilter,"all"> {
  if (!entry.manualPlu && (!recipe || "error" in decodeBarcode(entry.barcode,recipe) ||
    entry.reviewReason?.startsWith("Conflicting reads") || entry.reviewReason?.startsWith("Possible missed"))) return "barcode";
  if (recipe && !verifyProductionLabel(entry,recipe).ok) return "price";
  return "other";
}

export function filteredReviewItems(items:ReviewItem[],filter:ReviewFilter,recipes:Map<string,ProductionRecipe>) {
  return filter==="all" ? items : items.filter(({entry})=>reviewCategory(entry,recipes.get(entry.recipeId??""))===filter);
}

export type ReviewCursor={id:string;index:number};
// Keep the physical label active across field edits or new background results.
// When it leaves the queue, select the next row at the same position, or the
// previous row if it was the last. Never modify a sticker's sheet numbering.
export function reviewCursor(items:ReviewItem[],cursor:ReviewCursor):ReviewCursor {
  if(!items.length) return {id:"",index:0};
  const found=items.findIndex(x=>x.entry.id===cursor.id);
  const index=found>=0?found:Math.max(0,Math.min(cursor.index,items.length-1));
  return {id:items[index].entry.id,index};
}
export function moveReviewCursor(items:ReviewItem[],cursor:ReviewCursor,delta:number):ReviewCursor {
  if(!items.length) return {id:"",index:0};
  const index=(reviewCursor(items,cursor).index+delta+items.length)%items.length;
  return {id:items[index].entry.id,index};
}

export type PriceChoice={profileId:string;weight:string;unit:string;printed:string;key:string};

export function reviewPriceKey(entry:LabelEntry,recipe:ProductionRecipe) {
  return recipe.id+":"+(entry.manualPlu??entry.barcode.slice(2,6));
}

// These are mathematical possibilities, NOT OCR-verified values. Duplicate
// price/weight profiles are ambiguous to the existing verifier and are omitted.
export function priceChoices(entry:LabelEntry,recipe:ProductionRecipe,preferredRate?:string):PriceChoice[] {
  if(entry.confirmed || entry.manualPlu || entry.reviewReason?.startsWith("Conflicting reads") ||
    entry.reviewReason?.startsWith("Possible missed") || "error" in decodeBarcode(entry.barcode,recipe)) return [];
  const e=printEvidence(stickerText(entry));
  const matches=enumerateBarcodeCandidates(entry.barcode,recipe).filter(m=>!printConflict(e,m.grams,m.version.unitPriceFils,m.total));
  const counts=new Map<string,number>();
  for(const {grams,version} of matches){
    const key=grams+":"+version.unitPriceFils;
    counts.set(key,(counts.get(key)??0)+1);
  }
  const options=matches.flatMap(({grams,version,total})=>{
    const key=grams+":"+version.unitPriceFils;
    if(counts.get(key)!==1) return [];
    return [{key,profileId:version.id,weight:formatKg(grams),unit:formatMoney(version.unitPriceFils),printed:formatMoney(total)}];
  });
  const score=(choice:PriceChoice)=>
    Number(fixed3(entry.weight)===fixed3(choice.weight))*4+
    Number(fixed3(entry.unit)===fixed3(choice.unit))*4+
    Number(fixed3(preferredRate??"")===fixed3(choice.unit));
  return options.sort((a,b)=>score(b)-score(a)||Number(a.unit)-Number(b.unit)||Number(a.weight)-Number(b.weight));
}

export function applyPriceChoice(entry:LabelEntry,recipe:ProductionRecipe,choice:PriceChoice):LabelEntry|null {
  if(entry.confirmed || entry.manualPlu || entry.reviewReason?.startsWith("Conflicting reads") ||
    entry.reviewReason?.startsWith("Possible missed") || (entry.recipeId && entry.recipeId!==recipe.id)) return null;
  const row:LabelEntry={...entry,recipeId:recipe.id,weight:choice.weight,unit:choice.unit,printed:choice.printed,
    matchedProfileId:choice.profileId,manualEvidence:true,confirmed:false,autoConfirmed:false,
    reviewReason:"Check selected price and weight against the sticker"};
  const check=verifyProductionLabel(row,recipe);
  return check.ok && check.profileId===choice.profileId && formatMoney(check.printed)===choice.printed ? row : null;
}

export function reopenReviewLabel(entry:LabelEntry):LabelEntry {
  return {...entry,confirmed:false,autoConfirmed:false,reviewReason:"Confirmation undone · check sticker"};
}

// Use the measured detail viewport, not the phone's total window height. The
// rest of the screen belongs to queue navigation and the fixed action dock.
export function quickReviewPhotoHeight(viewportHeight:number):number {
  return Math.max(108,Math.min(224,Math.floor((viewportHeight>0?viewportHeight:400)*0.38)));
}

// Preserve physical order and repeated barcodes across product groups.
export function pendingBatch(entries:LabelEntry[],sheetId="",priority=""):ReviewItem[]{
  const rows:ReviewItem[]=[];
  entries.forEach((entry,index)=>{
    if(entry.confirmed || (sheetId && entry.sheetId!==sheetId))return;
    const item={entry,number:entry.sheetOrder??index+1};
    if(priority && entry.id===priority)rows.unshift(item);
    else rows.push(item);
  });
  return rows;
}

export function barcodeReviewError(raw:string,owners:Map<string,ProductionRecipe>){
  if(!/^\d{13}$/.test(raw))return "Enter all 13 digits";
  const recipe=owners.get(raw.slice(2,6));
  if(!recipe)return "PLU outside selected recipes";
  const result=decodeBarcode(raw,recipe);
  return "error" in result?result.error:"";
}
