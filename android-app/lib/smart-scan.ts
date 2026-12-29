import { validLearningBarcode } from "./barcode-learning-core";
import { enumerateBarcodeCandidates, formatKg, formatMoney, inferOcrValues, inferManualValues, type LabelEntry, type ProductionRecipe } from "./production-core";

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
  evidence:string; complete:boolean;
};

// OCR supplies observations only. Never repair a check digit, invent missing
// numbers, combine separate stickers, or choose a price by frequency.
export function suggestSticker(entry:Pick<LabelEntry,"barcode"|"smartText"|"ocrText"|"manualEvidence"|"confirmed"|"reviewReason">,owners:Map<string,ProductionRecipe>,extra=""):Suggestion|null {
  if(entry.confirmed || entry.manualEvidence || entry.reviewReason?.startsWith("Conflicting reads")) return null;
  const text=[entry.smartText,entry.ocrText,extra].filter(Boolean).join("\n").replace(/,/g,".");
  const codes=printedEans(text);
  if(codes.length>1) return null;
  const scanned=validLearningBarcode(entry.barcode)?entry.barcode:"";
  if(scanned && codes.length && scanned!==codes[0]) return null;
  const barcode=scanned || codes[0];
  if(!barcode || (!scanned && entry.barcode.length>=6 && entry.barcode.slice(0,6)!==barcode.slice(0,6))) return null;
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
  const complete=!!(weights.length && units.length && totals.length) &&
    [...numbers].every(n=>n===grams || n===version.unitPriceFils || n===total);
  return {complete,barcode,product:product.name,weight:formatKg(grams),unit:formatMoney(version.unitPriceFils),
    printed:formatMoney(total),profileId:version.id,evidence};
}

export function applySuggestion(entry:LabelEntry,idea:Suggestion,owners:Map<string,ProductionRecipe>):LabelEntry|null {
  const code=idea.barcode.slice(2,6),recipe=owners.get(code);
  if(!recipe || entry.confirmed || (validLearningBarcode(entry.barcode) && entry.barcode!==idea.barcode)) return null;
  const check=inferManualValues(idea.barcode,recipe,idea.weight,idea.unit);
  if(!check.matched || check.profileId!==idea.profileId || check.printed!==idea.printed) return null;
  return {...entry,recipeId:recipe.id,barcode:idea.barcode,kind:recipe.issue?.code===code?"input":"normal",
    weight:check.weight,unit:check.unit,printed:check.printed,matchedProfileId:check.profileId,
    confirmed:false,autoConfirmed:false,manualEvidence:true,reviewReason:"Suggestion applied · verify the sticker"};
}

type Reading={barcode:string;photoUri?:string;issue?:string;possible?:boolean;unsupported?:boolean;ocrText?:string;smartText?:string};

export function contradictsPrint(text:string,weight:string,unit:string,total:string){
  const normalized=text.replace(/,/g,".");
  const differs=(pattern:RegExp,expected:string)=>!!expected &&
    [...normalized.matchAll(pattern)].some(m=>Number(m[1])!==Number(expected));
  return differs(/\b(?:WEIGHT|WT|WGT)\s*[:#-]?\s*(\d{1,2}\.\d{3})\b/gi,weight) ||
    differs(/\bUNIT\s*PRICE\s*[:#-]?\s*(\d{1,2}\.\d{3})\b/gi,unit) ||
    differs(/\bTOTAL(?:\s*PRICE)?\s*[:#-]?\s*(\d{1,2}\.\d{3})\b/gi,total);
}

// A printed EAN alone can suggest a missing sticker but cannot verify it.
// Keep retries out of the primary OCR evidence unless all three fields agree.
export async function recoverSticker(read:Reading,owners:Map<string,ProductionRecipe>,
    retry:(uri:string,needDigits:boolean,cancelled:()=>boolean)=>Promise<string>,cancelled=()=>false){
  if(!read.photoUri || read.unsupported || cancelled() || read.issue?.startsWith("Conflicting reads")) return;
  const decoded=validLearningBarcode(read.barcode);
  const recipe=decoded ? owners.get(read.barcode.slice(2,6)) : undefined;
  if(decoded && !recipe) return;
  const initial=[read.ocrText,read.smartText].join("\n");
  if(recipe && !read.issue){
    const current=inferOcrValues(read.barcode,recipe,read.ocrText || "");
    if(current.matched && !current.reason && !contradictsPrint(initial,current.weight,current.unit,current.printed)) return;
  }
  const assess=()=>{
    const idea=suggestSticker({...read,confirmed:false},owners);
    if(!idea?.complete) return false;
    if(!recipe || read.possible) return true;
    const fields="WEIGHT "+idea.weight+" KG\nUNIT PRICE "+idea.unit+"\nTOTAL PRICE "+idea.printed;
    const checked=inferOcrValues(read.barcode,recipe,fields);
    if(!checked.matched || checked.reason || checked.profileId!==idea.profileId) return false;
    read.ocrText=fields;
    read.issue=undefined;
    return true;
  };
  if(assess()) return;
  try{
    const extra=await retry(read.photoUri,!decoded,cancelled);
    if(cancelled() || !extra) return;
    read.smartText=[read.smartText,extra].filter(Boolean).join("\n");
    assess();
  }catch{ /* Unreadable photos stay in the normal review flow. */ }
}
