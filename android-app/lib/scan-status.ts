import { printedEans } from "./smart-scan";
import { validLearningBarcode } from "./barcode-learning-core";
import { routeLabel } from "./production-batch";
import { inferOcrValues, printEvidence,stickerText,printWarning, type LabelEntry, type ProductionRecipe } from "./production-core";

export const scanColors = {
  reading: {label:"Reading",color:"#CFD8E6",icon:"ellipsis-horizontal"},
  verified: {label:"Verified",color:"#42E5A1",icon:"checkmark"},
  review: {label:"Check",color:"#FFD052",icon:"alert"},
  possible: {label:"Missed?",color:"#FFA657",icon:"help"},
  excluded: {label:"Excluded",color:"#FF727B",icon:"close"}
} as const;
export type ScanState = keyof typeof scanColors;
export type ScanMark = {state:ScanState; reason:string};
type Read = {smartText?:string;possible?:boolean;barcode:string; unsupported?:boolean; issue?:string; photoUri?:string; ocrText?:string};

function assess(read:Read,recipe:ProductionRecipe){
  const text=stickerText(read),fields=printEvidence(text);
  const values=inferOcrValues(read.barcode,recipe,text,fields);
  // Whole-sheet evidence needs all three cells. A cropped reading
  // can check weight and unit against the total encoded by the EAN.
  const verified=values.matched&&!values.reason&&fields.weight.length===1&&fields.unit.length===1&&
    (Boolean(read.ocrText?.trim())||fields.printed.length===1);
  return {values,verified};
}

export function inspectRead(read:Read,owners:Map<string,ProductionRecipe>,saved:Set<string>,finished:boolean):ScanMark {
  if(read.possible) return {state:"possible",reason:"Possible sticker · check in Review"};
  if(read.unsupported) return {state:"excluded",reason:"Outside production barcode format"};
  if(!validLearningBarcode(read.barcode)) return {state:"review",reason:"Incomplete or invalid EAN · rescan"};
  const result=routeLabel(read.barcode,owners);
  if("error" in result) {
    const known=read.barcode.startsWith("96") && saved.has(read.barcode.slice(2,6));
    return {state:"excluded",reason:known?"Outside selected recipes":"Not in Products"};
  }
  if(read.issue) return {state:"review",reason:read.issue};
  if(printedEans([read.smartText,read.ocrText].join("\n")).some(code=>code!==read.barcode))
    return {state:"review",reason:"Conflicting reads · check barcode"};
  if(!finished) return {state:"reading",reason:"Reading label"};
  if(!read.photoUri) return {state:"review",reason:"Sticker crop failed · check label"};
  const {values,verified}=assess(read,result.recipe);
  if(verified)
    return {state:"verified",reason:"Verified"};
  const reason=values.reason;
  return {state:"review",reason:reason===printWarning?reason:"Check price or weight"};
}

// Yellow reads always get an editable row. A partial EAN has no trusted
// owner yet, so keep it on the current paper until its barcode is corrected.
export function scanEntry(read:Read, mark:ScanMark, owners:Map<string,ProductionRecipe>, current:ProductionRecipe,
    position:Pick<LabelEntry,"id"|"sheetId"|"sheetColumn"|"sheetRow"|"sheetY"|"sheetOrder">):LabelEntry|null {
  if(mark.state==="excluded") return null;
  const result=routeLabel(read.barcode,owners);
  const recipe="error" in result ? owners.get(read.barcode.slice(2,6)) ?? current : result.recipe;
  const {values,verified}=assess(read,recipe);
  const confirmed=mark.state==="verified" && !("error" in result) && verified;
  return {
    ...position, recipeId:recipe.id, fromPhoto:true, barcode:read.barcode,
    weight:values.weight, unit:values.unit, printed:values.printed, matchedProfileId:values.profileId || undefined,
    smartText:read.smartText, ocrText:read.ocrText, photoUri:read.photoUri, confirmed, autoConfirmed:confirmed,
    reviewReason:confirmed ? undefined : read.issue || (mark.reason.startsWith("Conflicting reads") ? mark.reason : values.reason || mark.reason),
    kind:recipe.issue?.code===read.barcode.slice(2,6) ? "input" : "normal"
  };
}
