import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import {encode} from "fast-png";
import { adjust, fit, grip, pixels } from "../lib/crop-frame.ts";
import { learningPriceVerifier } from "../lib/barcode-learning-core.ts";

test("portrait and panorama fit with correct touch margins",()=>{
  assert.deepEqual(fit({width:1000,height:2000},{width:400,height:500}),{x:75,y:0,width:250,height:500});
  assert.deepEqual(fit({width:2000,height:1000},{width:400,height:500}),{x:0,y:150,width:400,height:200});
});
test("corners and edges clamp; center moves without changing the crop",()=>{
  const photo={width:1000,height:2000}, rect={x:100,y:300,width:700,height:1200};
  assert.deepEqual(adjust(rect,photo,grip(rect,100,300),9999,9999,80),{x:720,y:1420,width:80,height:80});
  assert.deepEqual(adjust(rect,photo,grip(rect,800,600),990,500,80),{...rect,width:900});
  assert.deepEqual(adjust(rect,photo,grip(rect,400,600),-990,5000,80),{...rect,x:0,y:800});
  assert.deepEqual(pixels({x:10.7,y:0,width:989.3,height:2000},photo),{originX:11,originY:0,width:989,height:2000});
});

const stubs={
  "expo-file-system":"export class File {constructor(uri){this.uri=uri} delete(){globalThis.fixture?.deleted?.push(this.uri)} async bytes(){globalThis.fixture.onBytes?.();return globalThis.fixture.png}}",
  "@react-native-ml-kit/barcode-scanning":"export default {scan:uri=>globalThis.fixture.scan(uri)}",
  "@react-native-ml-kit/text-recognition":"export default {recognize:()=>globalThis.fixture.read()}",
  "expo-image-manipulator":`
    export const SaveFormat={JPEG:'jpeg',PNG:'png'};
    export const ImageManipulator={manipulate:()=>globalThis.fixture.context()};
    export const manipulateAsync=async (uri,actions)=>{
      const action=actions[0];
      globalThis.fixture.transforms?.push({uri,actions});
      if(action?.crop && globalThis.fixture.failCrop) throw new Error("crop failed");
      if(uri==="sheet" && action?.resize && globalThis.fixture.fast){
        const factor=action.resize.height?action.resize.height/1600:action.resize.width/1200;
        return {uri:uri+"/resized",width:Math.round(1200*factor),height:Math.round(1600*factor)};
      }
      return ({
      uri:uri+(action?.rotate?"/rotate"+action.rotate:action?.crop?"/crop":""),
      width:globalThis.fixture.smallCrop && action?.crop?650:2000,height:globalThis.fixture.smallCrop && action?.crop?400:1200
    });}
  `
};
const hooks=registerHooks({resolve(spec,ctx,next){
  if(stubs[spec]) return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(stubs[spec])};
  return next(["./label-crop","./sheet-vision","./native-sticker-fields","./vision-photo","./sticker-fields","./smart-scan","./sheet-rotation-cache","./barcode-learning-core","./production-core","./production-batch"].includes(spec)?spec+".ts":spec,ctx);
}});
const {scanAndCropSheetLabels,recoveryWindows,retryAt,rescanLabel,completeStickerCoverage,stickerCheckSizes,stickerCandidates}=await import("../lib/barcode-sheet.ts");
const {verifiedReading}=await import("../lib/production-core.ts");
const {groupPapers}=await import("../lib/production-batch.ts");
const {numberLabels}=await import("../lib/review-display.ts");
const {inspectRead,scanEntry}=await import("../lib/scan-status.ts");
const {recoverSticker,suggestSticker,applySuggestion,printedEans}=await import("../lib/smart-scan.ts");
const {readStickerDetail}=await import("../lib/barcode-sheet.ts");
hooks.deregister();

const raw="966777"+learningPriceVerifier(3500)+"03500";
const barcode=raw+(10-[...raw].reduce((s,c,i)=>s+Number(c)*(i%2?3:1),0)%10)%10;
const recipe={issue:{code:"6777"},outputs:[],priceVersions:{"6777":[{id:"a",unitPriceFils:3500,weightStepGrams:1,roundingFils:5,barcodePrefix:"966777",patternMode:"price5_verified"}]}};
const good="WEIGHT 1.000 KG UNIT PRICE 3.500";
test("barcode alone or contradictory sticker cannot short circuit OCR",()=>{
  assert.equal(verifiedReading(barcode,recipe,""),false);
  assert.equal(verifiedReading(barcode,recipe,"WEIGHT 2.000 KG"),false);
  assert.equal(verifiedReading(barcode,recipe,good),true);
});

