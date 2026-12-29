import { validLearningBarcode } from "./barcode-learning-core";
import { enumerateBarcodeCandidates, formatKg, formatMoney, inferManualValues, type LabelEntry, type ProductionRecipe } from "./production-core";

export function printedEans(text:string){
  const found=new Set<string>();
  for(const line of text.split(/[\r\n]+/)){
    const digits=line.replace(/[ \t-]/g,"");
    if(/^96\d{11}$/.test(digits) && validLearningBarcode(digits)) found.add(digits);
  }
  return [...found];
}

export type Suggestion={
  barcode:string; product:string; weight:string; unit:string; printed:string; profileId:string;
  evidence:string;
};

// OCR supplies observations only. Never repair a check digit, invent missing
// numbers, combine separate stickers, or choose a price by frequency.
export function suggestSticker(entry:LabelEntry,owners:Map<string,ProductionRecipe>,extra=""):Suggestion|null {
  if(entry.confirmed || entry.manualEvidence) return null;
  const text=[entry.smartText,entry.ocrText,extra].filter(Boolean).join("\n").replace(/,/g,".");
  const codes=printedEans(text);
  if(codes.length>1) return null;
  const scanned=validLearningBarcode(entry.barcode)?entry.barcode:"";
  if(scanned && codes.length && scanned!==codes[0]) return null;
  const barcode=scanned || codes[0];
  if(!barcode) return null;
  const code=barcode.slice(2,6),recipe=owners.get(code);
  if(!recipe) return null;
  const product=recipe.issue?.code===code?recipe.issue:recipe.outputs.find(p=>p.code===code);
  if(!product) return null;
  const numbers=new Set([...text.matchAll(/\b(\d{1,2}\.\d{3})\b/g)].map(m=>Math.round(Number(m[1])*1000)));
  const fields=(pattern:RegExp)=>[...text.matchAll(pattern)].map(m=>Math.round(Number(m[1])*1000));
  const weights=fields(/\b(?:WEIGHT|WT|WGT)\s*[:#-]?\s*(\d{1,2}\.\d{3})\b/gi);
  const units=fields(/\bUNIT\s*PRICE\s*[:#-]?\s*(\d{1,2}\.\d{3})\b/gi);
  const totals=fields(/\bTOTAL(?:\s*PRICE)?\s*[:#-]?\s*(\d{1,2}\.\d{3})\b/gi);
  const matches=enumerateBarcodeCandidates(barcode,recipe).filter(({grams,version,total})=>{
    const unit=version.unitPriceFils;
    if(weights.some(v=>v!==grams)||units.some(v=>v!==unit)||totals.some(v=>v!==total)) return false;
    const hits=new Set([grams,unit,total].filter(n=>numbers.has(n)));
    return hits.size>=2 && (numbers.has(grams)||numbers.has(unit));
  });
  if(matches.length!==1) return null;
  const {grams,version,total}=matches[0];
  const evidence=[codes.length?"Printed EAN":"Scanned EAN",numbers.has(grams)?"weight":"",
    numbers.has(version.unitPriceFils)?"rate":"",numbers.has(total)?"total":""].filter(Boolean).join(" + ");
  return {barcode,product:product.name,weight:formatKg(grams),unit:formatMoney(version.unitPriceFils),
    printed:formatMoney(total),profileId:version.id,evidence};
}

export function applySuggestion(entry:LabelEntry,idea:Suggestion,owners:Map<string,ProductionRecipe>):LabelEntry|null {
  const code=idea.barcode.slice(2,6),recipe=owners.get(code);
  if(!recipe || entry.confirmed || (validLearningBarcode(entry.barcode) && entry.barcode!==idea.barcode)) return null;
  const check=inferManualValues(idea.barcode,recipe,idea.weight,idea.unit);
  if(!check.matched || check.profileId!==idea.profileId || check.printed!==idea.printed) return null;
  return {...entry,recipeId:recipe.id,barcode:idea.barcode,kind:recipe.issue?.code===code?"input":"normal",
    weight:check.weight,unit:check.unit,printed:check.printed,matchedProfileId:check.profileId,
    confirmed:false,autoConfirmed:false,manualEvidence:true,reviewReason:"Smart AI applied · verify the sticker"};
}
