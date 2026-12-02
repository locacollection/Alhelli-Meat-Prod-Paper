(()=>{
"use strict";
const $=id=>document.getElementById(id);
// Prices belong to individual stickers, not an entire production paper.
// Both archived and current 6777 rates remain recognizable. Later rates can
// be reviewed against all three printed fields without overwriting these.
const RATE={ "6777":3500, "6780":4500, "6781":4500 };
const PRICE_HISTORY={ "6777":[3190,3500], "6780":[4500], "6781":[4500] };
function supportedRates(code){const configured=recipeConfig()?.rates?.[String(code)]||[];return [...new Set(configured.length?configured:(PRICE_HISTORY[code]||[RATE[code]].filter(Number.isInteger)))];}
const PRODUCT={ "6777":"Pakistani Beef With Bone", "6780":"Pakistani Beef Minced", "6781":"Pakistani Beef Without Bone" };
const PREFIX={ "966777":"6777", "966780":"6780", "966781":"6781" };
let selectedRecipe=null;
function recipeConfig(){return selectedRecipe||window.MeatRecipeManager?.getConfig?.()||null}
function issueCode(){return recipeConfig()?.issue?.code||"6777"}
function outputItems(){return recipeConfig()?.outputs||[{code:"6780",name:PRODUCT["6780"]},{code:"6781",name:PRODUCT["6781"]}]}
function productName(code){const c=recipeConfig();if(c){if(c.issue.code===String(code))return c.issue.name;const p=c.outputs.find(x=>x.code===String(code));if(p)return p.name}return PRODUCT[code]||("Product "+code)}
function isIssueCode(code){return String(code)===issueCode()}
function isOutputCode(code){return outputItems().some(x=>x.code===String(code))}
const STORAGE="alhelli-label-scanner-v2";
const photos=[];
const scannedPhotoKeys=new Set();
// Original files are retained for this production-paper session only.
// IndexedDB continues to hold just the small label crops, not whole sheets.
const sourceSheets=new Map();
const photoSelectionMeta=new WeakMap();
function clearSourceSheets(){
  for(const source of sourceSheets.values()){
    if(source.url)try{URL.revokeObjectURL(source.url)}catch(_){}
  }
  sourceSheets.clear();
}
const CROPS_DB="meat-production-label-crops-v1";
let cropDbPromise=null;
let initialCropCleanup=null;
let cropNumber=0;
function createCropKey(){
  return "label-"+Date.now().toString(36)+"-"+(++cropNumber).toString(36)+"-"+Math.random().toString(36).slice(2,9);
}
function photoKey(f){return [f.name,f.size,f.lastModified].join(":")}
let entries=[];
let scanning=false;
let seq=0;
const makeId=()=>++seq;
const fmtKg=g=>(g/1000).toFixed(3);
const fmtMoney=f=>(f/1000).toFixed(3);
const chip=(txt,cls)=>{const span=document.createElement("span");span.className=cls;span.textContent=txt;return span};
function show(id,msg,cls=""){const el=$(id);el.textContent=msg;el.className="message"+(cls?" "+cls:"")}
function fixed3(text){
  const x=String(text??"").trim().replace(",",".");
  if(!/^\d{1,2}(?:\.\d{1,3})?$/.test(x))return null;
  const [whole,dec=""]=x.split(".");
  return Number(whole)*1000+Number(dec.padEnd(3,"0"));
}
function checkDigit(twelve){
  if(!/^\d{12}$/.test(twelve))return null;
  let s=0;for(let i=0;i<12;i++)s+=Number(twelve[i])*(i%2===0?1:3);
  return (10-s%10)%10;
}
const fivePlus=[0,5,1,6,2,7,3,8,4,9];
const twoMinus=[0,2,4,6,8,9,1,3,5,7];
const fiveMinus=[0,5,9,4,8,3,7,2,6,1];
const inverseFiveMinus=[0,9,7,5,3,1,8,6,4,2];
function priceVerifier(price){
  if(!Number.isInteger(price)||price<0||price>99999)return null;
  let s=String(price).padStart(5,"0");let t=0;
  for(let i=0;i<5;i++)t+=[fivePlus,twoMinus,fiveMinus,fivePlus,twoMinus][i][Number(s[i])];
  return inverseFiveMinus[(10-t%10)%10];
}
function decode(s){
  s=String(s||"").replace(/\s/g,"");
  if(!/^\d{13}$/.test(s))return {error:"A barcode must contain 13 digits."};
  const recipe=recipeConfig();
  const code=recipe?
    (s.startsWith("96")&&[recipe.issue,...recipe.outputs].some(p=>s.slice(2,6)===p.code)?s.slice(2,6):null):
    PREFIX[s.slice(0,6)];
  if(!code)return {error:"Barcode does not match the selected recipe products."};
  if(Number(s[12])!==checkDigit(s.slice(0,12)))return {error:"The barcode's final EAN-13 check digit is incorrect."};
  const price=Number(s.slice(7,12));
  if(priceVerifier(price)!==Number(s[6]))return {error:"The barcode's internal price-verification digit is incorrect."};
  return {code,price,barcode:s};
}
function roundedPrice(grams,unitFils){
  if(!Number.isSafeInteger(grams)||!Number.isSafeInteger(unitFils))return null;
  return Math.floor((grams*unitFils+2500)/5000)*5;
}
// Rebuild the FULL 13 digits independently using the printed weight and unit price.
// This catches a valid-looking barcode whose encoded price is for another label.
function encodeFromPrinted(item,grams,unitFils){
  const prefix=({"6777":"966777","6780":"966780","6781":"966781"})[item]||((recipeConfig()&&[recipeConfig().issue,...recipeConfig().outputs].some(p=>p.code===String(item)))?"96"+String(item):null);
  if(!prefix||!Number.isSafeInteger(grams)||grams<1||grams>10000||!Number.isSafeInteger(unitFils)||unitFils<=0)return null;
  const price=roundedPrice(grams,unitFils);
  if(price===null||price<0||price>99999)return null;
  const first12=prefix+String(priceVerifier(price))+String(price).padStart(5,"0");
  return first12+String(checkDigit(first12));
}
// Determine unit price from independently printed weight and total price.
// If several rates fit, never pick one based only on today's configured rate.
function fillCatalogUnit(decoded,fields){
  if(!decoded||decoded.error||fields.unit)return {...fields};
  const grams=fixed3(fields.weight),total=fixed3(fields.printed);
  if(grams===null||grams<5||grams>10000||grams%5!==0||total!==decoded.price)return {...fields};
  const rates=supportedRates(decoded.code).filter(rate=>
    roundedPrice(grams,rate)===total&&
    encodeFromPrinted(decoded.code,grams,rate)===decoded.barcode);
  if(rates.length!==1)return {...fields};
  return {...fields,unit:fmtMoney(rates[0]),unitSource:"catalog"};
}
// EAN13 here encodes total price, not weight. Enumerate distinct possible
// weight/rate pairs across every known price period for this item.
function catalogFromBarcode(barcode,fields={}){
  const info=decode(barcode);
  if(info.error)return {ok:false,reason:info.error};
  const rates=supportedRates(info.code);
  if(!rates.length)return {ok:false,reason:"No unit price is configured for this item."};
  const candidates=[];
  for(const unit of rates){
    for(let grams=5;grams<=10000;grams+=5){
      if(roundedPrice(grams,unit)!==info.price)continue;
      if(encodeFromPrinted(info.code,grams,unit)!==info.barcode)continue;
      candidates.push({grams,unit});
    }
  }
  const printedWeight=fixed3(fields.weight);
  const printedUnit=fixed3(fields.unit);
  const filtered=candidates.filter(c=>
    (printedWeight===null||c.grams===printedWeight)&&
    (printedUnit===null||c.unit===printedUnit));
  const options=printedWeight===null&&printedUnit===null?candidates:filtered;
  if(options.length===1)return {ok:true,info,...options[0],price:info.price,candidates};
  if(options.length>1)return {ok:false,info,price:info.price,candidates,
    reason:"More than one weight or historical price matches this barcode. Check the printed weight and unit price on THIS label."};
  if(candidates.length>0)return {ok:false,info,price:info.price,candidates,
    reason:"Printed weight or unit price does not match this barcode at any saved rate. Recheck this label."};
  return {ok:false,info,price:info.price,candidates:[],
    reason:"This barcode price does not match a known historical rate. Enter the weight and unit price printed on the label to verify it."};
}
function fromBarcode(barcode,original={}){
  // A uniquely decoded catalog label overrides stale browser/manual figures.
  // Ambiguous codes remain pending until the real sticker is inspected.
  const result=catalogFromBarcode(barcode);
  if(!result.ok){
    return {...original,barcode,
      printed:original.printed||(!result.info?.error?fmtMoney(result.info?.price):""),
      printedSource:original.printedSource||"barcode",
      confirmed:false,autoConfirmed:false,
      ocrConflict:result.reason||"Check the printed label before confirming."};
  }
  return {...original,barcode,weight:fmtKg(result.grams),unit:fmtMoney(result.unit),
    printed:fmtMoney(result.price),weightSource:"catalog",unitSource:"historical rate",
    printedSource:"barcode",ocrProduct:null,ocrChecked:false,ocrConflict:"",ocrWarning:"",
    confirmed:true,autoConfirmed:true};
}
function matchPrintedOCR(entry,ocr={}){
  const info=decode(entry.barcode);
  if(info.error)return {...entry,confirmed:false,autoConfirmed:false,ocrConflict:info.error};
  const rawWeight=fixed3(ocr.weight),rawUnit=fixed3(ocr.unit),rawTotal=fixed3(ocr.printed);
  const cleanPrint=rawWeight!==null&&rawWeight>=5&&rawWeight<=10000&&rawWeight%5===0&&
    rawUnit!==null&&rawUnit>0&&rawTotal===info.price&&
    roundedPrice(rawWeight,rawUnit)===info.price&&
    encodeFromPrinted(info.code,rawWeight,rawUnit)===entry.barcode;
  // The printed label may use a new rate that has not yet been saved.
  // Three matching values from one cropped label establish an internally
  // consistent candidate; barcode alone cannot certify the printed weight.
  const reference=catalogFromBarcode(entry.barcode);
  if(!reference.ok){
    if(cleanPrint){
      const data={...entry,weight:fmtKg(rawWeight),unit:fmtMoney(rawUnit),
        printed:fmtMoney(info.price),weightSource:"label",unitSource:"label",
        printedSource:"barcode",ocrConflict:"",ocrWarning:"",confirmed:true,
        autoConfirmed:true,ocrChecked:true,source:"Printed label + barcode"};
      if(ocr.ocrProduct&&ocr.ocrProduct!==info.code)
        return {...data,confirmed:false,autoConfirmed:false,
          ocrConflict:"Printed product name differs from the barcode item. Recheck the sticker."};
      return data;
    }
    return {...entry,confirmed:false,autoConfirmed:false,
      printed:entry.printed||fmtMoney(info.price),
      ocrConflict:reference.reason,
      ocrWarning:"Check the printed weight and unit price. A 6777 barcode may have been printed at 3.190 or 3.500 BD/kg."};
  }
  const base=fromBarcode(entry.barcode,entry);
  const differences=[],reads=[];
  for(const [field,expected] of [["weight",reference.grams],["unit",reference.unit],["printed",reference.price]]){
    const raw=String(ocr[field]??"").trim();
    if(!raw)continue;
    const num=fixed3(raw);if(num===null)continue;
    reads.push(field);
    if(field==="weight"&&num!==expected&&roundedPrice(num,reference.unit)===reference.price)continue;
    if(num!==expected)differences.push(field+" "+raw+" instead of "+fmtMoney(expected));
  }
  const coherentPrint=rawWeight!==null&&rawTotal!==null&&
    rawWeight>=5&&rawWeight<=10000&&rawWeight%5===0&&
    (rawUnit===null||rawUnit===reference.unit)&&
    roundedPrice(rawWeight,reference.unit)===rawTotal;
  const seriousMismatch=coherentPrint&&
    (Math.abs(rawWeight-reference.grams)>=100||
     Math.abs(rawTotal-reference.price)>=300);
  if(seriousMismatch)return {...base,confirmed:false,autoConfirmed:false,ocrChecked:false,ocrWarning:"",
    ocrConflict:"Scanned barcode disagrees with the printed weight and total price. "+
      "Printed label appears to say "+fmtKg(rawWeight)+" kg and "+
      fmtMoney(rawTotal)+" BD, while barcode lookup says "+
      fmtKg(reference.grams)+" kg and "+fmtMoney(reference.price)+
      " BD. Recheck the sticker and use Correct scanned barcode."};
  if(ocr.ocrProduct&&ocr.ocrProduct!==reference.info.code)
    return {...base,confirmed:false,autoConfirmed:false,ocrChecked:false,ocrWarning:"",
      ocrConflict:"Product category differs: barcode identifies "+PRODUCT[reference.info.code]+
      ", but photo text looks like "+PRODUCT[ocr.ocrProduct]+". Check the barcode."};
  // The barcode resolves a unique saved weight/rate; OCR is a second opinion.
  return {...base,confirmed:true,autoConfirmed:true,ocrConflict:"",
    ocrChecked:reads.length>0&&differences.length===0,
    ocrWarning:differences.length?"Possible photo-reading mistake: "+differences.join("; ")+". Barcode values kept.":"",
    source:differences.length?"Barcode used; OCR warning":"Barcode-derived"};
}
function verify(entry){
  if(entry.ocrConflict)return {ok:false,reason:entry.ocrConflict};
  const info=decode(entry.barcode);
  if(info.error)return {ok:false,reason:info.error};
  const grams=fixed3(entry.weight);
  if(grams===null||grams<1||grams>10000){
    const missing=!String(entry.weight??"").trim();
    if(missing){
      const rate=fixed3(entry.unit);
      const estimate=rate!==null&&rate>0?(info.price/rate).toFixed(3):null;
      return {ok:false,reason:"Printed weight missing. "+(estimate?
        "Barcode price suggests approximately "+estimate+" kg, but rounding cannot confirm exact weight. ":"")+
        "Type the weight written on THIS label."};
    }
    return {ok:false,reason:"Printed weight must be between 0.001 and 10.000 kg."};
  }
  if(grams%5!==0)return {ok:false,reason:"Only 0.005 kg increments are valid in the production barcode format."};
  const unit=fixed3(entry.unit);
  if(unit===null||unit<=0)return {ok:false,reason:"Unit price missing. Enter the rate printed on this sticker (old and new rates are both allowed)."};
  const printed=fixed3(entry.printed);
  if(printed===null||printed<0)return {ok:false,reason:"Total price missing. Enter the amount printed on the label."};
  if(printed!==info.price)return {ok:false,reason:"Printed total "+fmtMoney(printed)+
    " BD does not match this barcode's "+fmtMoney(info.price)+" BD."};
  const expected=roundedPrice(grams,unit);
  if(expected!==info.price)return {ok:false,reason:"Weight "+fmtKg(grams)+" kg × "+
    fmtMoney(unit)+" BD/kg rounds to "+fmtMoney(expected)+
    " BD, not the "+fmtMoney(info.price)+" BD encoded in the barcode."};
  if(encodeFromPrinted(info.code,grams,unit)!==info.barcode)
    return {ok:false,reason:"Barcode does not reconstruct from this sticker's weight and rate. Recheck all three printed values."};
  // Only use the catalog to ensure a unique automated interpretation when
  // fields were never reviewed by the user.
  if(entry.autoConfirmed&&entry.weightSource!=="label"&&entry.weightSource!=="manual-checked"){
    const reference=catalogFromBarcode(entry.barcode);
    if(!reference.ok)return {ok:false,reason:reference.reason};
    if(grams!==reference.grams||unit!==reference.unit)
      return {ok:false,reason:"This label differs from the automatically resolved historical rate. Review its printed details."};
  }
  if(entry.ocrProduct&&entry.ocrProduct!==info.code)
    return {ok:false,reason:"Printed product name differs from the barcode. Review the label."};
  return {ok:true,info,grams,unit,printed};
}
// Each sticker image is keyed by a unique scan-record key, never by barcode.
// Two identical barcodes on different packages must keep different photos.
// Image bytes are stored locally in IndexedDB, not in GitHub, Supabase, CSV or PDF.
function cropDatabase(){
  if(cropDbPromise)return cropDbPromise;
  cropDbPromise=new Promise(resolve=>{
    if(!window.indexedDB){resolve(null);return}
    let request;
    try{request=window.indexedDB.open(CROPS_DB,1)}
    catch(_){resolve(null);return}
    request.onupgradeneeded=()=>{
      if(!request.result.objectStoreNames.contains("labels"))
        request.result.createObjectStore("labels");
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>resolve(null);
    request.onblocked=()=>resolve(null);
  });
  return cropDbPromise;
}
function cropStoreAction(operation,key,blob){
  return cropDatabase().then(db=>new Promise(resolve=>{
    if(!db){resolve(null);return}
    try{
      const tx=db.transaction("labels",operation==="get"?"readonly":"readwrite");
      const store=tx.objectStore("labels");
      const req=operation==="put"?store.put(blob,key):
        operation==="delete"?store.delete(key):operation==="clear"?store.clear():store.get(key);
      let result=null;
      req.onsuccess=()=>{result=req.result||null};
      req.onerror=()=>resolve(null);
      tx.oncomplete=()=>resolve(operation==="put"?true:result);
      tx.onerror=()=>resolve(null);
      tx.onabort=()=>resolve(null);
    }catch(_){resolve(null)}
  }));
}
function clearEntryCrop(entry){
  if(entry.cropUrl){
    try{URL.revokeObjectURL(entry.cropUrl)}catch(_){}
    entry.cropUrl="";
  }
  if(entry.cropKey)void cropStoreAction("delete",entry.cropKey);
}
function clearAllCrops(oldEntries){
  for(const entry of oldEntries)clearEntryCrop(entry);
}
async function keepLabelCrop(entry,blob,kind="auto"){
  if(!blob||!entries.includes(entry))return;
  if(entry.cropUrl)try{URL.revokeObjectURL(entry.cropUrl)}catch(_){}
  entry.cropKey=entry.cropKey||createCropKey();
  entry.cropUrl=URL.createObjectURL(blob);
  entry.cropKind=kind;
  persist();render();
  // Persistence may be blocked by browser storage settings. The session
  // image still works, and the UI never falsely claims cloud backup.
  // Wait for previous-page crop cleanup so a fast new scan is never erased.
  if(initialCropCleanup)await initialCropCleanup;
  const saved=await cropStoreAction("put",entry.cropKey,blob);
  if(!saved)entry.cropTemporary=true;
}
function labelCropBounds(canvas,region,regions=[]){
  const w=Math.max(85,Number(region.w)||85),h=Math.max(12,Number(region.h)||12);
  let left=Math.max(0,Math.floor(region.x-.42*w));
  let top=Math.max(0,Math.floor(region.y-1.34*w));
  let right=Math.min(canvas.width,Math.ceil(region.x+2.50*w));
  let bottom=Math.min(canvas.height,Math.ceil(region.y+h+.13*w));
  // Avoid incorporating the barcode/total from the previous stacked label.
  for(const other of regions){
    if(other===region)continue;
    const sameColumn=Math.abs((other.x+other.w/2)-(region.x+region.w/2))<Math.max(w,other.w||w)*1.30;
    if(sameColumn&&other.y+other.h<=region.y&&other.y+other.h>top)
      top=Math.max(top,Math.ceil(other.y+other.h+Math.max(4,w*.04)));
    // Neighboring stickers on the same horizontal row should not overlap.
    const sameRow=Math.abs((other.y+other.h/2)-(region.y+h/2))<Math.max(w,other.w||w)*.55;
    if(sameRow&&other.x>=region.x+w)
      right=Math.min(right,Math.floor((region.x+w+other.x)/2));
    if(sameRow&&other.x+other.w<=region.x)
      left=Math.max(left,Math.ceil((other.x+other.w+region.x)/2));
  }
  right=Math.max(Math.min(canvas.width,region.x+w),right);
  bottom=Math.max(Math.min(canvas.height,region.y+h),bottom);
  // Cropping may still be imperfect if stickers are heavily overlapping.
  // The thumbnail always remains attached to this barcode's scan record.
  return {x:left,y:top,w:Math.max(1,right-left),h:Math.max(1,bottom-top)};
}
function canvasBlob(canvas,quality=.88){
  return new Promise(resolve=>{
    if(canvas.toBlob)canvas.toBlob(blob=>resolve(blob||null),"image/jpeg",quality);
    else resolve(null);
  });
}
async function croppedLabelBlob(canvas,region,regions){
  const box=labelCropBounds(canvas,region,regions);
  const source=crop(canvas,box.x,box.y,box.w,box.h);
  const scale=Math.min(1,1024/Math.max(source.width,source.height));
  if(scale>=1)return canvasBlob(source);
  const target=document.createElement("canvas");
  target.width=Math.max(1,Math.round(source.width*scale));
  target.height=Math.max(1,Math.round(source.height*scale));
  target.getContext("2d").drawImage(source,0,0,target.width,target.height);
  return canvasBlob(target);
}
async function attachLabelFromFile(file,entry){
  if(!file||!file.type.startsWith("image/"))return;
  let bitmap=null;
  try{
    bitmap=await createImageBitmap(file);
    const c=createScaledCanvas(bitmap);bitmap.close();bitmap=null;
    // User-provided replacement images must show this ONE label.
    // Never attach a cropped area from an unrelated barcode as proof.
    if("BarcodeDetector" in window){
      const detector=new BarcodeDetector({formats:["ean_13"]});
      const detected=await detector.detect(c);
      const valid=detected.map(d=>String(d.rawValue||"").replace(/\s/g,"")).filter(code=>!decode(code).error);
      if(valid.length>1||valid.length===1&&valid[0]!==entry.barcode){
        show("scanMsg","That photo contains another barcode or several stickers. Please crop to the selected label before attaching.","warn");return;
      }
    }
    const blob=await canvasBlob(c);
    await keepLabelCrop(entry,blob,"attached");
    show("scanMsg","");
  }catch(err){show("scanMsg","Could not attach label photo: "+err.message,"warn")}
  finally{bitmap?.close?.()}
}
function previewEntryCrop(entry){
  if(!entry.cropUrl)return;
  const dialog=$("cropDialog");
  $("cropHeading").textContent=productName(decode(entry.barcode).code)||"Scanned label";
  $("cropImage").src=entry.cropUrl;
  $("cropImage").alt="Cropped sticker associated with barcode "+entry.barcode;
  $("cropDetails").textContent=entry.barcode+" · "+(entry.weight||"—")+" kg";
  if(dialog.showModal)dialog.showModal();
  else dialog.setAttribute("open","");
}
function closeEntryPreview(){
  const dialog=$("cropDialog");
  if(dialog.close)dialog.close();else dialog.removeAttribute("open");
  $("cropImage").removeAttribute("src");
}

function persist(){
  try{localStorage.setItem(STORAGE,JSON.stringify(entries.map(({id,barcode,weight,weightSource,unit,unitSource,printed,printedSource,ocrConflict,ocrWarning,ocrChecked,photoName,ocrProduct,confirmed,autoConfirmed,source,cropKey,cropKind,kind,sheetId,sheetColumn,sheetRow,sheetOrder})=>({id,barcode,weight,weightSource,unit,unitSource,printed,printedSource,ocrConflict,ocrWarning,ocrChecked,photoName,ocrProduct,confirmed,autoConfirmed,source,cropKey,cropKind,kind,sheetId,sheetColumn,sheetRow,sheetOrder}))))}catch(err){show("scanMsg","Could not store browser session: "+err.message,"warn")}
}
function startBlankSheet(){
  // Refresh always begins a new production paper. Never restore labels
  // from an earlier page load, even when a previous scan was incomplete.
  entries=[];
  photos.splice(0);
  scannedPhotoKeys.clear();
  clearSourceSheets();
  scanStageHide();
  try{localStorage.removeItem(STORAGE)}catch(_){}
  // Cropped sticker images were formerly saved in IndexedDB. Delete them
  // too so old sheets are not left in device storage or brought back later.
  initialCropCleanup=cropStoreAction("clear");
}

function createLabelValue(title,value,unit,className){
  const item=document.createElement("div");item.className="label-value "+className;
  const name=document.createElement("span");name.className="label-value-title";name.textContent=title;
  const body=document.createElement("div");body.className="label-value-number";
  const number=document.createElement("strong");number.textContent=value||"—";
  body.append(number);
  if(unit){const suffix=document.createElement("span");suffix.textContent=unit;body.append(suffix)}
  item.append(name,body);
  return item;
}
function buildRow(entry,i){
  const status=verifyProductionEntry(entry);
  if(!status.ok)entry.confirmed=false;
  const product=decode(entry.barcode).code;
  const box=document.createElement("article");
  box.className="label-card read-only-card product-"+(product||"unknown")+" "+(status.ok?(entry.confirmed?"good":""):"bad");
  const head=document.createElement("div");head.className="label-card-head";
  const headerText=document.createElement("div");headerText.className="label-card-heading";
  const sequence=document.createElement("span");sequence.className="label-sequence";
  sequence.textContent=entry.sheetOrder?
    "SCAN "+entry.sheetOrder+" · COLUMN "+entry.sheetColumn+" · ROW "+entry.sheetRow:
    "LABEL "+(i+1);
  const identity=document.createElement("div");identity.className="label-identity identity-"+(product||"unknown");
  const itemCode=document.createElement("strong");itemCode.className="label-item-code";itemCode.textContent=product||"????";
  const role=document.createElement("span");role.className="label-item-role";
  role.textContent=isIssueCode(product)?"RECIPE INPUT":
    isOutputCode(product)?(sourceKind(entry)==="bone"?"OUTPUT":"FINISHED PRODUCT"):"UNKNOWN PRODUCT";
  identity.append(itemCode,role);
  const title=document.createElement("h3");title.textContent=product?productName(product):"Unreadable barcode";
  headerText.append(sequence,identity,title);
  const statusLabel=chip(status.ok?(entry.confirmed?"Verified":"Ready to confirm"):"Needs review","status");
  head.append(headerText,statusLabel);box.append(head);

  const preview=document.createElement("button");
  preview.type="button";preview.className="mini label-preview-button";
  preview.textContent="Preview label";preview.disabled=!entry.cropUrl;
  preview.title=entry.cropUrl?"Open label photo":"Photo unavailable";
  preview.setAttribute("aria-label","Preview cropped sticker for barcode "+(entry.barcode||"not entered"));
  preview.addEventListener("click",()=>previewEntryCrop(entry));

  // Weight is the main purpose of this page. Keep every product's prices
  // available for auditing, but collapsed by default.
  const primary=document.createElement("div");primary.className="label-primary";
  const weight=createLabelValue("Weight",entry.weight,"kg","weight");
  const barcodeBlock=document.createElement("div");barcodeBlock.className="label-barcode-block";
  const barcodeHeading=document.createElement("span");barcodeHeading.textContent="Barcode";
  barcodeHeading.className="label-value-title";
  const barcode=document.createElement("code");barcode.className="label-barcode";
  barcode.textContent=entry.barcode||"—";
  barcodeBlock.append(barcodeHeading,barcode);
  primary.append(weight,barcodeBlock);
  box.append(primary);

  const priceDetails=document.createElement("details");priceDetails.className="label-price-details";
  const priceSummary=document.createElement("summary");priceSummary.textContent="Price details";
  const priceValues=document.createElement("div");priceValues.className="label-price-grid";
  priceValues.append(
    createLabelValue("Total price",entry.printed,"BD","price"),
    createLabelValue("Unit price",entry.unit,"BD/kg","rate")
  );
  priceDetails.append(priceSummary,priceValues);
  box.append(priceDetails);

  if(!status.ok){
    const warning=document.createElement("div");warning.className="message warn label-validation-warning";
    warning.textContent=status.reason;
    box.append(warning);
  }
  if(entry.ocrWarning){
    const ocrNote=document.createElement("small");ocrNote.className="fineprint";
    ocrNote.textContent=entry.ocrWarning;priceDetails.append(ocrNote);
  }

  if(!status.ok){
    // No guessed weight is ever added to the production quantities. A staff
    // member can confirm the three values printed on an older or newer label.
    const review=document.createElement("details");
    review.className="label-printed-review";
    const reviewHeading=document.createElement("summary");
    reviewHeading.textContent="Enter printed label details (old or new price)";
    review.append(reviewHeading);
    const form=document.createElement("form");
    form.className="label-printed-form";
    const inputs={};
    const printedFields=isIssueCode(product)
      ? [["weight","Weight printed (kg)",entry.weight]]
      : [["weight","Weight printed (kg)",entry.weight],
         ["unit","Unit price printed (BD/kg)",entry.unit],
         ["printed","Total printed (BD)",entry.printed]];
    for(const [field,title,existing] of printedFields){
      const label=document.createElement("label");
      label.textContent=title;
      const input=document.createElement("input");
      input.type="number";input.inputMode="decimal";input.step=".001";input.min=field==="printed"?"0":".001";
      input.max=field==="weight"?"10":"999.999";
      input.value=String(existing||"");
      input.placeholder=field==="weight"?"e.g. 5.995":
        field==="unit"?"e.g. 3.500":"e.g. 20.985";
      input.required=true;
      label.append(input);form.append(label);
      inputs[field]=input;
    }
    const confirm=document.createElement("button");
    confirm.type="submit";confirm.className="btn";confirm.textContent="Confirm values from this sticker";
    const note=document.createElement("p");note.className="label-printed-note";
    note.textContent=isIssueCode(product)?
      "Enter and confirm the weight printed on this recipe input sticker. Unit price and total price do not affect production weight.":
      "Read all three numbers from the SAME sticker. The price and weight must reconstruct this exact EAN-13 barcode.";
    form.append(note,confirm);
    form.addEventListener("submit",event=>{
      event.preventDefault();
      const candidate={...entry,
        weight:inputs.weight.value,
        unit:inputs.unit?.value??entry.unit,
        printed:inputs.printed?.value??entry.printed,
        weightSource:"manual-checked",
        unitSource:inputs.unit?"manual-checked":entry.unitSource,
        printedSource:inputs.printed?"label":entry.printedSource,
        ocrConflict:"",ocrWarning:entry.ocrWarning||"",
        ocrChecked:true,autoConfirmed:false,confirmed:false};
      const result=verifyProductionEntry(candidate);
      if(!result.ok){
        note.textContent=result.reason;
        note.className="label-printed-note is-error";
        return;
      }
      Object.assign(entry,candidate,{confirmed:true,source:"Manually confirmed printed label"});
      persist();render();
      show("scanMsg",isIssueCode(result.info.code)
        ?"Confirmed recipe input weight: "+fmtKg(result.grams)+" kg. Unit price is ignored."
        :"Confirmed "+result.info.code+" at "+fmtMoney(result.unit)+
          " BD/kg · "+fmtKg(result.grams)+" kg.");
    });
    review.append(form);box.append(review);
  }

  const actions=document.createElement("div");actions.className="label-actions read-only-actions";
  actions.append(preview);
  const original=sourceSheets.get(entry.sheetId);
  if(original?.url&&window.SheetCropEditor?.open){
    const locate=document.createElement("button");locate.type="button";
    locate.className="mini label-locate-sheet";
    locate.textContent="Locate label & recrop on original";
    locate.setAttribute("aria-label","Find barcode "+entry.barcode+" on the full sheet and correct its crop");
    locate.addEventListener("click",()=>void recropProductionLabel(entry));
    actions.append(locate);
  }
  const fix=document.createElement("button");fix.type="button";fix.className="mini";
  fix.textContent="Correct scanned barcode";
  fix.addEventListener("click",()=>{
    const raw=prompt("Enter the 13-digit barcode printed on this sticker:",entry.barcode);
    if(raw===null)return;
    const barcode=String(raw).replace(/\s/g,"");
    const info=decode(barcode);
    if(info.error){show("scanMsg",info.error,"warn");return}
    const oldCode=decode(entry.barcode).code;
    if(oldCode&&oldCode!==info.code){
      show("scanMsg","The corrected barcode is for a different product. Remove this label and add it to the appropriate production sheet.","warn");return
    }
    Object.assign(entry,fromBarcode(barcode,{...entry,
      source:"Barcode corrected manually against printed sticker",
      ocrWarning:""}));
    persist();render();
    show("scanMsg","Barcode corrected. Verify the cropped sticker matches "+barcode+".");
  });
  actions.append(fix);
  if(status.ok&&!entry.confirmed){
    const confirm=document.createElement("button");confirm.type="button";confirm.className="mini";
    confirm.textContent=isIssueCode(product)?"Confirm input weight":"Confirm barcode";
    confirm.addEventListener("click",()=>{
      entry.confirmed=true;entry.autoConfirmed=false;persist();render();
      show("scanMsg",isIssueCode(product)?"Confirmed input weight "+entry.weight+" kg. Price is not used in production.":"Barcode confirmed.");
    });
    actions.append(confirm);
  }
  if(entry.ocrConflict&&catalogFromBarcode(entry.barcode).ok){
    const keep=document.createElement("button");keep.type="button";keep.className="mini";
    keep.textContent="Use barcode values";keep.addEventListener("click",()=>{
      Object.assign(entry,fromBarcode(entry.barcode,{...entry,source:"Barcode value accepted after OCR mismatch"}));
      persist();render();
    });
    actions.append(keep);
  }
  const closeup=document.createElement("label");closeup.className="mini closeup-upload";
  closeup.textContent="Re-read photo";
  const choose=document.createElement("input");choose.type="file";choose.accept="image/*";choose.hidden=true;
  choose.addEventListener("change",()=>{const file=choose.files?.[0];if(file)void readLabelCloseup(file,entry);choose.value=""});
  closeup.append(choose);
  const attach=document.createElement("label");attach.className="mini closeup-upload";
  attach.textContent=entry.cropUrl?"Replace photo":"Attach photo";
  const attachInput=document.createElement("input");attachInput.type="file";attachInput.accept="image/*";attachInput.hidden=true;
  attachInput.addEventListener("change",()=>{const file=attachInput.files?.[0];if(file)void attachLabelFromFile(file,entry);attachInput.value=""});
  attach.append(attachInput);
  const remove=document.createElement("button");remove.type="button";remove.className="mini remove-label";
  remove.textContent="Remove";remove.addEventListener("click",()=>{
    clearEntryCrop(entry);entries=entries.filter(item=>item.id!==entry.id);persist();render();
  });
  actions.append(closeup,attach,remove);box.append(actions);
  return box;
}
function sourceKind(entry){return entry.kind==="bone"?"bone":"normal"}
function finishedCode(code){return isOutputCode(code)}
// Production Paper treats 6777 as weight-only so old (3.190) and new (3.500)
 // unit-price barcode versions can coexist. Learning/Barcode Tester still uses strict verify().
function verifyProductionEntry(entry){
  const info=decode(entry.barcode);
  if(info.error)return {ok:false,reason:info.error};
  if(entry.ocrConflict)return {ok:false,reason:entry.ocrConflict};
  const grams=fixed3(entry.weight);
  if(grams===null||grams<1||grams>10000)return {ok:false,reason:"Printed weight must be between 0.001 and 10.000 kg."};
  if(grams%5!==0)return {ok:false,reason:"Only 0.005 kg increments are valid in the production barcode format."};
  if(entry.ocrProduct&&entry.ocrProduct!==info.code)return {ok:false,reason:"Printed product name differs from the barcode. Review the label."};
  // 6777 is a weight-only production input. Its barcode must be valid and
  // its printed weight confirmed, but historical or current prices do not
  // block or change the production quantity.
  if(isIssueCode(info.code))return {ok:true,info,grams,unit:null,printed:null,priceIgnored:true};
  return verify(entry);
}
function productionCalculation(records){
  const outputs=outputItems(),issue=issueCode();
  const outputTotals=Object.fromEntries(outputs.map(p=>[p.code,0]));
  let boneOriginal=0,waste=0,c=0,pending=0;
  const errors=[],sheetGroups=new Map(),batches=[];
  for(const e of records){
    const v=verifyProductionEntry(e);
    if(!e.confirmed||!v.ok){pending++;errors.push("Label "+(records.indexOf(e)+1)+": "+(!v.ok?v.reason:"barcode not confirmed"));continue}
    c++;const kind=sourceKind(e);
    if(kind==="normal"){
      if(v.info.code===issue){errors.push("Recipe input "+issue+" is on a normal-production sheet. Scan it as an input/output paired sheet.");continue}
      if(outputTotals[v.info.code]!==undefined)outputTotals[v.info.code]+=v.grams;
      else errors.push("Barcode "+v.info.code+" is not an output in the selected recipe.");
    }else{
      const key=String(e.sheetId||"input-unassigned");
      if(!sheetGroups.has(key))sheetGroups.set(key,[]);
      sheetGroups.get(key).push({entry:e,code:v.info.code,grams:v.grams});
    }
  }
  for(const [sheetId,items] of sheetGroups){
    let current=null;let batchNumber=0;
    function closeBatch(){
      if(!current)return;
      const out=Object.values(current.outputs).reduce((n,v)=>n+v,0);
      if(current.outputCount===0)errors.push("Input sheet "+current.name+" has input "+issue+" but no finished output label after it.");
      else if(current.outputCount!==1)errors.push("Input sheet "+current.name+" must have exactly one finished output sticker per input label.");
      else if(out>current.original)errors.push("Input sheet "+current.name+" has more finished weight than its original input.");
      else{boneOriginal+=current.original;waste+=current.original-out;batches.push({...current,waste:current.original-out});}
    }
    for(const item of items){
      if(item.code===issue){
        closeBatch();batchNumber++;
        current={sheetId,name:sheetId+" / pair "+batchNumber,original:item.grams,outputs:{},outputCount:0,
          originalBarcode:item.entry.barcode,finishedBarcodes:[]};
      }else if(!current){
        errors.push("Input sheet "+sheetId+" has output "+item.code+" before its "+issue+" input.");
      }else if(isOutputCode(item.code)){
        current.outputCount++;current.outputs[item.code]=(current.outputs[item.code]||0)+item.grams;
        current.finishedBarcodes.push(item.entry.barcode);
      }else errors.push("Barcode "+item.code+" is not part of the selected recipe.");
    }
    closeBatch();
  }
  const outputRows=outputs.map(p=>({code:p.code,name:p.name,weight:outputTotals[p.code]+batches.reduce((n,b)=>n+(b.outputs[p.code]||0),0)}));
  const normalOriginal=Object.values(outputTotals).reduce((n,v)=>n+v,0);
  const boneOutputs=batches.reduce((n,b)=>n+Object.values(b.outputs).reduce((a,v)=>a+v,0),0);
  const original=normalOriginal+boneOriginal;
  const allOutputs=outputRows.reduce((n,p)=>n+p.weight,0);
  return {m:outputRows[0]?.weight||0,b:outputRows[1]?.weight||0,outputs:outputRows,
    c,pending,normalM:outputRows[0]?.weight||0,normalB:outputRows[1]?.weight||0,
    normalOriginal,boneM:0,boneB:0,boneOriginal,waste,original,batches,
    boneSheets:sheetGroups.size,errors,error:errors[0]||"",allOutputs};
}
function totals(){return productionCalculation(entries)}
function paperState(){
  const t=totals();
  let error=t.error;
  if(!recipeConfig())error="Select a Product Recipe before scanning labels or creating a production paper.";
  else if(!entries.length)error="Scan the selected recipe output labels or an input → output sheet to create a production paper.";
  else if(t.pending)error=t.pending+" label(s) still need barcode review. "+(error||"");
  else if(t.original<=0)error=error||"No finished meat is available for the production paper.";
  return {...t,error};
}
function groupBoneSheetRows(rows){
  const groups=[];
  let current=null,portion=0;
  for(const row of rows){
    const code=decode(row.entry.barcode).code;
    if(code===issueCode()){
      current={number:++portion,rows:[row],unpaired:false};
      groups.push(current);
    }else if(current&&current.rows.length===1&&isOutputCode(code)){
      current.rows.push(row);
      current=null; // A pair is complete: no third sticker can join it.
    }else{
      current=null;
      groups.push({number:null,rows:[row],unpaired:true});
    }
  }
  return groups;
}
function appendReviewGroup(container,title,rows,open=false,description=""){
  if(!rows.length)return;
  const section=document.createElement("details");section.className="auto-verified production-review-group";
  section.open=open;
  const summary=document.createElement("summary");summary.textContent=title+" · "+rows.length+" label"+(rows.length===1?"":"s");
  section.append(summary);

  for(const row of rows)section.append(buildRow(row.entry,row.index));
  container.append(section);
}
function appendBoneReviewGroup(container,sheetId,rows){
  if(!rows.length)return;
  const section=document.createElement("details");section.className="auto-verified production-review-group bone-review-group";
  const title=document.createElement("summary");title.textContent="Recipe input sheet · "+rows.length+" labels";
  section.append(title);
  for(const group of groupBoneSheetRows(rows)){
    const wrapper=document.createElement("div");
    wrapper.className="processing-portion"+(group.unpaired?" portion-unpaired":"");
    const header=document.createElement("div");header.className="processing-portion-header";
    const name=document.createElement("strong");
    name.textContent=group.unpaired?"UNPAIRED OUTPUT":"PORTION "+group.number;
    const count=document.createElement("span");
    count.textContent=group.unpaired?"Recipe input needed":
      "RECIPE INPUT → "+group.rows.slice(1).map(r=>decode(r.entry.barcode).code).join(" + ").replace(/^$/,"Awaiting output");
    header.append(name,count);wrapper.append(header);
    for(const row of group.rows)wrapper.append(buildRow(row.entry,row.index));
    section.append(wrapper);
  }
  container.append(section);
}
function appendSheetSequenceGroup(container,sheetId,rows){
  if(!rows.length)return;
  const section=document.createElement("details");
  section.className="auto-verified production-review-group sheet-sequence-group";
  const summary=document.createElement("summary");
  summary.textContent=(sheetId==="__manual__"?"Manually added labels":"Sheet "+sheetId)+
    " · "+rows.length+" labels · column-wise scan order";
  section.append(summary);
  for(const row of rows)section.append(buildRow(row.entry,row.index));
  container.append(section);
}
function render(){
  const container=$("labels");container.replaceChildren();
  if(!entries.length){
    const p=document.createElement("p");p.className="empty";
    p.textContent="No labels";
    container.append(p);
  }else{
    const sheets=new Map();
    entries.forEach((entry,index)=>{
      const key=entry.sheetId||"__manual__";
      if(!sheets.has(key))sheets.set(key,[]);
      sheets.get(key).push({entry,index});
    });
    for(const [sheetId,rows] of sheets){
      rows.sort((a,b)=>{
        const aOrder=Number(a.entry.sheetOrder),bOrder=Number(b.entry.sheetOrder);
        if(aOrder>0&&bOrder>0)return aOrder-bOrder;
        if(aOrder>0)return -1;
        if(bOrder>0)return 1;
        return a.index-b.index;
      });
      appendSheetSequenceGroup(container,sheetId,rows);
    }
  }
  refreshSummary();
  updateManualSheetOptions();
}
function refreshSummary(){
  const recipe=recipeConfig();
  if(recipe){
    const issueRow=document.querySelector(".recipe-primary");
    if(issueRow){
      issueRow.querySelector(".recipe-code").textContent=recipe.issue.code;
      issueRow.querySelector(".recipe-summary-item span").textContent=recipe.issue.name;
    }
    const outputRows=[...document.querySelectorAll(".recipe-summary-section")[1].querySelectorAll(".recipe-summary-line")].slice(0,2);
    outputRows.forEach((row,index)=>{
      const output=recipe.outputs[index];
      row.hidden=!output;
      if(output){
        row.querySelector(".recipe-code").textContent=output.code;
        row.querySelector(".recipe-summary-item span").textContent=output.name;
      }
    });
  }
  $("sheetPhotos").disabled=!recipe;
  $("cameraPhoto").disabled=!recipe;
  $("addLabel").disabled=!recipe;
  $("labelCount").textContent=entries.length+" label"+(entries.length===1?"":"s");
  const t=paperState();
  $("issueTotal").textContent=fmtKg(t.original)+" kg";
  $("mincedTotal").textContent=fmtKg(t.m)+" kg";
  $("bonelessTotal").textContent=fmtKg(t.b)+" kg";
  $("wasteTotal").textContent=fmtKg(t.waste)+" kg";
  const blocked=Boolean(t.error)||scanning;
  $("printBtn").disabled=blocked;
  $("saveBtn").disabled=blocked;
  let finishedValue=0;
  for(const e of entries){
    const v=verify(e);
    if(e.confirmed&&v.ok&&finishedCode(v.info.code))finishedValue+=v.printed;
  }
  $("extraWeight").textContent=fmtKg(t.allOutputs||t.m+t.b)+" kg";
  $("extraPrice").textContent=fmtMoney(finishedValue)+" BD";
  show("paperWarning",t.error||"",t.error?"warn":"");
  // Attach original scanned-sheet previews to production calculation errors.
  const warningEl=$("paperWarning");
  if(t.error&&sourceSheets.size){
    const photoTools=document.createElement("div");
    photoTools.className="paper-warning-photos";
    for(const [sheetId,source] of sourceSheets){
      if(!source?.url)continue;
      const button=document.createElement("button");
      button.type="button";button.className="btn btn-light btn-small";
      button.textContent="View source photo: "+(source.name||sheetId);
      button.addEventListener("click",()=>{
        const dialog=$("cropDialog");
        $("cropHeading").textContent="Source sheet · "+(source.name||sheetId);
        $("cropImage").src=source.url;
        $("cropImage").alt="Original sheet photo associated with production warning";
        $("cropDetails").textContent=t.error+" · Source photo remains available only during this scanning session.";
        if(dialog.showModal)dialog.showModal();else dialog.setAttribute("open","");
      });
      photoTools.append(button);
    }
    if(photoTools.childElementCount)warningEl.append(photoTools);
  }
  const pair=trailingBonePairSuggestion(entries);
  const suggestion=$("reversePairSuggestion");
  if(suggestion){
    suggestion.hidden=!pair;
    if(pair){
      $("reversePairText").textContent=
        "Possible reversed label order: "+fmtKg(pair.finishedWeight)+" kg of "+
        decode(pair.previous.barcode).code+" is just above the "+fmtKg(pair.originalWeight)+
        " kg recipe input sticker. Pair them only if they came from the same piece.";
    }
  }
}
function addLabel(entry={}){
  const barcode=String(entry.barcode||"").replace(/\s/g,"");
  const derived=barcode?fromBarcode(barcode,entry):{...entry,barcode};
  entries.push({id:makeId(),barcode,weight:derived.weight||"",weightSource:derived.weightSource||"manual",
    unit:derived.unit||"",unitSource:derived.unitSource||"manual",
    printed:derived.printed||"",printedSource:derived.printedSource||"manual",
    ocrConflict:derived.ocrConflict||"",ocrWarning:derived.ocrWarning||"",ocrChecked:!!derived.ocrChecked,
    photoName:derived.photoName||"",ocrProduct:derived.ocrProduct||null,kind:derived.kind==="bone"?"bone":"normal",sheetId:derived.sheetId||"", cropKey:derived.cropKey||"",cropKind:derived.cropKind||"",cropUrl:derived.cropUrl||"",
    confirmed:!!derived.confirmed,autoConfirmed:!!derived.autoConfirmed,source:derived.source||"manual",
    sheetColumn:Number(derived.sheetColumn)||0,sheetRow:Number(derived.sheetRow)||0,
    sheetOrder:Number(derived.sheetOrder)||0});
  persist();render();
  return entries[entries.length-1];
}
function updateManualSheetOptions(){
  const select=$("manualSource");
  const old=String(select.value||"normal");
  select.replaceChildren();
  const options=[["normal","Normal production (recipe outputs)"],["bone-new","New input sheet (start with "+issueCode()+")"]];
  const ids=new Set();
  for(const e of entries)if(sourceKind(e)==="bone"&&e.sheetId)ids.add(e.sheetId);
  for(const id of ids)options.push(["bone:"+id,"Recipe input sheet: "+id]);
  for(const [value,name] of options){
    const option=document.createElement("option");
    option.value=value;option.textContent=name;select.append(option);
  }
  select.value=options.some(([id])=>id===old)?old:"normal";
  updateManualInsertionOptions();
}
function updateManualInsertionOptions(){
  const kind=String($("manualSource").value||"normal");
  const block=$("manualInsertBlock"),list=$("manualInsert");
  const current=list.value||"end";
  block.hidden=!kind.startsWith("bone:");
  list.replaceChildren();
  const items=[["end","After last label"]];
  if(kind.startsWith("bone:")){
    const sheetId=kind.slice(5);
    items.push(["start","Before first label"]);
    for(const e of entries.filter(x=>sourceKind(x)==="bone"&&x.sheetId===sheetId)){
      items.push(["after:"+e.id,"After "+decode(e.barcode).code+" · "+e.weight+" kg"]);
    }
  }
  for(const [value,name] of items){
    const option=document.createElement("option");option.value=value;option.textContent=name;list.append(option);
  }
  list.value=items.some(([v])=>v===current)?current:"end";
}
function insertManualEntry(barcode){
  if(!recipeConfig())return {error:"Select a Product Recipe before adding production labels."};
  const decoded=decode(barcode);
  if(decoded.error)return {error:decoded.error};
  const selected=String($("manualSource").value||"normal");
  const kind=selected==="normal"?"normal":"bone";
  if(kind==="normal"&&decoded.code===issueCode())
    return {error:"Recipe input stickers belong to a separate input sheet. Select an input sheet."};
  if(selected==="bone-new"&&decoded.code!==issueCode())
    return {error:"A new input sheet must begin with the selected recipe input label ("+issueCode()+")."};
  const sheetId=kind==="normal"?"":selected==="bone-new"?
    "Bone-in manual #"+createCropKey().slice(-6):selected.slice(5);
  const entry=addLabel({barcode,kind,sheetId,source:"Manual barcode entry"});
  if(kind==="bone"&&selected.startsWith("bone:")){
    const position=$("manualInsert").value;
    if(position==="start"||position.startsWith("after:")){
      entries=entries.filter(x=>x!==entry);
      let index=0;
      if(position==="start"){
        index=entries.findIndex(x=>sourceKind(x)==="bone"&&x.sheetId===sheetId);
        if(index<0)index=entries.length;
      }else{
        const id=Number(position.slice(6));index=entries.findIndex(x=>x.id===id);
        index=index<0?entries.length:index+1;
      }
      entries.splice(index,0,entry);
    }
  }
  persist();render();
  if(kind==="bone"){
    $("manualSource").value="bone:"+sheetId;
    updateManualInsertionOptions();
  }
  return {entry};
}
// Green scan overlay uses BarcodeDetector bounding boxes. It is visual
// feedback only and never changes a decoded barcode, price, or weight.
let scanStageMarks=[];
let scanStageUrl="";
function scanStageHide(){
  const stage=$("scanStage");
  if(!stage)return;
  stage.hidden=true;
  $("scanStageMarkers").replaceChildren();
  scanStageMarks=[];
  if(scanStageUrl){URL.revokeObjectURL(scanStageUrl);scanStageUrl=""}
  $("scanStageImage").removeAttribute("src");
}
function beginScanStage(file,number,total){
  const stage=$("scanStage");
  stage.hidden=false;
  stage.dataset.state="detecting";
  $("scanStageFile").textContent=file.name;
  $("scanStageProgress").textContent="Photo "+number+" / "+total;
  $("scanStageStatus").textContent="Locating barcodes on this sheet…";
  $("scanStageMarkers").replaceChildren();
  scanStageMarks=[];
  $("scanStageSweep").className="scan-stage-sweep is-sweeping";
  if(scanStageUrl)URL.revokeObjectURL(scanStageUrl);
  scanStageUrl=URL.createObjectURL(file);
  $("scanStageImage").src=scanStageUrl;
}
function setScanStageCanvas(canvas){
  // Normalize orientation and dimensions to match BarcodeDetector coordinates.
  // The animation is deliberately limited to a small, local image preview.
  const scale=Math.min(1,900/Math.max(canvas.width,canvas.height));
  const mini=document.createElement("canvas");
  mini.width=Math.max(1,Math.round(canvas.width*scale));
  mini.height=Math.max(1,Math.round(canvas.height*scale));
  mini.getContext("2d").drawImage(canvas,0,0,mini.width,mini.height);
  const frame=$("scanStageImage");
  if(scanStageUrl){URL.revokeObjectURL(scanStageUrl);scanStageUrl=""}
  frame.src=mini.toDataURL("image/jpeg",.74);
}
function scanTargetPercent(region,canvas){
  const pad=Math.max(5,region.w*.07);
  const x=Math.max(0,region.x-pad),y=Math.max(0,region.y-pad);
  const right=Math.min(canvas.width,region.x+region.w+pad);
  const bottom=Math.min(canvas.height,region.y+region.h+pad);
  const pct=(n,d)=>Math.max(0,Math.min(100,100*n/d));
  return {left:pct(x,canvas.width),top:pct(y,canvas.height),
    width:pct(right-x,canvas.width),height:pct(bottom-y,canvas.height)};
}
function setScanTargets(regions,canvas){
  const layer=$("scanStageMarkers");layer.replaceChildren();
  scanStageMarks=regions.map((region,index)=>{
    const box=scanTargetPercent(region,canvas);
    const outline=document.createElement("span");
    outline.className="scan-stage-target is-waiting";
    outline.style.left=box.left+"%";outline.style.top=box.top+"%";
    outline.style.width=box.width+"%";outline.style.height=box.height+"%";
    outline.dataset.index=String(index);
    const indexTag=document.createElement("b");indexTag.className="scan-stage-label";
    indexTag.textContent=String(index+1);outline.append(indexTag);
    layer.append(outline);return outline;
  });
  $("scanStageProgress").textContent="0 / "+regions.length+" barcodes";
  $("scanStageStatus").textContent=regions.length?
    "Found "+regions.length+" barcode location"+(regions.length===1?"":"s")+". Checking each one…":
    "No barcode positions found. Trying the printed numbers…";
}
function setScanTargetState(index,state,barcode=""){
  const target=scanStageMarks[index];if(!target)return;
  target.className="scan-stage-target is-"+state;
  target.setAttribute("aria-label","Barcode "+(index+1)+" "+state);
  const count=scanStageMarks.filter(x=>x.className.includes("is-verified")||x.className.includes("is-review")).length;
  $("scanStageProgress").textContent=count+" / "+scanStageMarks.length+" checked";
  $("scanStageStatus").textContent=state==="active"?
    "Reading barcode "+(index+1)+" of "+scanStageMarks.length+"…":
    state==="verified"?"Verified: "+barcode:
    "Barcode "+(index+1)+" needs review"+(barcode?" · "+barcode:"");
}
function finishScanStage(message,wasProblem=false){
  const stage=$("scanStage");if(stage.hidden)return;
  $("scanStageSweep").className="scan-stage-sweep";
  stage.dataset.state=wasProblem?"review":"complete";
  const done=scanStageMarks.filter(x=>x.className.includes("is-verified")).length;
  const needs=scanStageMarks.filter(x=>x.className.includes("is-review")).length;
  $("scanStageProgress").textContent=scanStageMarks.length?
    done+" verified"+(needs?" · "+needs+" review":""):"Scan complete";
  $("scanStageStatus").textContent=message;
}

function imgPreview(job){
  const file=job.file;
  const item=document.createElement("div");item.className="photo-item";
  const pic=document.createElement("img");pic.alt="Selected photo preview";
  pic.src=URL.createObjectURL(file);pic.onload=()=>URL.revokeObjectURL(pic.src);
  const span=document.createElement("span");span.textContent=file.name;
  item.append(pic,span);return item;
}
function updatePhotoQueue(){
  $("photoQueue").replaceChildren();
  photos.forEach(job=>$("photoQueue").append(imgPreview(job)));
  $("scanBtn").disabled=!photos.length||scanning||!recipeConfig();
  $("clearPhotos").disabled=!photos.length||scanning;
}
function newSheetId(file){
  const stem=String(file.name||"photo").slice(0,40);
  return "Sheet "+stem+" #"+createCropKey().slice(-6);
}
function classifyPhotoBarcodes(barcodes){
  return barcodes.some(barcode=>decode(barcode).code===issueCode())?"bone":"normal";
}
function classifyPhotoRows(regions){
  // Only the recipe input and the first recipe output below it in the SAME
  // physical column form a bone-removal pair. All other output stickers stay
  // normal production, even when they appear later in scan order.
  const items=[...(regions||[])];
  const kinds=items.map(()=>"normal");
  const columns=new Map();
  items.forEach((region,index)=>{
    const column=Number(region.column)||1;
    if(!columns.has(column))columns.set(column,[]);
    columns.get(column).push({region,index});
  });
  for(const rows of columns.values()){
    rows.sort((a,b)=>
      (Number(a.region.row)||a.region.y+a.region.h/2||a.index)-
      (Number(b.region.row)||b.region.y+b.region.h/2||b.index));
    for(let i=0;i<rows.length;i++){
      const input=rows[i];
      if(decode(input.region.barcode).code!==issueCode())continue;
      kinds[input.index]="bone";
      for(let j=i+1;j<rows.length;j++){
        const next=rows[j];
        if(decode(next.region.barcode).code===issueCode())break;
        if(isOutputCode(decode(next.region.barcode).code)){
          kinds[next.index]="bone";
          break;
        }
      }
    }
  }
  return kinds;
}
function trailingBonePairSuggestion(records){
  // Never guess a reverse-order 6777 → 6780 pairing. Offer explicit
  // confirmation only for the adjacent finished label on the SAME photo.
  for(let i=records.length-1;i>=1;i--){
    const original=records[i];
    if(sourceKind(original)!=="bone"||decode(original.barcode).code!==issueCode()||
      !original.confirmed||!verifyProductionEntry(original).ok)continue;
    const later=records.slice(i+1).some(e=>sourceKind(e)==="bone"&&
      e.sheetId===original.sheetId&&decode(e.barcode).code!==issueCode());
    if(later)continue;
    const previous=records[i-1];
    const priorCode=decode(previous.barcode).code;
    if(sourceKind(previous)!=="normal"||!isOutputCode(priorCode)||
      previous.sheetId!==original.sheetId||
      previous.photoName!==original.photoName||
      !previous.confirmed||!verifyProductionEntry(previous).ok)continue;
    const originalWeight=verifyProductionEntry(original).grams;
    const finishedWeight=verifyProductionEntry(previous).grams;
    if(finishedWeight>originalWeight)continue;
    return {original,previous,originalWeight,finishedWeight,
      wastage:originalWeight-finishedWeight};
  }
  return null;
}
function acceptReverseBonePair(){
  const pair=trailingBonePairSuggestion(entries);
  if(!pair)return false;
  const message="Confirm these two stickers belong to the SAME piece of bone-in beef?\n"+
    "Recipe input: "+fmtKg(pair.originalWeight)+" kg\n"+
    "Finished "+decode(pair.previous.barcode).code+": "+fmtKg(pair.finishedWeight)+" kg\n"+
    "Bones / trimming: "+fmtKg(pair.wastage)+" kg\n"+
    "The other labels on this sheet will remain normal production.";
  if(!confirm(message))return false;
  pair.previous.kind="bone";
  pair.previous.sheetId=pair.original.sheetId;
  pair.previous.source="Operator confirmed reverse-order bone-in pairing";
  // Normalize calculation order: original must be first for any bone-in batch.
  entries=entries.filter(e=>e!==pair.previous);
  const index=entries.indexOf(pair.original);
  entries.splice(index+1,0,pair.previous);
  persist();render();
  return true;
}

async function chooseProductionSheetCrop(list){
  const selected=[...(list||[])].filter(f=>f.type.startsWith("image/"));
  const prepared=[];
  for(const file of selected){
    if(!window.SheetCropEditor?.open){
      prepared.push(file);continue;
    }
    const choice=await window.SheetCropEditor.open({
      source:file,title:"Choose full sheet or crop before Production Paper scan",
      details:file.name+" · Scan all labels or focus on one selected label",
      allowWhole:true,cropLabel:"Crop selected area & scan"
    });
    if(!choice)continue;
    const selections=choice.mode==="multi"?choice.crops:[choice];
    const sharedSheetId=choice.mode==="multi"?newSheetId(file):"";
    for(const area of selections){
      const scanFile=area.file||file;
      photoSelectionMeta.set(scanFile,{original:file,rect:area.rect,
        rotatedRect:area.rotatedRect||area.rect,rotation:area.rotation||0,
        sharedSheetId});
      prepared.push(scanFile);
    }
  }
  if(prepared.length)addPhotos(prepared);
}
function addPhotos(files){
  let count=0;
  for(const file of files){
    if(file.type.startsWith("image/")&&photos.length<30&&!scannedPhotoKeys.has(photoKey(file))){
      const meta=photoSelectionMeta.get(file)||{
        original:file,rect:{x:0,y:0,w:1,h:1}};
      photos.push({file,sheetId:meta.sharedSheetId||newSheetId(file),
        originalFile:meta.original,baseRect:meta});
      count++;
    }
  }
  updatePhotoQueue();
  if(count){
    show("scanMsg","Scanning "+count+" photo"+(count===1?"":"s")+"…");
    void scanPhotos();
  }else show("scanMsg","Photo already scanned.","warn");
}
function createScaledCanvas(bitmap,maxDimension=2600){
  const scale=Math.min(1,maxDimension/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement("canvas");canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  canvas.getContext("2d",{willReadFrequently:true}).drawImage(bitmap,0,0,canvas.width,canvas.height);
  return canvas;
}
function crop(canvas,x,y,w,h){const c=document.createElement("canvas");c.width=Math.max(1,Math.floor(w));c.height=Math.max(1,Math.floor(h));c.getContext("2d",{willReadFrequently:true}).drawImage(canvas,x,y,w,h,0,0,c.width,c.height);return c;}
function nearby(a,b){const dx=(a.x+a.w/2)-(b.x+b.w/2);const dy=(a.y+a.h/2)-(b.y+b.h/2);return Math.hypot(dx,dy)<Math.max(20,Math.min(a.w,b.w)*.32)}
// Production sheets are read column-wise: finish the current column from
// top to bottom, then move left-to-right to the next column. BarcodeDetector
// returns an arbitrary/row-major order, so cluster detections by horizontal
// position before sorting each column vertically.
function medianNumber(values){
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(!sorted.length)return 0;
  const middle=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[middle]:(sorted[middle-1]+sorted[middle])/2;
}
// A physical sheet is scanned column-by-column, not row-by-row. Group using
// barcode centre positions with a width-aware tolerance so modestly staggered
// labels remain in the same column. Keep a median anchor to avoid centroid
// drift when several labels are slightly offset.
function orderBarcodeRegions(regions,canvasWidth=0){
  const items=[...(regions||[])].filter(r=>
    Number.isFinite(Number(r.x))&&Number.isFinite(Number(r.y))&&
    Number(r.w)>0&&Number(r.h)>0);
  if(items.length<2)return items.map((region,index)=>({...region,column:1,row:index+1,scanOrder:index+1}));
  const medianWidth=medianNumber(items.map(r=>Number(r.w)))||40;
  const columns=[];
  const byX=[...items].sort((a,b)=>(a.x+a.w/2)-(b.x+b.w/2));
  for(const region of byX){
    const center=region.x+region.w/2;
    let best=null,bestDistance=Infinity;
    for(const column of columns){
      const distance=Math.abs(center-column.center);
      const tolerance=Math.max(24,medianWidth*1.2,
        (Number(region.w)||medianWidth)*.9,Number(canvasWidth)*.012);
      if(distance<=tolerance&&distance<bestDistance){
        best=column;bestDistance=distance;
      }
    }
    if(!best){best={center,centers:[],members:[]};columns.push(best);}
    best.members.push(region);
    best.centers.push(center);
    best.center=medianNumber(best.centers);
  }
  columns.sort((a,b)=>a.center-b.center);
  const ordered=[];
  for(let columnIndex=0;columnIndex<columns.length;columnIndex++){
    const members=[...columns[columnIndex].members].sort((a,b)=>
      (a.y+a.h/2)-(b.y+b.h/2)||(a.x+a.w/2)-(b.x+b.w/2));
    members.forEach((region,rowIndex)=>ordered.push({
      ...region,column:columnIndex+1,row:rowIndex+1,scanOrder:ordered.length+1
    }));
  }
  return ordered;
}
async function detectAll(canvas){
  if(!("BarcodeDetector" in window))return [];
  const detector=new BarcodeDetector({formats:["ean_13"]});
  const results=[];
  async function run(x,y,w,h){
    try{
      const img=(x===0&&y===0&&w===canvas.width&&h===canvas.height)?canvas:crop(canvas,x,y,w,h);
      const found=await detector.detect(img);
      for(const q of found){
        const value=q.rawValue.replace(/\s/g,"");
        if(!/^\d{13}$/.test(value))continue;
        const rect=q.boundingBox||{x:0,y:0,width:w,height:h};
        const p={barcode:value,x:x+rect.x,y:y+rect.y,w:rect.width,h:rect.height};
        if(!results.some(r=>r.barcode===p.barcode&&nearby(r,p)))results.push(p);
      }
    }catch(_){}
  }
  await run(0,0,canvas.width,canvas.height);
  for(const grid of [2,3]){
    const tileW=canvas.width*(grid===2?.64:.46),tileH=canvas.height*(grid===2?.64:.46);
    const starts=grid===2?[0,.36]:[0,.27,.54];
    for(const xx of starts)for(const yy of starts){
      const x=Math.floor(xx*canvas.width),y=Math.floor(yy*canvas.height);
      const w=Math.min(canvas.width-x,Math.ceil(tileW)),h=Math.min(canvas.height-y,Math.ceil(tileH));
      if(w>30&&h>30)await run(x,y,w,h);
    }
    if(results.length>30)break;
  }
  return orderBarcodeRegions(results,canvas.width);
}
// Crop by the barcode's position, not the whole sticker sheet.
// AlHelli's price, weight and barcode appear in separate consistent rows.
// A neighboring sticker must never contribute its values to this barcode.
function photoRegion(canvas,r){
  const width=Math.max(r.w,85);
  const x=Math.max(0,Math.floor(r.x-width*.32));
  const y=Math.max(0,Math.floor(r.y-width*1.15));
  const right=Math.min(canvas.width,Math.ceil(r.x+width*2.62));
  const bottom=Math.min(canvas.height,Math.ceil(r.y+r.h+width*.05));
  return crop(canvas,x,y,Math.max(1,right-x),Math.max(1,bottom-y));
}
function fieldRegion(canvas,r,which){
  const width=Math.max(r.w,85);
  // [relative x, relative y, relative width, relative height]
  const offsets={
    weight:[.24,-.50,1.00,.43],
    unit:[1.33,-.50,1.22,.43],
    printed:[1.30,-.06,1.25,.52]
  };
  const [dx,dy,dw,dh]=offsets[which];
  const x=Math.max(0,Math.floor(r.x+dx*width));
  const y=Math.max(0,Math.floor(r.y+dy*width));
  const right=Math.min(canvas.width,Math.ceil(r.x+(dx+dw)*width));
  const bottom=Math.min(canvas.height,Math.ceil(r.y+(dy+dh)*width));
  return crop(canvas,x,y,Math.max(1,right-x),Math.max(1,bottom-y));
}
function readUniqueDecimal(text){
  const found=[...String(text||"").replace(/,/g,".").matchAll(/(?:^|[^\d])(\d{1,2}\.\d{3})(?!\d)/gm)].map(x=>x[1]);
  const unique=[...new Set(found)];
  return unique.length===1?unique[0]:"";
}
function shouldAutoConfirm(entry,cropped,confidenceCount){
  return Boolean(cropped&&confidenceCount===3&&verify(entry).ok);
}
async function readFieldsForBarcode(worker,canvas,region,decoded){
  const fields={weight:"",unit:"",printed:"",ocrProduct:null,autoReady:false};
  let good=0;
  for(const kind of ["weight","unit","printed"]){
    try{
      const result=await worker.recognize(fieldRegion(canvas,region,kind));
      const value=readUniqueDecimal(result.data.text||"");
      const confidence=Number(result.data.confidence);
      if(value){
        fields[kind]=value;
        if(!Number.isFinite(confidence)||confidence>=60)good++;
      }
    }catch(_){}
  }
  if(shouldAutoConfirm({barcode:region.barcode,...fields},true,good)){
    fields.autoReady=true;fields.unitSource="label";return fields;
  }
  if(!fields.unit && good>=2){
    const filled=fillCatalogUnit(decoded,{barcode:region.barcode,...fields});
    if(filled.unitSource==="catalog"){
      fields.unit=filled.unit;fields.unitSource="catalog";fields.autoReady=true;
      return fields;
    }
  }
  // Unclear text is a review exception. Never auto-approve from an estimate.
  try{
    const result=await worker.recognize(photoRegion(canvas,region));
    const hint=ocrFields(result.data.text||"",decoded);
    fields.ocrProduct=hint.ocrProduct;
    if(verify({barcode:region.barcode,...hint}).ok){
      for(const kind of ["weight","unit","printed"])
        if(!fields[kind])fields[kind]=hint[kind];
    }
  }catch(_){}
  if(!fields.unit){
    const filled=fillCatalogUnit(decoded,{barcode:region.barcode,...fields});
    if(filled.unitSource==="catalog"){fields.unit=filled.unit;fields.unitSource="catalog"}
  }
  if(fields.unit&&!fields.unitSource)fields.unitSource="label";
  return fields;
}

function ocrFields(text,decoded){
  const normalized=text.replace(/,/g,".");
  const nums=[...normalized.matchAll(/(^|[^\d])(\d{1,2}\.\d{3})(?!\d)/gm)].map(x=>x[2]);
  const values=nums.map(x=>({s:x,n:fixed3(x)}));
  const matched=supportedRates(decoded.code).flatMap(rate=>
    values.filter(v=>v.n>=5&&v.n<=10000&&v.n%5===0&&
      roundedPrice(v.n,rate)===decoded.price&&
      encodeFromPrinted(decoded.code,v.n,rate)===decoded.barcode)
      .map(v=>({weight:v.n,rate})));
  const weightSet=[...new Set(matched.map(v=>v.weight))];
  const weight=weightSet.length===1?fmtKg(weightSet[0]):"";
  const rateCandidates=supportedRates(decoded.code).filter(rate=>values.some(v=>v.n===rate));
  const rate=rateCandidates.length===1?fmtMoney(rateCandidates[0]):"";
  const printed=values.some(v=>v.n===decoded.price)?fmtMoney(decoded.price):"";
  const minHint=/\bMIN(CED)?\b|MIN\s+KG/i.test(text);
  const bonelessHint=/W\s*[/\\]?\s*OUT\s*BONE|WITHOUT\s+BONE/i.test(text);
  const withBoneHint=/W\s*[/\\]?\s*BON\b|WITH\s+BONE/i.test(text)&&!bonelessHint;
  return {weight,unit:rate,printed,ocrProduct:minHint&&!bonelessHint?"6780":bonelessHint&&!minHint?"6781":withBoneHint&&!minHint?"6777":null};
}
let loadOCRPromise=null;
async function loadOCR(){
  if(window.Tesseract)return window.Tesseract;
  if(!loadOCRPromise)loadOCRPromise=new Promise((resolve,reject)=>{
    const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    script.onload=()=>window.Tesseract?resolve(window.Tesseract):reject(new Error("OCR library unavailable"));
    script.onerror=()=>reject(new Error("OCR library could not load. An internet connection is required."));
    document.head.append(script);
  });
  return loadOCRPromise;
}
async function recropProductionLabel(entry){
  const original=sourceSheets.get(entry.sheetId);
  if(!original?.url||!window.SheetCropEditor?.open){
    show("scanMsg","Original sheet is unavailable in this session. Attach a new close-up photo instead.","warn");
    return;
  }
  const result=await window.SheetCropEditor.open({
    source:original.url,
    title:"Locate barcode "+entry.barcode+" on the sheet",
    initialRegion:entry.sheetBox||null,
    barcodeRegion:entry.barcodeBox||null,
    details:"Detected: "+entry.barcode+" · Weight "+(entry.weight||"not detected")+
      " kg · Unit "+(entry.unit||"not detected")+
      " BD/kg · Total "+(entry.printed||"not detected")+" BD",
    cropLabel:"Use this crop & reread values"
  });
  if(!result||!entries.includes(entry))return;
  const wasRead=await readLabelCloseup(result.file,entry);
  if(wasRead&&entries.includes(entry)){
    entry.sheetBox=result.rect;
    persist();render();
    show("scanMsg","Selected crop applied to barcode "+entry.barcode+
      ". Recheck the printed weight, unit price and total before saving the paper.");
  }
}
async function readLabelCloseup(file,entry){
  const known=decode(entry.barcode);
  if(known.error){show("scanMsg","Invalid barcode.","warn");return}
  show("scanMsg","Checking photo…");
  let worker=null;
  try{
    if("BarcodeDetector" in window){
      try{
        const bitmap=await createImageBitmap(file);
        const found=await(new BarcodeDetector({formats:["ean_13"]})).detect(bitmap);bitmap.close();
        const visible=found.map(x=>String(x.rawValue).replace(/\s/g,"")).filter(x=>!decode(x).error);
        if(visible.length>1||visible.length===1&&visible[0]!==entry.barcode){
          show("scanMsg","Crop contains a different barcode or multiple stickers. Select this sticker only.","warn");return false;
        }
      }catch(_){}
    }
    await attachLabelFromFile(file,entry);
    worker=await(await loadOCR()).createWorker("eng");
    const result=await worker.recognize(file);
    const textFields=ocrFields(result.data.text||"",known);
    Object.assign(entry,matchPrintedOCR(entry,textFields));
    entry.photoName=file.name;
    persist();render();
    show("scanMsg",entry.ocrConflict?"Photo/barcode mismatch.":"",entry.ocrConflict?"warn":"");
    return true;
  }catch(err){show("scanMsg","Photo reading failed: "+err.message,"warn");return false}
  finally{if(worker)try{await worker.terminate()}catch(_){}}
}

function fallbackBarcodesFromText(text){
  const out=[];const regexp=/9[\s:|]*667(77|80|81)(\d)[\s:|]*(\d{6})/g;let m;
  while((m=regexp.exec(text))!==null){const value="9667"+m[1]+m[2]+m[3];if(!decode(value).error&&!out.includes(value))out.push(value)}
  return out;
}
async function scanPhotos(){
  if(!recipeConfig()){show("scanMsg","Select a Product Recipe before scanning labels.","warn");return}
  if(!photos.length||scanning)return;
  scanning=true;
  const batch=photos.splice(0,photos.length);
  $("scanBtn").textContent="Scanning…";updatePhotoQueue();
  let added=0,ready=0,review=0,ocrChecks=0,worker=null,errors=0,orderingWarning=false;
  try{
    for(let i=0;i<batch.length;i++){
      const {file,sheetId,originalFile=file,baseRect={x:0,y:0,w:1,h:1}}=batch[i];
      if(!sourceSheets.has(sheetId)){
        sourceSheets.set(sheetId,{url:URL.createObjectURL(originalFile),
          baseRect,name:originalFile.name});
      }
      const countBeforePhoto=added;
      beginScanStage(file,i+1,batch.length);
      show("scanMsg","Scanning "+(i+1)+"/"+batch.length+"…");
      let bitmap=null;
      try{
        bitmap=await createImageBitmap(file);
        const canvas=createScaledCanvas(bitmap);bitmap.close();bitmap=null;
        setScanStageCanvas(canvas);
        const regions=await detectAll(canvas);
        setScanTargets(regions,canvas);
        const perLabelKinds=classifyPhotoRows(regions);
        if(!regions.length){
          // OCR fallback is not the primary scanning path. A correctly read 13
          // digit number still uses the barcode catalog to resolve its weight.
          try{
            if(!worker)worker=await(await loadOCR()).createWorker("eng");
            const text=(await worker.recognize(canvas)).data.text||"";
            const codes=fallbackBarcodesFromText(text);
            // Without detected positions, OCR alone cannot reliably pair
            // originals and finished labels on a bone-in sticker sheet.
            if(classifyPhotoBarcodes(codes)==="bone"){
              errors++;orderingWarning=true;
              show("scanMsg","Recipe input found, but label order is unclear. Rescan the sheet.","warn");
            }else{
              for(const code of codes){
                const entry=addLabel({barcode:code,kind:"normal",sheetId,photoName:file.name,source:"OCR barcode fallback"});
                added++;if(entry.confirmed)ready++;else review++;
              }
            }
          }catch(err){errors++}
        }else{
          for(let j=0;j<regions.length;j++){
            const region=regions[j],decoded=decode(region.barcode);
            setScanTargetState(j,"active");
            if(decoded.error){
              setScanTargetState(j,"review",region.barcode);
              continue;
            }
            // PRIMARY: Add barcode and catalog-derived weight before OCR starts.
            const entry=addLabel({barcode:region.barcode,kind:perLabelKinds[j],sheetId,photoName:file.name,source:"Barcode + 5 g catalog",sheetColumn:region.column,sheetRow:region.row,sheetOrder:region.scanOrder});
            if(window.SheetCropEditor?.mapScanRect){
              const editor=window.SheetCropEditor;
              entry.sheetBox=editor.mapScanRect(
                editor.barcodeRegion(region,canvas.width,canvas.height),baseRect);
              entry.barcodeBox=editor.mapScanRect({
                x:region.x/canvas.width,y:region.y/canvas.height,
                w:region.w/canvas.width,h:region.h/canvas.height
              },baseRect);
            }
            // Crop directly from the detected BARCODE position. Never use the
            // barcode digits as an image key because different stickers repeat.
            try{
              const cropped=await croppedLabelBlob(canvas,region,regions);
              if(cropped)await keepLabelCrop(entry,cropped);
            }catch(err){errors++}
            added++;
            if(entry.confirmed)ready++;else review++;
            show("scanMsg","Scanning "+(i+1)+"/"+batch.length+" · "+(j+1)+"/"+regions.length+" labels…");
            // Scan the crop even when barcode-only lookup is ambiguous or the
            // rate is new. OCR may identify weight, rate and total on THIS label.
            try{
              if(!worker)worker=await(await loadOCR()).createWorker("eng");
              const fields=await readFieldsForBarcode(worker,canvas,region,decoded);
              const wasConfirmed=entry.confirmed;
              const verified=matchPrintedOCR(entry,fields);
              Object.assign(entry,verified);
              if(entry.ocrChecked)ocrChecks++;
              if(wasConfirmed&&!entry.confirmed){ready--;review++}
              else if(!wasConfirmed&&entry.confirmed){review--;ready++}
              persist();render();
            }catch(err){
              // OCR failure does not invalidate a uniquely decoded known label,
              // but ambiguous prices stay pending for manual printed-value review.
              errors++;
            }
            setScanTargetState(j,entry.confirmed?"verified":"review",region.barcode);
          }
        }
        if(added>countBeforePhoto)scannedPhotoKeys.add(photoKey(file));
        finishScanStage(regions.length?
          "Finished checking detected barcode locations. Review the label count before saving.":
          "Barcode positions were not available. OCR fallback may have found label numbers.",false);
      }catch(err){
        errors++;
        finishScanStage("Could not finish reading this sheet: "+err.message,true);
        show("scanMsg","Unable to scan "+file.name+": "+err.message,"warn");
      }
      finally{bitmap?.close?.()}
    }
  }finally{
    if(worker)try{await worker.terminate()}catch(_){}
    scanning=false;$("scanBtn").textContent="Retry queued photos";updatePhotoQueue();render();
    show("scanMsg",added?
      added+" scanned · "+ready+" verified"+(review?" · "+review+" review":"")+
      (orderingWarning?" · 6777 order unclear, rescan photo":"")+
      (errors?" · "+errors+" reading warnings":""):
      orderingWarning?"Input order unclear. Rescan photo.":"No valid barcodes found.",
      !added||errors||review?"warn":"");

    // The green overlay is only a live progress view; never leave a completed
    // full-size scan image on the page. The label cards/results remain intact.
    scanStageHide();
    if(photos.length)void scanPhotos();
  }
}

function td(text){const e=document.createElement("td");e.textContent=String(text);return e}
function tr(values){const e=document.createElement("tr");values.forEach(v=>e.append(td(v)));return e}
function padPaperRows(body,rows,minRows=10){
  body.replaceChildren();
  for(const record of rows)body.append(tr(record));
  for(let i=rows.length;i<minRows;i++)body.append(tr(["","","",""]));
}
function preparePaper(){
  const p=paperState();
  if(p.error)return;
  $("ppPlant").textContent=$("plant").value||"SEEF ARAD";
  const rawDate=$("date").value;
  const dateParts=/^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDate);
  $("ppDate").textContent=dateParts?dateParts[3]+"/"+dateParts[2]+"/"+dateParts[1]:(rawDate||"  /  /  ");
  $("ppStaff").textContent=$("staff").value||"";
  $("ppReference").textContent=$("reference").value||"";
  const recipe=recipeConfig(),issue=recipe?.issue||{code:"6777",name:"Pakistani Beef With Bone"};
  padPaperRows($("ppIssueRows"),[[issue.code,issue.name,"kg",fmtKg(p.original)]],10);
  const grn=[];
  for(const item of (p.outputs||[]))if(item.weight>0)grn.push([item.code,item.name,"kg",fmtKg(item.weight)]);
  if(p.waste>0)grn.push(["","Wastage for Meat","kg",fmtKg(p.waste)]);
  padPaperRows($("ppGrn"),grn,9);
}
function exportCsv(){
  const p=paperState();if(p.error)return;
  const table=[["item","barcode","weight_kg","unit_BD_per_kg","total_BD","source","sheet","column","row","scan_order"]];
  for(const e of entries){const v=verifyProductionEntry(e);table.push([v.info.code,e.barcode,fmtKg(v.grams),v.unit===null?"":fmtMoney(v.unit),v.printed===null?"":fmtMoney(v.printed),sourceKind(e),e.sheetId||"",e.sheetColumn||"",e.sheetRow||"",e.sheetOrder||""])}
  table.push(["Recipe Issue "+issueCode(),"",fmtKg(p.original),"","","combined",""]);
  table.push(["Wastage","",fmtKg(p.waste),"","","input-output",""]);
  const csv=table.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
  const a=document.createElement("a");a.href=url;a.download="meat-production-verified-"+($("date").value||"paper")+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
$("cropClose").addEventListener("click",closeEntryPreview);
$("cropDialog").addEventListener("click",e=>{if(e.target===$("cropDialog"))closeEntryPreview()});
$("sheetPhotos").addEventListener("change",e=>{
  const files=[...e.target.files];e.target.value="";
  void chooseProductionSheetCrop(files);
});
$("cameraPhoto").addEventListener("change",e=>{
  const files=[...e.target.files];e.target.value="";
  void chooseProductionSheetCrop(files);
});
$("scanBtn").addEventListener("click",scanPhotos);
$("clearPhotos").addEventListener("click",()=>{photos.splice(0);updatePhotoQueue();show("scanMsg","")});
$("addLabel").addEventListener("click",()=>{
  const form=$("manualBarcodeForm");
  form.hidden=!form.hidden;
  $("manualBarcodeError").textContent="";
  if(!form.hidden)$("manualBarcode").focus();
});
$("acceptReversePair").addEventListener("click",acceptReverseBonePair);
$("manualSource").addEventListener("change",updateManualInsertionOptions);
$("manualBarcodeForm").addEventListener("submit",event=>{
  event.preventDefault();
  const raw=$("manualBarcode").value.replace(/\s/g,"");
  const decoded=decode(raw);
  if(decoded.error){$("manualBarcodeError").textContent=decoded.error;return}
  // A valid old/new/unknown-price code can be queued for manual review.
  const result=insertManualEntry(raw);
  if(result.error){$("manualBarcodeError").textContent=result.error;return}
  $("manualBarcode").value="";
  $("manualBarcodeError").textContent="";
  $("manualBarcodeForm").hidden=true;
});
$("cancelManualBarcode").addEventListener("click",()=>{
  $("manualBarcodeForm").hidden=true;$("manualBarcodeError").textContent="";
  $("manualBarcode").value="";
});
$("clearLabels").addEventListener("click",()=>{
  if(entries.length&&!confirm("Start a new production paper and clear all labels?"))return;
  clearAllCrops(entries);entries=[];photos.splice(0);scannedPhotoKeys.clear();
  clearSourceSheets();scanStageHide();persist();render();updatePhotoQueue();
  show("scanMsg","");
});
// Preview, saving, and optional PDF export are handled by paper-store.js.
function paperSnapshot(){
  const state=paperState();
  if(scanning)throw new Error("Wait for scanning to finish.");
  if(state.error)throw new Error(state.error);
  const date=$("date").value;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error("Select a production date.");
  const labels=entries.map(e=>{
    const v=verifyProductionEntry(e);
    if(!e.confirmed||!v.ok)throw new Error("An unverified barcode remains.");
    return {barcode:e.barcode,product_code:v.info.code,product_name:productName(v.info.code),
      weight_grams:v.grams,unit_price_fils:v.unit,price_fils:v.printed,
      source:sourceKind(e),sheet_id:String(e.sheetId||"").slice(0,100),
      sheet_column:e.sheetColumn||null,sheet_row:e.sheetRow||null,sheet_order:e.sheetOrder||null};
  });
  const finishedValue=labels.filter(e=>finishedCode(e.product_code)).reduce((n,e)=>n+(e.price_fils||0),0);
  return {
    production_date:date,plant:$("plant").value.trim()||"Seef Arad / Meat",
    staff_name:$("staff").value.trim(),paper_reference:$("reference").value.trim(),
    issue_weight_grams:state.original,minced_weight_grams:state.m,
    boneless_weight_grams:state.b,wastage_weight_grams:state.waste,
    finished_value_fils:finishedValue,label_count:labels.length,
    label_details:labels.map(label=>({...label,recipe:{issue:recipeConfig()?.issue||{code:"6777",name:"Pakistani Beef With Bone"},outputs:outputItems()}}))
  };
}

window.MeatProductionApp={paperSnapshot,preparePaper,paperState};
window.MeatProductionChecks={decode,priceVerifier,checkDigit,roundedPrice,fixed3,verify,readUniqueDecimal,ocrFields,photoRegion,fieldRegion,shouldAutoConfirm,encodeFromPrinted,fillCatalogUnit,catalogFromBarcode,fromBarcode,matchPrintedOCR,addLabel,totals,paperState,preparePaper,padPaperRows,labelCropBounds,buildRow,keepLabelCrop,productionCalculation,insertManualEntry,groupBoneSheetRows,appendBoneReviewGroup,classifyPhotoBarcodes,classifyPhotoRows,orderBarcodeRegions,trailingBonePairSuggestion,acceptReverseBonePair,addPhotos,scanTargetPercent,setScanTargets,setScanTargetState,beginScanStage,finishScanStage,scanStageHide};
window.addEventListener("meat-recipe-changed",event=>{selectedRecipe=event.detail||null;render();});
const now=new Date();$("date").value=now.getFullYear()+"-"+String(now.getMonth()+1).padStart(2,"0")+"-"+String(now.getDate()).padStart(2,"0");
startBlankSheet();render();updatePhotoQueue();
})();