async function run(text,{include=true,stop=99,vertical=false,skipOcr=false,recover,scan,progress,failCrop=false,visual=false,png,checkStickers,deleted,metrics,smallCrop,transforms,fast=false,fastRecover,onBytes}={}) {
  let reads=0,tiles=0,releases=0;
  globalThis.fixture={
    png,deleted,smallCrop,transforms,onBytes,fast,failCrop,scan:scan ?? (uri=>uri==="sheet" ? [300,600,900].map(y=>({rawValue:barcode,format:32,boundingBox:{x:300,y,width:vertical?50:150,height:vertical?150:50}})) : []),
    read:()=>{reads++;const result=typeof text==="function"?text(reads):text;return typeof result==="string"?{text:result}:result},
    context:()=>{
      let width=1200,height=1600,scaled=false,region;
      return {
        crop(rect){region=rect;width=rect.width;height=rect.height;return this},
        resize(size){height=Math.round(height*size.width/width);width=size.width;scaled=true;return this},
        release(){releases++},
        async renderAsync(){return {release(){releases++},async saveAsync(){globalThis.fixture.region={...region,widthOut:width,heightOut:height};return {uri:scaled?"zoom":"tile",width,height}}}}
      };
    }
  };
  try {
    const labels=await scanAndCropSheetLabels("sheet",1200,1600,progress,undefined,1,{
      visualRecovery:visual,checkStickers,metrics,recover,fastScan:fast,fastRecover,skipOcr:()=>skipOcr,accept:(code,t)=>verifiedReading(code,recipe,t),include:typeof include==="function"?include:()=>include,cancelled:()=>tiles>=stop,tile:n=>{tiles=n}
    });
    return {labels,reads,tiles,releases};
  } finally {delete globalThis.fixture}
}
test("three readable stickers use three OCR calls with all nine detection tiles",async()=>{
  const result=await run(good);
  assert.equal(result.tiles,9);
  assert.equal(result.reads,3);
  assert.equal(result.releases,28); // source and bitmap + 13 contexts and their rendered tiles
  assert.deepEqual(result.labels.map(l=>l.row),[1,2,3]);
});
test("uncertain readings retain all orientation retries",async()=>{
  assert.equal((await run("")).reads,24);
});
test("exclude without OCR; cancelling releases bitmap and returns no partial set",async()=>{
  const excluded=await run(good,{include:false});
  assert.equal(excluded.labels.length,3);
  assert.equal(excluded.reads,0);
  assert.deepEqual(await run(good,{stop:2}),{labels:[],reads:0,tiles:2,releases:6});
});

test("verified retry uses OCR text but never displays the sideways or inverted retry",async()=>{
  for(const attempt of [2,3,4]){
    const result=await run(n=>n%attempt===0?good:"");
    assert.equal(result.reads,attempt*3);
    for(const label of result.labels){
      assert.equal(label.ocrText,good);
      assert.equal(label.photoUri,"sheet/crop");
    }
  }
});
test("sideways OCR noise cannot rotate an upright sticker when all attempts fail",async()=>{
  const result=await run(n=>n%8===2?"sideways".repeat(100):"");
  assert.equal(result.reads,24);
  assert.ok(result.labels.every(l=>l.photoUri==="sheet/crop"));
});
test("vertical geometry and strong opposite-side text select aligned crops",async()=>{
  const sideways=await run(good,{vertical:true});
  assert.ok(sideways.labels.every(l=>l.photoUri==="sheet/rotate90/crop"));
  const reversed=await run(n=>n%5===0?good:"");
  assert.ok(reversed.labels.every(l=>l.photoUri==="sheet/rotate180/crop"));
});

test("barcode fast path retains review crops and does zero text recognition",async()=>{
  const result=await run("",{skipOcr:true});
  assert.equal(result.reads,0);
  assert.equal(result.labels.length,3);
  assert.ok(result.labels.every(l=>l.photoUri==="sheet/crop" && l.ocrText===""));
});

const owners=new Map([["6777",recipe]]);
const saved=new Set(["6777","6780"]);
function codeFor(plu){
  const data="96"+plu+raw.slice(6);
  return data+(10-[...data].reduce((sum,d,i)=>sum+Number(d)*(i%2?3:1),0)%10)%10;
}
function box(y,value=barcode,x=100,width=200,height=40){
  return {format:32,rawValue:value,boundingBox:{x,y,width,height}};
}
test("only completed and verified readings turn green",()=>{
  const hit={barcode,photoUri:"crop",ocrText:good};
  assert.equal(inspectRead(hit,owners,saved,false).state,"reading");
  assert.equal(inspectRead(hit,owners,saved,true).state,"verified");
  for(const change of [{photoUri:""},{ocrText:"WEIGHT 2.000 KG"},{barcode:"9667"},{issue:"Conflicting reads"}])
    assert.equal(inspectRead({...hit,...change},owners,saved,true).state,"review");
  const mixed={...recipe,priceVersions:{"6777":[...recipe.priceVersions["6777"],{...recipe.priceVersions["6777"][0],id:"b",unitPriceFils:1750}]}};
  const multiple=new Map([["6777",mixed]]);
  assert.equal(inspectRead({...hit,ocrText:""},multiple,saved,true).state,"review");
  assert.equal(inspectRead(hit,multiple,saved,true).state,"verified");
});
test("red distinguishes other recipes from unknown products",()=>{
  for(const [plu,reason] of [["6780","Outside selected recipes"],["9999","Not in Products"]]){
    for(const done of [false,true])
      assert.deepEqual(inspectRead({barcode:codeFor(plu)},owners,saved,done),{state:"excluded",reason});
  }
});
test("regular sheet avoids extra passes and keeps separate identical sticker positions",async()=>{
  const result=await run(good,{scan:uri=>uri==="sheet"?[box(100),box(160),box(220)]:[]});
  assert.equal(result.releases,20);
  assert.equal(result.labels.length,3);
});
test("shifted grid recovers a missing row, scales it back and suppresses overlapping duplicates",async()=>{
  const events=[];
  let zoom=0;
  const result=await run(good,{progress:event=>events.push(event),scan:uri=>{
    if(uri==="sheet") return [box(100),box(900),box(1200)];
    if(uri==="zoom" && ++zoom===1) return [box(187.5,barcode,187.5,375,75),box(937.5,barcode,187.5,375,75)];
    return [];
  }});
  assert.equal(zoom,4);
  assert.deepEqual(result.labels.map(l=>l.bounds.y),[100,500,900,1200]);
  assert.deepEqual(events.filter(e=>e.phase==="checked").map(e=>e.label.scanOrder),[1,2,3,4]);
  assert.equal(result.releases,28);
});
test("a failed full sheet read can recover from a tile",async()=>{
  let first=true;
  const result=await run(good,{scan:uri=>{
    if(uri==="sheet") throw new Error("decode failed");
    if(first){first=false;return [box(120)]}
    return [];
  }});
  assert.equal(result.labels.length,1);
  assert.equal(result.labels[0].barcode,barcode);
});
test("partial, conflicting and unsupported labels cannot be counted as verified",async()=>{
  const result=await run(good,{scan:uri=>uri==="sheet"?[
    box(100),box(101,codeFor("6780")),box(400,"9667"),{...box(700,"12345678"),format:64}
  ]:[]});
  assert.equal(result.reads,0);
  assert.deepEqual(result.labels.map(l=>l.photoUri),["sheet/crop","sheet/crop",""]);
  assert.deepEqual(result.labels.map(l=>inspectRead(l,owners,saved,true).state),["review","review","excluded"]);
});
test("a complete tile read replaces an incomplete value at the same position",async()=>{
  let first=true;
  const result=await run(good,{scan:uri=>{
    if(uri==="sheet") return [box(100,"9667")];
    if(first){first=false;return [box(100)]}
    return [];
  }});
  assert.equal(result.labels.length,1);
  assert.equal(inspectRead(result.labels[0],owners,saved,true).state,"verified");
});
test("crop failures keep a yellow record for every barcode",async()=>{
  const result=await run(good,{failCrop:true});
  assert.equal(result.labels.length,3);
  assert.ok(result.labels.every(l=>inspectRead(l,owners,saved,true).state==="review"));
});

