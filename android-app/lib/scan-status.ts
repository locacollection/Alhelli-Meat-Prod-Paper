import { validLearningBarcode } from "./barcode-learning-core";
import { routeLabel } from "./production-batch";
import { inferOcrValues, type ProductionRecipe } from "./production-core";

export const scanColors = {
  reading: {label:"Reading",color:"#CFD8E6",icon:"ellipsis-horizontal"},
  verified: {label:"Verified",color:"#42E5A1",icon:"checkmark"},
  review: {label:"Check",color:"#FFD052",icon:"alert"},
  excluded: {label:"Excluded",color:"#FF727B",icon:"close"}
} as const;
export type ScanState = keyof typeof scanColors;
export type ScanMark = {state:ScanState; reason:string};
type Read = {barcode:string; unsupported?:boolean; issue?:string; photoUri?:string; ocrText?:string};

export function inspectRead(read:Read,owners:Map<string,ProductionRecipe>,saved:Set<string>,finished:boolean):ScanMark {
  if(read.unsupported) return {state:"excluded",reason:"Outside production barcode format"};
  if(read.issue) return {state:"review",reason:read.issue};
  if(!validLearningBarcode(read.barcode)) return {state:"review",reason:"Incomplete or invalid EAN · rescan"};
  const result=routeLabel(read.barcode,owners);
  if("error" in result) {
    const known=read.barcode.startsWith("96") && saved.has(read.barcode.slice(2,6));
    return {state:"excluded",reason:known?"Outside selected recipes":"Not in Products"};
  }
  if(!finished) return {state:"reading",reason:"Reading label"};
  if(!read.photoUri) return {state:"review",reason:"Sticker crop failed · check label"};
  const values=inferOcrValues(read.barcode,result.recipe,read.ocrText || "");
  if(values.matched && values.weight && values.unit && values.printed && !values.reason)
    return {state:"verified",reason:"Verified"};
  return {state:"review",reason:"Check price or weight"};
}