test("0.735 kg conflicting scan remains one review row in either pass order",async()=>{
  const minced="9667801033104";
  const beef={id:"beef",issue:{code:"6777"},outputs:[{code:"6780"}],priceVersions:{
    "6780":[{id:"minced",unitPriceFils:4500,weightStepGrams:5,roundingFils:5,barcodePrefix:"966780",patternMode:"price5_verified"}]
  }};
  const selected=new Map([["6780",beef]]);
  const other=codeFor("9999");
  for(const codes of [[other,minced],[minced,other],[minced,codeFor("6780")]]){
    const result=await run("",{include:code=>selected.has(code.slice(2,6)),
      scan:uri=>uri==="sheet"?codes.map((code,i)=>box(100+i,code)):[]});
    assert.equal(result.labels.length,1);
    const read=result.labels[0];
    const mark=inspectRead(read,selected,saved,true);
    assert.equal(mark.state,"review");
    const entry=scanEntry(read,mark,selected,beef,{id:"1",sheetId:"2",sheetRow:read.row,sheetColumn:read.column});
    assert.equal(entry.barcode,minced);
    assert.equal(entry.photoUri,"sheet/crop");
    assert.equal(entry.weight,"0.735");
    assert.equal(entry.printed,"3.310");
    assert.equal(entry.autoConfirmed,false);
    assert.equal(numberLabels([entry]).review.length,1);
    const [pending]=groupPapers([beef],[entry]);
    assert.equal(pending.ready,false);
    assert.equal(pending.totals.finishedGrams,0);
    const [done]=groupPapers([beef],[{...entry,confirmed:true}]);
    assert.ok(done.ready);
    assert.equal(done.totals.finishedGrams,735);
    assert.equal(done.totals.issueGrams,735);
    assert.equal(done.totals.finishedValueFils,3310);
  }
});
test("only red scan markers skip the review and confirmation queues",()=>{
  const position={id:"1",sheetId:"sheet"};
  for(const read of [{barcode:"9667"},{barcode,photoUri:""},{barcode,photoUri:"crop",ocrText:"WEIGHT 2.000 KG"}]){
    const mark=inspectRead(read,owners,saved,true);
    const row=scanEntry(read,mark,owners,recipe,position);
    assert.equal(mark.state,"review");
    assert.equal(numberLabels([row]).review.length,1);
  }
  for(const read of [{barcode:codeFor("9999"),issue:"Conflicting reads"},{barcode:codeFor("6780")},{barcode:"123",unsupported:true}]){
    const mark=inspectRead(read,owners,saved,true);
    assert.equal(mark.state,"excluded");
    assert.equal(scanEntry(read,mark,owners,recipe,position),null);
  }
});
test("missing print evidence stays in review even if recognition was skipped",async()=>{
  for(const skipOcr of [false,true]){
    const {labels}=await run("",{skipOcr});
    for(const read of labels){
      const mark=inspectRead(read,owners,saved,true);
      assert.equal(mark.state,"review");
      const entry=scanEntry(read,mark,owners,recipe,{id:"1",sheetId:"sheet"});
      assert.equal(entry.confirmed,false);
    }
  }
});

test("four distant columns recover top, internal and trailing stickers without duplicating repeated codes",async()=>{
  const missing=new Set(["0:0","0:4","0:5","2:0","3:2","3:3"]);
  const all=[7,10,10,4].flatMap((count,col)=>Array.from({length:count},(_,row)=>({
    col,row,hit:box(95+row*150,barcode,50+col*290,80,25)
  })));
  const visible=all.filter(({col,row})=>!missing.has(col+":"+row));
  assert.equal(visible.length,25);
  let tight=0;
  const result=await run("",{skipOcr:true,scan:uri=>{
    if(uri==="sheet") return visible.map(v=>v.hit);
    const r=globalThis.fixture.region;
    if(!r || r.widthOut/r.width<3) return [];
    tight++;
    return all.flatMap(({hit})=>{
      const {x,y,width,height}=hit.boundingBox;
      const dx=x-r.originX,dy=y-r.originY;
      if(dx<0 || dy<0 || dx+width>r.width || dy+height>r.height) return [];
      return [box(dy*r.heightOut/r.height,barcode,dx*r.widthOut/r.width,
        width*r.widthOut/r.width,height*r.heightOut/r.height)];
    });
  }});
  assert.ok(tight>0 && tight<=12);
  assert.equal(result.labels.length,31);
  assert.deepEqual(result.labels.map(l=>[l.column,l.row]),all.map(v=>[v.col+1,v.row+1]));
  assert.equal(result.reads,0);
});
test("tight retries are bounded and never manufacture labels",async()=>{
  const hits=[100,250,700,850,1000].map(y=>box(y,barcode,100,80,28));
  const result=await run("",{skipOcr:true,scan:uri=>uri==="sheet"?hits:[]});
  assert.equal(result.labels.length,5);
  assert.deepEqual(recoveryWindows([],3000,4000),[]);
  const areas=recoveryWindows(hits.map(h=>h.boundingBox),1200,1600);
  assert.ok(areas.length>0 && areas.every(r=>r.originX>=0 && r.originY>=0 && r.originX+r.width<=1200 && r.originY+r.height<=1600));
});
test("tap recovery keeps an existing row, inserts between neighbours and retains unreadable photos",async()=>{
  const positions=[100,500].map((y,i)=>({column:2,row:i+1,bounds:{x:150,y,width:100,height:40}}));
  globalThis.fixture={scan:()=>[box(500,barcode,616,768,200)]};
  try{
    assert.equal(await retryAt("sheet",1200,1600,positions,200,120),null);
    const read=await retryAt("sheet",1200,1600,positions,200,320);
    assert.equal(read.barcode,barcode);
    assert.equal(read.row,2);
    assert.equal(read.column,2);
    assert.equal(inspectRead(read,owners,saved,true).state,"review");
    globalThis.fixture.scan=()=>[];
    const partial=await retryAt("sheet",1200,1600,positions,200,320);
    assert.equal(partial.barcode,"");
    assert.equal(partial.photoUri,"sheet/crop");
    assert.equal(inspectRead(partial,owners,saved,true).state,"review");
  }finally{delete globalThis.fixture}
});

test("independent sticker pass finds printed branding with no barcode and collapses repeated captions",async()=>{
  const lines=[
    {text:"AlHelli",frame:{left:120,top:100,width:100,height:23}},
    {text:"SUPERMARKET",frame:{left:120,top:120,width:102,height:18}},
    {text:"AlHelli",frame:{left:120,top:410,width:100,height:23}}
  ];
  let ok=false;
  globalThis.fixture={
    scan:uri=>uri==="sheet"?[box(290,barcode,100,155,60)]:[],
    read:()=>({blocks:[{lines}]}),context:()=>({release(){},crop(){},resize(){},async renderAsync(){
      return {release(){},async saveAsync(){return {uri:"tile",width:400,height:400}}};
    }})
  };
  try{
    const found=await scanAndCropSheetLabels("sheet",1200,1600,undefined,undefined,1,{
      include:()=>true,skipOcr:()=>true,accept:()=>false,cancelled:()=>false,tile:()=>{},checkStickers:value=>{ok=value;}
    });
    assert.ok(ok);
    assert.equal(found.length,2);
    const maybe=found[1];
    assert.equal(maybe.barcode,"");
    assert.equal(maybe.photoUri,"sheet/crop");
    const mark=inspectRead(maybe,owners,saved,true);
    assert.equal(mark.state,"possible");
    const entry=scanEntry(maybe,mark,owners,recipe,{id:"2",sheetId:"one"});
    assert.equal(entry.confirmed,false);
    assert.equal(numberLabels([entry]).review.length,1);
    assert.equal(entry.weight,"");
  }finally{delete globalThis.fixture;}
});

const ean="9667801033104", digits="9 667801 033104";
const rate={id:"minced",unitPriceFils:4500,weightStepGrams:5,roundingFils:5,barcodePrefix:"966780",patternMode:"price5_verified"};
const beef={id:"beef",issue:{code:"6777"},outputs:[{code:"6780",name:"Pakistani Beef Minced"}],priceVersions:{"6780":[rate]}};
const selected=new Map([["6780",beef]]);
const missed={id:"missed",barcode:"",smartText:digits+"\n0.735\n4.500\n3.310",sheetColumn:3,sheetRow:4,fromPhoto:true,photoUri:"photo"};
test("Smart AI restores a missed sticker only after explicit review",()=>{
  const idea=suggestSticker(missed,selected);
  assert.equal(idea.barcode,ean);
  assert.equal(idea.weight,"0.735");
  const entry=applySuggestion(missed,idea,selected);
  assert.equal(entry.sheetColumn,3);
  assert.equal(entry.sheetRow,4);
  assert.equal(entry.autoConfirmed,false);
  assert.equal(entry.confirmed,false);
  assert.equal(groupPapers([beef],[entry])[0].totals.finishedGrams,0);
  const [done]=groupPapers([beef],[{...entry,confirmed:true}]);
  assert.ok(done.ready);
  assert.equal(done.totals.finishedGrams,735);
  assert.equal(done.totals.issueGrams,735);
  assert.equal(done.totals.finishedValueFils,3310);
});
test("Smart AI rejects insufficient, conflicting, foreign and stale evidence",()=>{
  assert.deepEqual(printedEans(digits+"5\n9667801033103"),[]);
  for(const smartText of [digits,digits+"\n3.310",missed.smartText+"\nWEIGHT 2.735",missed.smartText+"\n"+barcode]){
    assert.equal(suggestSticker({...missed,smartText},selected),null);
  }
  assert.equal(suggestSticker(missed,owners),null);
  const second={...rate,id:"second",unitPriceFils:5000,weightStepGrams:1};
  const prices=versions=>new Map([["6780",{...beef,priceVersions:{"6780":versions}}]]);
  assert.equal(suggestSticker(missed,prices([rate,second]),"5.000\n0.662"),null);
  assert.equal(applySuggestion(missed,suggestSticker(missed,selected),prices([second])),null);
  assert.equal(inspectRead({barcode:ean,photoUri:"photo",smartText:barcode},selected,saved,true).state,"review");
});
test("Smart AI can read the isolated digit strip after the main crop",async()=>{
  const reads=["0.735 4.500 3.310",digits];
  globalThis.fixture={read:()=>({text:reads.shift()})};
  try{
    const detail=await readStickerDetail("photo");
    assert.equal(suggestSticker({...missed,smartText:""},selected,detail).barcode,ean);
    assert.equal(reads.length,0);
  }finally{delete globalThis.fixture;}
});
test("sheet with no decoded bars or logo recovers printed digits in Review",async()=>{
  const lines=[
    {text:digits,frame:{left:100,top:300,width:155,height:18}},
    {text:"0.735 4.500 3.310",frame:{left:150,top:165,width:275,height:24}}
  ];
  globalThis.fixture={scan:()=>[],read:()=>({blocks:[{lines}]}),context:()=>({
    release(){},crop(){},resize(){},async renderAsync(){
      return {release(){},async saveAsync(){return {uri:"tile",width:400,height:400}}};
    }
  })};
  try{
    const found=await scanAndCropSheetLabels("sheet",1200,1600,undefined,undefined,1,{
      include:()=>true,skipOcr:()=>true,accept:()=>false,cancelled:()=>false,tile:()=>{},checkStickers:()=>{}
    });
    assert.equal(found.length,1);
    const mark=inspectRead(found[0],selected,saved,true);
    assert.equal(mark.state,"possible");
    const entry=scanEntry(found[0],mark,selected,beef,{id:"missed",sheetId:"sheet"});
    assert.equal(entry.confirmed,false);
    assert.equal(suggestSticker(entry,selected)?.barcode,ean);
  }finally{delete globalThis.fixture;}
});

const example="9667770138602";
const printed="WEIGHT 3.960\nUNIT PRICE 3.500\nTOTAL PRICE 13.860";
const multi={...recipe,id:"pak",issue:{code:"6777",name:"Pakistani Beef With Bone"},
  priceVersions:{"6777":[3190,3500].map(unitPriceFils=>({...recipe.priceVersions["6777"][0],unitPriceFils,id:String(unitPriceFils)}))}};
const catalog=new Map([["6777",multi]]);
test("label #5 retries once and verifies 3.960 kg at 3.500 across active rates",async()=>{
  const read={barcode:example,photoUri:"sticker",ocrText:"3.960 3.500 13.860"};
  let retries=0;
  const retry=async(uri,needDigits)=>{retries++;assert.equal(uri,"sticker");assert.equal(needDigits,false);return printed;};
  await recoverSticker(read,catalog,retry);
  await recoverSticker(read,catalog,retry);
  assert.equal(retries,1);
  const mark=inspectRead(read,catalog,saved,true);
  assert.equal(mark.state,"verified");
  const entry=scanEntry(read,mark,catalog,multi,{id:"5",sheetId:"1"});
  assert.equal(entry.autoConfirmed,true);
  assert.deepEqual([entry.weight,entry.unit,entry.printed,entry.matchedProfileId],["3.960","3.500","13.860","3500"]);
});
test("partial fields, conflicting amounts and OCR failure stay editable",async()=>{
  for(const text of ["WEIGHT 3.960\nUNIT PRICE 3.500",printed.replace("13.860","13.865"),printed+"\n"+ean,""]){
    const read={barcode:example,photoUri:"photo",ocrText:""};
    await recoverSticker(read,catalog,async()=>{if(!text) throw Error("OCR");return text;});
    const mark=inspectRead(read,catalog,saved,true);
    assert.equal(mark.state,"review");
    const entry=scanEntry(read,mark,catalog,multi,{id:"5",sheetId:"1"});
    assert.equal(entry.confirmed,false);
    if(text.endsWith("3.500")) assert.equal(suggestSticker(entry,catalog)?.weight,"3.960");
  }
  assert.equal(inspectRead({barcode:example,photoUri:"photo",ocrText:printed.replace("13.860","13.865")},catalog,saved,true).state,"review");
});
test("no retry for excluded, cancelled or conflicting scans, no auto-confirm for printed digits alone",async()=>{
  let calls=0;
  const retry=async()=>{calls++;return example+"\n"+printed;};
  const base={barcode:example,photoUri:"photo"};
  await recoverSticker({...base,issue:"Conflicting reads"},catalog,retry);
  await recoverSticker({...base},selected,retry);
  await recoverSticker({...base},catalog,retry,()=>true);
  assert.equal(calls,0);
  const missed={barcode:"",possible:true,photoUri:"photo"};
  await recoverSticker(missed,catalog,retry);
  assert.equal(calls,1);
  assert.equal(inspectRead(missed,catalog,saved,true).state,"possible");
  assert.equal(suggestSticker(missed,catalog).barcode,example);
});

test("sheet progress reports the recovered result without a manual retry",async()=>{
  const states=[];
  const result=await run("ALHELLI TOTAL PRICE BD\n3.960 3.500 13.860",{
    scan:uri=>uri==="sheet"?[box(300,example)]:[],
    recover:label=>recoverSticker(label,catalog,async()=>printed),
    progress:event=>{if(event.phase==="checked") states.push(inspectRead(event.label,catalog,saved,true).state);}
  });
  assert.equal(result.reads,1);
  assert.deepEqual(states,["verified"]);
  assert.equal(result.labels[0].ocrText.includes("WEIGHT 3.960"),true);
});

test("single sticker rescan retries angled bars and retains OCR fields",async()=>{
  let tries=0;
  globalThis.fixture={scan:()=>++tries===3?[box(50,ean)]:[],read:()=>({text:"0.735 4.500 3.310"})};
  try{
    const hit=await rescanLabel("crop",false);
    assert.equal(hit.scanned,ean);
    assert.equal(hit.barcode,ean);
    assert.equal(tries,3);
    assert.match(hit.text,/0.735/);
  }finally{delete globalThis.fixture;}
});
test("rescan falls back to printed EAN and blocks a close-up containing two different codes",async()=>{
  globalThis.fixture={scan:()=>[],read:()=>({text:digits})};
  try{
    assert.equal((await rescanLabel("crop",false)).barcode,ean);
    globalThis.fixture.scan=()=>[box(40,example)];
    const conflict=await rescanLabel("crop",false);
    assert.ok(conflict.conflict);
    assert.equal(conflict.barcode,"");
  }finally{delete globalThis.fixture;}
});

 test("a physical sticker with no readable barcode and no OCR remains in review",async()=>{
  const width=400,height=300,data=new Uint8Array(width*height*3).fill(200);
  for(const left of [60,150])for(let y=70;y<110;y++)for(let x=left;x<left+40;x++)data.set([80,120,20],(y*width+x)*3);
  const png=encode({width,height,data,channels:3});
  const checks=[];
  const result=await run("",{scan:()=>[],visual:true,png,checkStickers:ok=>checks.push(ok)});
  assert.deepEqual(checks,[true]);
  assert.equal(result.labels.length,1);
  assert.equal(result.labels[0].possible,true);
  assert.equal(result.labels[0].barcode,"");
  assert.ok(result.labels[0].photoUri);
  assert.equal(inspectRead(result.labels[0],owners,saved,true).state,"possible");
});

test("complete coverage requires a unique match for every independent sticker",()=>{
  const a={x:100,y:200,width:150,height:50};
  const b={...a,y:500};
  assert.equal(completeStickerCoverage([a,b],[{...a,x:105},{...b,y:505}]),true);
  assert.equal(completeStickerCoverage([a,b],[a]),false);
  assert.equal(completeStickerCoverage([a,b],[a,{...a,x:106}]),false);
  assert.equal(completeStickerCoverage([a,{...a,y:250}],[a,{...a,y:250}]),false);
});
test("clean tiny-barcode sheet skips speculative native passes only with dual independent coverage",async()=>{
  const {stickerShapes}=await import("../lib/sheet-vision.ts");
  const width=600,height=800,data=new Uint8Array(width*height*3).fill(215);
  for(const top of [100,255,410])for(const left of [60,150])
    for(let y=top;y<top+40;y++)for(let x=left;x<left+40;x++)data.set([80,120,20],(y*width+x)*3);
  const image={width,height,data,channels:3};
  const bounds=stickerShapes(image).map(({bars:b})=>({x:b.x*2,y:b.y*2,width:b.width*2,height:b.height*2}));
  assert.equal(bounds.length,3);
  assert.ok(bounds.every(b=>b.width<190));
  const lines=bounds.map(b=>({text:barcode,frame:{left:b.x,top:b.y+b.height/2+b.width*.14,width:b.width,height:14}}));
  const png=encode(image);
  let scans=0;
  const scan=uri=>{scans++;return uri==="sheet"?bounds.map(boundingBox=>({rawValue:barcode,format:32,boundingBox})):[]};
  const fast=await run(()=>({blocks:[{lines}]}),{scan,visual:true,png,checkStickers:()=>{},skipOcr:true});
  assert.equal(fast.labels.length,3);
  assert.equal(scans,10);
  scans=0;
  const fallback=await run("",{scan,visual:true,png,checkStickers:()=>{},skipOcr:true});
  assert.equal(fallback.labels.length,3);
  assert.ok(scans>=14);
});
test("unread sticker anchors trigger targeted recovery before the broad retry grid",async()=>{
  let firstZoom;
  const lines=[{text:barcode,frame:{left:80,top:320,width:150,height:16}}];
  const result=await run(()=>({blocks:[{lines}]}),{
    skipOcr:true,checkStickers:()=>{},
    scan:uri=>{
      if(uri!=="zoom" || firstZoom)return [];
      firstZoom={...globalThis.fixture.region};
      const {originX,originY,width,widthOut,height,heightOut}=firstZoom;
      const x=155,y=299;
      return [{format:32,rawValue:barcode,boundingBox:{x:(x-originX)*widthOut/width,y:(y-originY)*heightOut/height,width:120*widthOut/width,height:40*heightOut/height}}];
    }
  });
  assert.ok(firstZoom && firstZoom.width<500,"first recovery is a local crop rather than a sheet quadrant");
  assert.equal(result.labels.length,1);
  assert.equal(result.labels[0].barcode,barcode);
});
test("unused rotated crops are released without deleting displayed sticker files",async()=>{
  const deleted=[];
  const result=await run(n=>n%5===0?good:"",{deleted});
  assert.ok(deleted.includes("sheet/rotate180"));
  assert.ok(deleted.includes("sheet/crop/rotate90"));
  assert.ok(deleted.includes("sheet/crop"));
  assert.ok(result.labels.every(l=>l.photoUri==="sheet/rotate180/crop"));
  assert.ok(!deleted.includes("sheet/rotate180/crop"));
  assert.ok(!deleted.includes("sheet"));
});

test("large clean full read independently corroborated skips all nine tile passes",async()=>{
  const {stickerShapes}=await import("../lib/sheet-vision.ts");
  const width=600,height=800,data=new Uint8Array(width*height*3).fill(215);
  for(const top of [70,300,530])for(const left of [60,200])
    for(let y=top;y<top+55;y++)for(let x=left;x<left+65;x++)data.set([80,120,20],(y*width+x)*3);
  const image={width,height,data,channels:3};
  const bounds=stickerShapes(image).map(({bars:b})=>({x:b.x*2,y:b.y*2,width:b.width*2,height:b.height*2}));
  assert.equal(bounds.length,3);
  assert.ok(bounds.every(b=>b.width>=190));
  const lines=bounds.map(b=>({text:barcode,frame:{left:b.x,top:b.y+b.height/2+b.width*.14,width:b.width,height:14}}));
  let scans=0,stats;
  const result=await run(()=>({blocks:[{lines}]}),{
    scan:uri=>{scans++;return uri==="sheet"?bounds.map(boundingBox=>({rawValue:barcode,format:32,boundingBox})):[]},
    visual:true,png:encode(image),checkStickers:()=>{},skipOcr:true,metrics:m=>stats=m
  });
  assert.equal(result.labels.length,3);
  assert.equal(scans,1);
  assert.equal(stats.nativeReads,1);
  assert.equal(stats.recoveryReads,0);
  assert.ok(stats.detectionMs>=stats.stickerCheckMs && stats.labelMs>=0);
  // Uncorroborated full-image reads must still search the tiles.
  scans=0;
  const fallback=await run(()=>({blocks:[{lines:lines.slice(0,2)}]}),{
    scan:uri=>{scans++;return uri==="sheet"?bounds.map(boundingBox=>({rawValue:barcode,format:32,boundingBox})):[]},
    visual:true,png:encode(image),checkStickers:()=>{},skipOcr:true
  });
  assert.equal(fallback.labels.length,3);
  assert.equal(scans,10);
});
test("noisy sticker evidence cannot stack an unlimited second recovery pass",async()=>{
  const hits=[100,250,700,850,1000].map(y=>box(y,barcode,100,80,28));
  const lines=Array.from({length:15},(_,i)=>({text:barcode,frame:{
    left:450+(i%3)*200,top:100+Math.floor(i/3)*280,width:80,height:10
  }}));
  let scans=0,stats;
  const found=await run(()=>({blocks:[{lines}]}),{
    skipOcr:true,checkStickers:()=>{},metrics:m=>stats=m,
    scan:uri=>{scans++;return uri==="sheet"?hits:[]}
  });
  assert.ok(scans<=22,"ten initial passes plus no more than twelve total recovery passes");
  assert.equal(stats.nativeReads,scans);
  assert.equal(stats.recoveryReads,scans-10);
  assert.equal(found.labels.filter(l=>l.barcode===barcode).length,hits.length);
  assert.ok(found.labels.some(l=>l.possible),"unresolved anchors remain visible for review");
});

test("small sideways OCR retries combine rotate and upscale in one native image operation",async()=>{
  const transforms=[];
  const result=await run(n=>n%2===0?good:"",{smallCrop:true,transforms});
  assert.equal(result.labels.length,3);
  assert.equal(result.reads,6);
  const rotations=transforms.filter(c=>c.uri.endsWith("/crop") && c.actions.some(a=>a.rotate));
  assert.equal(rotations.length,3);
  assert.ok(rotations.every(c=>c.actions.length===2 && c.actions[1].resize?.width===1800));
  assert.ok(result.labels.every(l=>l.photoUri==="sheet/crop"));
});

test("corroborated tiled sheet checks physical stickers without redundant whole-sheet OCR",async()=>{
  const {stickerShapes}=await import("../lib/sheet-vision.ts");
  const width=600,height=800,data=new Uint8Array(width*height*3).fill(215);
  for(const top of [100,255,410])for(const left of [60,150])
    for(let y=top;y<top+40;y++)for(let x=left;x<left+40;x++)data.set([80,120,20],(y*width+x)*3);
  const image={width,height,data,channels:3};
  const bounds=stickerShapes(image).map(({bars:b})=>({x:b.x*2,y:b.y*2,width:b.width*2,height:b.height*2}));
  assert.equal(bounds.length,3);
  const scan=uri=>{
    if(uri==="sheet")return bounds.map(boundingBox=>({format:32,rawValue:barcode,boundingBox}));
    const r=globalThis.fixture.region;
    if(!r)return [];
    return bounds.flatMap(b=>{
      const x=b.x-r.originX,y=b.y-r.originY;
      if(x<0 || y<0 || x+b.width>r.width || y+b.height>r.height)return [];
      return [{format:32,rawValue:barcode,boundingBox:{x:x*r.widthOut/r.width,y:y*r.heightOut/r.height,
        width:b.width*r.widthOut/r.width,height:b.height*r.heightOut/r.height}}];
    });
  };
  const checked=[],progress=[];
  let stats;
  const result=await run("",{scan,visual:true,png:encode(image),checkStickers:v=>checked.push(v),
    skipOcr:true,metrics:v=>stats=v,progress:p=>progress.push(p)});
  assert.equal(result.labels.length,3);
  assert.equal(result.reads,0,"no unnecessary whole-sheet text pass for fully corroborated labels");
  assert.equal(stats.nativeReads,10);
  assert.deepEqual(checked,[true]);
  assert.deepEqual(progress.filter(p=>p.phase==="stickers").map(p=>p.method),["visual"]);
});
test("adaptive sticker image analysis keeps dense and distant labels at higher resolution",()=>{
  const box=width=>({x:0,y:0,width,height:width/3});
  assert.deepEqual(stickerCheckSizes(3000,4000,[box(240),box(250),box(300)]),{visual:1000,text:1700});
  assert.deepEqual(stickerCheckSizes(3000,4000,[box(65),box(72),box(90)]),{visual:1400,text:2400});
  assert.deepEqual(stickerCheckSizes(3000,4000,[]),{visual:1400,text:2400});
});

test("fast scan uses native OCR once per sticker and never enters JS pixel recovery",async()=>{
  const ratio=1400/1600;
  const lines=[300,600,900].map(y=>({text:barcode,frame:{left:300*ratio,top:(y+50)*ratio,width:150*ratio,height:15*ratio}}));
  let bytes=0,deepCalls=0,fastCalls=0,stats;
  const transforms=[];
  const result=await run(n=>n===1?{blocks:[{lines}]}:"",{
    fast:true,visual:true,checkStickers:()=>{},metrics:m=>stats=m,
    onBytes:()=>bytes++,recover:async()=>{deepCalls++;},fastRecover:async()=>{fastCalls++;},transforms,smallCrop:true
  });
  assert.equal(result.labels.length,3);
  assert.equal(result.reads,4,"one whole-sheet OCR and one OCR per label");
  assert.equal(stats.labelOcrReads,3);
  assert.equal(stats.mode,"fast");
  assert.equal(stats.visualMs,0);
  assert.equal(bytes,0,"no PNG decode, secondary reader, or perspective processing");
  assert.equal(deepCalls,0);
  assert.equal(fastCalls,3);
  assert.ok(result.labels.every(l=>l.issue?.includes("unreadable")));
  assert.ok(!transforms.some(t=>t.actions.some(a=>a.rotate)));
});
test("fast scan preserves independent OCR-only missed labels without expensive recovery",async()=>{
  const lines=[
    {text:"AlHelli",frame:{left:105,top:87.5,width:87.5,height:20.125}},
    {text:"AlHelli",frame:{left:105,top:603.75,width:87.5,height:20.125}}
  ];
  let bytes=0,deepCalls=0,stats;
  const result=await run(n=>n===1?{blocks:[{lines}]}:"",{
    fast:true,visual:true,checkStickers:()=>{},skipOcr:false,metrics:m=>stats=m,
    scan:uri=>uri==="sheet"?[box(290,barcode,100,155,60)]:[],
    onBytes:()=>bytes++,recover:async()=>{deepCalls++;}
  });
  assert.equal(result.labels.length,2);
  assert.equal(result.labels.filter(l=>l.possible).length,1);
  assert.equal(result.labels.find(l=>l.possible).barcode,"");
  assert.equal(bytes,0);
  assert.equal(deepCalls,0);
  assert.ok(stats.labelOcrReads<=2);
});
test("captions already inside decoded sticker crops cannot create giant overlapping missed markers",()=>{
  const known=[{x:350,y:285,width:210,height:60},{x:360,y:680,width:210,height:60}];
  const lines=[
    {text:"ALHELLI",frame:{left:420,top:20,width:140,height:24}},
    {text:"WEIGHT",frame:{left:370,top:140,width:86,height:16}},
    {text:"ALHELLI",frame:{left:420,top:425,width:140,height:24}},
    {text:"ALHELLI",frame:{left:420,top:1120,width:140,height:24}}
  ];
  const anchors=stickerCandidates(lines,known,1200,1600);
  assert.equal(anchors.length,1);
  assert.ok(anchors[0].y>1200);
});

test("fast narrow sheet warns about missing fifth row before the last barcode",async()=>{
 const hits=[322,434,568,680,915].map(y=>box(y,barcode,310,56,26));
 const result=await run("",{fast:true,skipOcr:true,checkStickers:()=>{},scan:uri=>uri==="sheet"?hits:[]});
 assert.equal(result.labels.length,6);
 const missing=result.labels[4];
 assert.equal(missing.barcode,"");
 assert.equal(missing.possible,true);
 assert.equal(missing.scanOrder,5);
 assert.equal(result.labels[5].row,6);
 assert.equal(inspectRead(missing,new Map(),new Set(),true).state,"possible");
});
