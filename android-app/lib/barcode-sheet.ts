import {sameSticker} from "./sheet-vision";
import {nativeStickerFields} from "./native-sticker-fields";
import {findStickerShapes,secondaryRead,correctedPhoto} from "./vision-photo";
import { File } from "expo-file-system";
import { fieldImage, fieldText, tilt } from "./sticker-fields";
import { printedEans } from "./smart-scan";
import { validLearningBarcode } from "./barcode-learning-core";
import BarcodeScanning from "@react-native-ml-kit/barcode-scanning";
import TextRecognition from "@react-native-ml-kit/text-recognition";
import * as ImageManipulator from "expo-image-manipulator";
import { createSheetRotationCache, type SheetQuarterTurn } from "./sheet-rotation-cache";

type Bounds = { x: number; y: number; width: number; height: number };
type DetectedBarcode = { format: number; value?: string | null; rawValue?: string | null; boundingBox?: Bounds | null };
type Located = {smartText?:string;possible?:boolean;barcode:string; bounds:Bounds; issue?:string; unsupported?:boolean};
export type CroppedSheetLabel = { smartText?:string;possible?:boolean; unsupported?:boolean; issue?:string; barcode: string; photoUri: string; ocrText: string; bounds: Bounds; column: number; row: number; scanOrder: number };
export type SheetBarcodeBounds = Bounds;
export type SheetScanMetrics = { nativeReads:number; recoveryReads:number; detectionMs:number; stickerCheckMs:number; labelMs:number; mode?:"fast"|"deep"; visualMs?:number; sheetTextMs?:number; labelOcrReads?:number; labelOcrMs?:number; labelRecoveryMs?:number };
export type SheetScanProgress =
  | { phase: "detected"; detections: Array<Located & {column:number;row:number}>; width:number; height:number; uri:string }
  | { phase: "checked"; label:CroppedSheetLabel }
  | { phase: "stickers"; method?:"visual"|"text" }
  | { phase: "recovery"; completed:number; total:number }
  | { phase: "cropping"; current: number; total: number; barcode: string; bounds: Bounds };

function readDetections(uri: string): Promise<DetectedBarcode[]> {
  return BarcodeScanning.scan(uri) as Promise<DetectedBarcode[]>;
}
function overlapsSameBarcode(a: Bounds, b: Bounds): boolean {
  const ax = a.x + a.width / 2, ay = a.y + a.height / 2;
  const bx = b.x + b.width / 2, by = b.y + b.height / 2;
  // Compare along each axis so close rows with identical totals stay distinct.
  return Math.abs(ax-bx) < Math.max(a.width,b.width)*0.45 &&
    Math.abs(ay-by) < Math.max(a.height,b.height)*0.65;
}

/**
 * Mirrors the website's BarcodeLabelOCR.labelCropRegion geometry. The crop is
 * anchored on the EAN, expanded to cover the full printed sticker, then split
 * at the midpoint to neighbouring barcodes. Near-duplicate detections never
 * shrink a label to a thin strip.
 */
function labelCropRegion(imageWidth: number, imageHeight: number, box: Bounds, otherBoxes: Bounds[],possible=false) {
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  const realWidth = Math.max(1, Number(box.width));
  const width = Math.max(realWidth, Math.min(imageWidth * 0.075, imageHeight * 0.11));
  const raw = {
    x: clamp(Math.floor(box.x - 0.38 * width), 0, imageWidth),
    y: clamp(Math.floor(box.y - 1.68 * width), 0, imageHeight),
    right: clamp(Math.ceil(box.x + 2.73 * width), 0, imageWidth),
    bottom: clamp(Math.ceil(box.y + Math.max(box.height, (possible ? .68 : .46) * width)), 0, imageHeight)
  };
  let { x, y, right, bottom } = raw;
  const centerX = box.x + realWidth / 2;
  const centerY = box.y + box.height / 2;
  for (const other of otherBoxes) {
    if (other === box || !(other.width > 0) || !(other.height > 0) ||
      !Number.isFinite(other.x) || !Number.isFinite(other.y)) continue;
    const otherWidth = Number(other.width), otherHeight = Number(other.height);
    const otherCenterX = other.x + otherWidth / 2;
    const otherCenterY = other.y + otherHeight / 2;
    const deltaX = otherCenterX - centerX, deltaY = otherCenterY - centerY;
    if (Math.abs(deltaX) < Math.max(realWidth, otherWidth) * 0.62 &&
      Math.abs(deltaY) < Math.max(width, otherWidth) * 0.55) continue;
    if (Math.abs(deltaX) < Math.max(realWidth, otherWidth) * 0.92) {
      if (other.y + otherHeight < box.y - Math.max(6, box.height * 0.75)) {
        const top = clamp(Math.ceil(other.y + otherHeight + 4), 0, imageHeight);
        if (top > y) y = top;
      }
      if (other.y > box.y + Math.max(6, box.height * 0.75)) {
        const edge = clamp(Math.floor(other.y - 4), 0, imageHeight);
        if (edge < bottom) bottom = edge;
      }
    }
    const sameRow = Math.abs(deltaY) < Math.max(width * 0.6, box.height * 3, otherHeight * 3);
    const separateColumns = Math.abs(deltaX) > Math.max(realWidth, otherWidth) * 1.3;
    if (sameRow && separateColumns) {
      const edge = (centerX + otherCenterX) / 2;
      if (deltaX < 0 && edge > x) x = clamp(Math.ceil(edge + 4), 0, imageWidth);
      else if (deltaX > 0 && edge < right) right = clamp(Math.floor(edge - 4), 0, imageWidth);
    }
  }
  // Never expand back across a neighbouring barcode to recover a larger
  // thumbnail. A narrow crop is safer than including another product label.
  if (right <= x + 1) { x = raw.x; right = Math.min(raw.right, raw.x + Math.max(2, realWidth * 1.4)); }
  if (bottom <= y + 1) { y = raw.y; bottom = Math.min(raw.bottom, raw.y + Math.max(2, box.height * 1.4)); }
  x = clamp(x, 0, Math.max(0, imageWidth - 1));
  y = clamp(y, 0, Math.max(0, imageHeight - 1));
  right = clamp(right, x + 1, imageWidth);
  bottom = clamp(bottom, y + 1, imageHeight);
  return { originX: x, originY: y, width: right - x, height: bottom - y };
}

const midX=(b:Bounds)=>b.x+b.width/2;
const midY=(b:Bounds)=>b.y+b.height/2;
const median=(values:number[])=>values.sort((a,b)=>a-b)[Math.floor(values.length/2)];

function windowAt(x:number,y:number,w:number,h:number,imageWidth:number,imageHeight:number){
  const width=Math.min(imageWidth,Math.ceil(w)),height=Math.min(imageHeight,Math.ceil(h));
  return {originX:Math.max(0,Math.min(imageWidth-width,Math.round(x-width/2))),
    originY:Math.max(0,Math.min(imageHeight-height,Math.round(y-height/2))),width,height};
}

// A missing first or last sticker leaves no internal gap. Search the ends
// of each column too. Estimated positions never become production entries.
export function recoveryWindows(boxes:Bounds[],width:number,height:number){
  const bars=boxes.filter(b=>b.width>b.height);
  if(!bars.length) return [];
  const size=median(bars.map(b=>b.width));
  if((bars.length<5 && size>width*.09) || (size>width*.115 && size>=240)) return [];
  const columns:Bounds[][]=[];
  for(const b of [...bars].sort((a,b)=>midX(a)-midX(b))){
    const column=columns.find(c=>Math.abs(midX(c[0])-midX(b))<size*1.4);
    if(column) column.push(b); else columns.push([b]);
  }
  const spacings=columns.flatMap(c=>c.sort((a,b)=>midY(a)-midY(b))
    .slice(1).map((b,i)=>midY(b)-midY(c[i]))).filter(d=>d>size && d<size*3);
  const pitch=spacings.length?median(spacings):size*1.85;
  const gaps:Array<{x:number;y:number;priority:number}>=[];
  for(const c of columns){
    for(let i=1;i<c.length;i++){
      const a=c[i-1],b=c[i],distance=midY(b)-midY(a);
      if(distance<pitch*1.55) continue;
      const steps=Math.min(6,Math.round(distance/pitch));
      for(let j=1;j<steps;j++) gaps.push({x:midX(a)+(midX(b)-midX(a))*j/steps,
        y:midY(a)+distance*j/steps,priority:0});
    }
    for(const direction of [-1,1]){
      const b=direction<0?c[0]:c[c.length-1];
      for(let n=1;n<=2;n++){
        const y=midY(b)+direction*pitch*n;
        if(y>0 && y<height) gaps.push({x:midX(b),y,priority:n});
      }
    }
  }
  const windows:ReturnType<typeof windowAt>[]=[];
  for(const {x,y} of gaps.sort((a,b)=>a.priority-b.priority)){
    if(windows.some(r=>Math.abs(r.originX+r.width/2-x)<size*.7 &&
      Math.abs(r.originY+r.height/2-y)<r.height/2-size*.45)) continue;
    windows.push(windowAt(x,y,size*2.7,pitch*1.65,width,height));
    if(windows.length===12) break;
  }
  return windows;
}

// Locate the printed sticker independently of barcode decoding. The wordmark
// and field captions sit at predictable offsets from the bars on AlHelli labels.
type PrintedLine={text:string;frame?:{left:number;top:number;width:number;height:number}};
export function stickerCandidates(lines:PrintedLine[],known:Bounds[],width:number,height:number,includeKnown=false){
  const found:Bounds[]=[];
  const typical=median(known.filter(b=>b.width>b.height).map(b=>b.width));
  const anchors: {x:number;y:number;size:number;rank:number}[]=[];
  const existingCrops=includeKnown?[]:known.filter(b=>b.width>b.height)
    .map(b=>labelCropRegion(width,height,b,known));

  for(const {text,frame:f} of lines){
    if(!f || !(f.width>0 && f.height>0)) continue;
    const word=text.toUpperCase().replace(/[^A-Z0-9]/g,"");
    // Printed digits often survive glare on the bars even when headers fade.
    if(printedEans(text).length===1){
      const size=typical || f.width;
      if(size>=16 && f.width>=size*.55 && f.width<=size*1.65 && f.height<size*.45)
        anchors.push({x:f.left+f.width/2,y:Math.max(size*.2,f.top-size*.14),size,rank:-1});
      continue;
    }
    const brand=/^(ALHELL[I1L]|SUPERMARKET)$/.test(word);
    const weight=/^WE[I1]GHT$/.test(word);
    const total=word==="TOTALPRICE";
    if(!brand && !weight && !total) continue;
    // A wordmark/weight caption within a known physical crop is not another
    // sticker, even when the inferred barcode position is imprecise.
    const cx=f.left+f.width/2,cy=f.top+f.height/2;
    if(existingCrops.some(c=>cx>=c.originX && cx<=c.originX+c.width &&
      cy>=c.originY && cy<=c.originY+c.height))continue;
    const estimate=f.width*(brand?1.55:weight?2.5:2.05);
    const size=typical || estimate;
    if(!Number.isFinite(size) || size<16 || size>width*.65 || estimate<size*.45 || estimate>size*2.2) continue;
    const x=f.left+f.width/2+size*(brand ? 0.02:weight ? 0.37:-.92);
    const y=f.top+f.height/2+size*(brand?(word==="SUPERMARKET"?1.19:1.34):weight ? 0.51:.02);
    if(x<size*.2 || y<size*.12 || x>=width || y>=height) continue;
    anchors.push({x,y,size,rank:brand?0:weight?1:2});
  }
  for(const {x,y,size} of anchors.sort((a,b)=>a.rank-b.rank)){
    if([...(includeKnown?[]:known),...found].some(b=>Math.abs(midX(b)-x)<size*.93 && Math.abs(midY(b)-y)<size*.83)) continue;
    const box=windowAt(x,y,size,size*.4,width,height);
    found.push({x:box.originX,y:box.originY,width:box.width,height:box.height});
  }
  return found;
}

// Keep dense/distant sheets at a higher analysis resolution, but avoid
// expensive 2600px whole-sheet OCR when the bars are large and clear.
export function stickerCheckSizes(width:number,height:number,known:Bounds[]){
  const longest=Math.max(width,height);
  const horizontal=known.filter(b=>b.width>b.height).map(b=>b.width);
  horizontal.sort((a,b)=>a-b);
  const smaller=horizontal[Math.floor(horizontal.length*.2)] || 0;
  const projected=smaller*1000/Math.max(1,longest);
  return {visual:projected>=48?1000:projected>=32?1200:1400,
    text:projected>=48?1700:projected>=30?2000:2400};
}
async function locateStickers(uri:string,width:number,height:number,known:Bounds[],fast=false){
  const planned=stickerCheckSizes(width,height,known).text;
  // Native JPEG text recognition only; cap the longest edge for a low-RAM
  // phone. Detailed mode keeps its higher-resolution OCR and physical check.
  const limit=fast?(planned>=2400?1600:1400):planned;
  const photo=Math.max(width,height)>limit ? await ImageManipulator.manipulateAsync(uri,
    [{resize:width>height?{width:limit}:{height:limit}}],{format:ImageManipulator.SaveFormat.JPEG,compress:1}) : {uri,width,height};
  const result=await Promise.resolve().then(()=>TextRecognition.recognize(photo.uri)).finally(()=>{
    if(photo.uri!==uri)try{new File(photo.uri).delete();}catch{}
  });
  const sx=width/photo.width,sy=height/photo.height;
  const lines:PrintedLine[]=[];
  for(const block of result.blocks ?? []) for(const line of block.lines){
    for(const item of [line,...(line.elements ?? [])]){
      const f=item.frame;
      if(f) lines.push({text:item.text,frame:{left:f.left*sx,top:f.top*sy,width:f.width*sx,height:f.height*sy}});
    }
  }
  if(!lines.length) throw Error("No readable sticker captions");
  return {lines,candidates:stickerCandidates(lines,known,width,height,true)};
}

// Only skip speculative grid/end searches if both independent methods
// uniquely account for every clean decoded barcode. Ambiguous evidence falls
// back to the full recovery pipeline.
export function completeStickerCoverage(boxes:Bounds[],anchors:Bounds[]){
  if(!boxes.length || boxes.length!==anchors.length) return false;
  const matched=new Set<number>();
  for(const anchor of anchors){
    const hits=boxes.flatMap((b,i)=>{
      const size=Math.max(b.width,anchor.width);
      return sameSticker(b,anchor) && Math.abs(midX(b)-midX(anchor))<size*.6 &&
        Math.abs(midY(b)-midY(anchor))<size*.6 &&
        b.width/anchor.width>=.55 && b.width/anchor.width<=1.8 ? [i] : [];
    });
    if(hits.length!==1 || matched.has(hits[0])) return false;
    matched.add(hits[0]);
  }
  return matched.size===boxes.length;
}

/** Scans the full image and nine overlapping tiles, maps tile coordinates back to the sheet,
 * deduplicates overlapping detections, and crops one complete sticker per barcode.
 */
export async function scanAndCropSheetLabels(
  uri: string,
  imageWidth: number,
  imageHeight: number,
  onProgress?: (progress: SheetScanProgress) => void,
  expectedPrefix?: string,
  exifOrientation = 1,
  options?: {
    visualRecovery?:boolean;
    fastScan?:boolean;
    fastRecover?:(label:CroppedSheetLabel)=>Promise<void>;
    recover?:(label:CroppedSheetLabel)=>Promise<void>;
    checkStickers?:(ok:boolean)=>void;
    metrics?:(value:SheetScanMetrics)=>void;
    skipOcr?: (barcode:string)=>boolean;
    accept: (barcode:string,text:string)=>boolean;
    include: (barcode:string)=>boolean;
    cancelled: ()=>boolean;
    tile: (completed:number)=>void;
  }
): Promise<CroppedSheetLabel[]> {
  if (imageWidth <= 0 || imageHeight <= 0) return [];
  const started=Date.now();
  let nativeReads=0,recoveryReads=0,stickerCheckMs=0,visualMs=0,sheetTextMs=0,labelOcrReads=0,labelOcrMs=0,labelRecoveryMs=0;
  const fast=options?.fastScan===true;
  // Android's picker reports oriented dimensions and Expo loads the bitmap
  // through Glide. Save the upright pixels without applying a second rotation
  // so the raw barcode decoder and the editor use the same coordinates.
  let scanUri = uri;
  let uprightWidth = imageWidth;
  let uprightHeight = imageHeight;
  if (exifOrientation >= 2 && exifOrientation <= 8) {
    const upright = await ImageManipulator.manipulateAsync(uri, [], {
      compress: 1, format: ImageManipulator.SaveFormat.JPEG
    });
    scanUri = upright.uri;
    uprightWidth = upright.width;
    uprightHeight = upright.height;
  }
  const discard=(path:string)=>{if(path && path!==uri && path!==scanUri)try{new File(path).delete();}catch{}};
  let sheetPublished=false;
  try {
  imageWidth = uprightWidth;
  imageHeight = uprightHeight;
  const geometryDetections: Located[] = [];
  const uncertain: Located[] = [];
  const observations=new Map<Located,number>();
  const addDetections = async (scanUri: string, offsetX: number, offsetY: number, scaleX: number, scaleY: number) => {
    nativeReads++;
    const items = await readDetections(scanUri);
    const seenThisPass=new Set<Located>();
    for (const item of items) {
      // Other linear symbologies are visible in production but never routed as PLUs.
      const unsupported=item.format!==32;
      if(unsupported && (!options || ![1,2,4,8,64,128,512,1024].includes(item.format))) continue;
      const barcode = String(item.rawValue || item.value || "").replace(/\s/g, "");
      const box = item.boundingBox;
      if (!box || !Number.isFinite(box.width) || !Number.isFinite(box.height) || !Number.isFinite(box.x) || !Number.isFinite(box.y) || box.width <= 0 || box.height <= 0) continue;
      const bounds = { x: offsetX + box.x * scaleX, y: offsetY + box.y * scaleY, width: box.width * scaleX, height: box.height * scaleY };
      if (unsupported || !/^\d{13}$/.test(barcode) || !validLearningBarcode(barcode)) {
        if (!uncertain.some(item=>overlapsSameBarcode(item.bounds,bounds)))
          uncertain.push({barcode,bounds,unsupported,issue:unsupported ? "Outside production barcode format" : "Incomplete or invalid EAN · rescan"});
        continue;
      }
      const prior=geometryDetections.find(item=>overlapsSameBarcode(item.bounds,bounds));
      if (!prior){
        const found={barcode,bounds};
        geometryDetections.push(found);observations.set(found,1);seenThisPass.add(found);
      }else if (prior.barcode!==barcode) {
        // Prefer a selected PLU regardless of pass order, but never auto-confirm it.
        if(options && !options.include(prior.barcode) && options.include(barcode)) prior.barcode=barcode;
        prior.issue="Conflicting reads · check barcode";
      }else if(!seenThisPass.has(prior)){
        observations.set(prior,(observations.get(prior)??1)+1);
        seenThisPass.add(prior);
      }
    }
  };
  let failed=false;
  try { await addDetections(scanUri,0,0,1,1); } catch { failed=true; }
  if(options?.cancelled())return [];
  type SheetBitmap=Awaited<ReturnType<ReturnType<typeof ImageManipulator.ImageManipulator.manipulate>["renderAsync"]>>;
  let bitmap:SheetBitmap|null=null;
  let bitmapLoaded=false;
  async function loadBitmap(){
    if(!bitmapLoaded){
      bitmapLoaded=true;
      const source=ImageManipulator.ImageManipulator.manipulate(scanUri);
      bitmap=await source.renderAsync().catch(()=>null).finally(()=>source.release());
    }
    return bitmap;
  }
  function releaseBitmap(){bitmap?.release();bitmap=null;bitmapLoaded=false;}
  // A new grid shifts the seams. Scale only the recovery crops, with a
  // bounded longest edge so a dense batch never holds several large tiles.
  async function scanTile(column:number,row:number,n:number,retry:boolean) {
    const dx=Math.ceil(imageWidth*(retry?0.10:0.085));
    const dy=Math.ceil(imageHeight*(retry?0.10:0.085));
    const originX=Math.max(0,Math.floor(column*imageWidth/n)-dx);
    const originY=Math.max(0,Math.floor(row*imageHeight/n)-dy);
    const width=Math.min(imageWidth,Math.ceil((column+1)*imageWidth/n)+dx)-originX;
    const height=Math.min(imageHeight,Math.ceil((row+1)*imageHeight/n)+dy)-originY;
    await scanRegion({originX,originY,width,height},retry?2:1,1800);
  }
  async function scanRegion({originX,originY,width,height}:ReturnType<typeof windowAt>,zoom:number,limit:number){
    const context=ImageManipulator.ImageManipulator.manipulate(await loadBitmap() ?? scanUri);
    try {
      context.crop({originX,originY,width,height});
      if(zoom>1) {
        const factor=Math.min(zoom,limit/Math.max(width,height));
        if(factor>1) context.resize({width:Math.round(width*factor)});
      }
      const image=await context.renderAsync();
      try {
        const tile=await image.saveAsync({compress:1,format:ImageManipulator.SaveFormat.JPEG});
        try{await addDetections(tile.uri,originX,originY,width/tile.width,height/tile.height);}
        finally{if(tile.uri!==scanUri)try{new File(tile.uri).delete();}catch{}}
      } finally { image.release(); }
    } finally { context.release(); }
  }
  let lines:PrintedLine[]=[];
  let shapes:Bounds[]=[];
  let textAnchors:Bounds[]=[];
  let checked=false;
  const unresolvedAnchor=(b:Bounds)=>!geometryDetections.some(d=>sameSticker(d.bounds,b));
  const resolvedCleanly=()=>!failed && !geometryDetections.some(d=>d.issue) &&
    !uncertain.some(u=>!geometryDetections.some(d=>overlapsSameBarcode(d.bounds,u.bounds)));
  const currentBoxes=()=>geometryDetections.map(d=>d.bounds);
  const refreshAnchors=()=>{textAnchors=stickerCandidates(lines,currentBoxes(),imageWidth,imageHeight,!fast);};
  // A large internal gap is still worth searching, even if two independent
  // detectors cannot read the sticker in the empty-looking region.
  const hasGap=(boxes:Bounds[])=>boxes.some(a=>boxes.some(b=>{
    const size=Math.max(a.width,b.width);
    if(Math.abs(a.x-b.x)>size*.8 || b.y-a.y<size*3.1) return false;
    return !boxes.some(c=>c.y>a.y && c.y<b.y && Math.abs(c.x-a.x)<size*.8);
  }));
  const visualComplete=()=>resolvedCleanly() &&
    completeStickerCoverage(currentBoxes(),shapes) && !hasGap(currentBoxes());
  const bothComplete=()=>visualComplete() && completeStickerCoverage(currentBoxes(),textAnchors);
  let textChecked=false,skipSheetText=false;
  const tiledComplete=()=>fast
    ? checked && resolvedCleanly() && currentBoxes().length>=3 && !hasGap(currentBoxes()) && !textAnchors.some(unresolvedAnchor)
    : visualComplete() && (skipSheetText || lines.length>0) && !textAnchors.some(unresolvedAnchor);
  async function checkText(){
    if(textChecked || !options?.checkStickers || options.cancelled())return;
    textChecked=true;
    // Release the full editable bitmap before the ML Kit OCR decoder loads
    // another large bitmap. Only unresolved recovery needs it again.
    releaseBitmap();
    const start=Date.now();
    onProgress?.({phase:"stickers",method:"text"});
    try{
      const located=await locateStickers(scanUri,imageWidth,imageHeight,currentBoxes(),fast);
      lines=located.lines;
      textAnchors=located.candidates;
      checked=fast?located.candidates.length>0:true;
    }catch{/* Retain physical sticker evidence */}
    finally{const ms=Date.now()-start;sheetTextMs+=ms;stickerCheckMs+=ms;}
  }
  try {
    if(!fast && options?.checkStickers && options.visualRecovery && !options.cancelled()){
      const start=Date.now();
      onProgress?.({phase:"stickers",method:"visual"});
      try{
        const size=stickerCheckSizes(imageWidth,imageHeight,currentBoxes()).visual;
        shapes=await findStickerShapes(scanUri,imageWidth,imageHeight,size);
        checked=shapes.length>0;
      }catch{/* OCR and grid recovery remain available */}
      finally{const ms=Date.now()-start;visualMs+=ms;stickerCheckMs+=ms;}
    }
    if(options?.cancelled())return [];
    // Preserve the fast one-pass route only when TWO independent methods
    // account for every large full-image barcode.
    const fullReadLarge=currentBoxes().length>=3 && currentBoxes().every(b=>
      b.width>b.height && b.width>=Math.max(190,imageWidth*.045));
    if(fullReadLarge && visualComplete())await checkText();
    if(options?.cancelled())return [];
    if(fullReadLarge && bothComplete()){
      options?.tile(9);
    }else{
      for(let i=0;i<9;i++) {
        if(options?.cancelled()) return [];
        try { await scanTile(i%3,Math.floor(i/3),3,false); } catch { failed=true; }
        options?.tile(i+1);
      }
      if(options?.cancelled())return [];
      // On a clean tiled sheet, one-to-one physical coverage backed by at
      // least two separate native reads of each barcode makes a second
      // whole-sheet OCR redundant. Local sticker OCR and checks still run.
      skipSheetText=!textChecked && visualComplete() &&
        geometryDetections.every(d=>(observations.get(d)??0)>=2);
      if(!skipSheetText)await checkText();
      if(options?.cancelled())return [];
      // In fast mode, text/printed EAN geometry is the normal independent
      // detector. Only a completely unreadable sheet gets a tiny physical
      // pass; large PNGs and JS pixel decoders are otherwise Deep-only.
      if(fast && options?.visualRecovery && options.checkStickers && !checked && !currentBoxes().length){
        const start=Date.now();
        releaseBitmap();onProgress?.({phase:"stickers",method:"visual"});
        try{shapes=await findStickerShapes(scanUri,imageWidth,imageHeight,520);checked=shapes.length>0;}
        catch{/* Report unavailable so the operator inspects or uses Deep scan */}
        finally{const ms=Date.now()-start;visualMs+=ms;stickerCheckMs+=ms;}
      }
      if(options?.cancelled())return [];
      refreshAnchors();
      if(!tiledComplete()){
        const boxes=currentBoxes();
        const needsGrid=failed || boxes.length<3 || hasGap(boxes) ||
          uncertain.some(u=>!u.unsupported && !geometryDetections.some(d=>overlapsSameBarcode(d.bounds,u.bounds))) ||
          boxes.some(b=>Math.max(b.width,b.height)<190);
        const originalWindows=recoveryWindows(boxes,imageWidth,imageHeight);
        // Targeted and speculative searches share a single budget rather than
        // stacking up to twelve extra passes on top of the original retries.
        // Reserve the full legacy recovery allowance when independent checking
        // is unavailable; cap production recovery even on very noisy sheets.
        const targets:Bounds[]=[];
        for(const b of [...shapes,...textAnchors])
          if(unresolvedAnchor(b) && !targets.some(t=>sameSticker(t,b)))targets.push(b);
        const legacyBudget=(needsGrid?4:0)+originalWindows.length;
        const budget=options?.checkStickers
          ? Math.min(shapes.length || textAnchors.length?12:16,Math.max(legacyBudget,Math.min(targets.length,2)))
          : 16;
        let used=0;
        const scannedAreas:ReturnType<typeof windowAt>[]=[];
        const searched=(area:ReturnType<typeof windowAt>)=>scannedAreas.some(old=>
          Math.abs(old.originX+old.width/2-area.originX-area.width/2)<Math.min(old.width,area.width)*.25 &&
          Math.abs(old.originY+old.height/2-area.originY-area.height/2)<Math.min(old.height,area.height)*.25);
        const targeted=targets.slice(0,Math.min(4,budget));
        for(const b of targeted){
          if(options?.cancelled())return [];
          if(!unresolvedAnchor(b))continue;
          const area=windowAt(midX(b),midY(b),b.width*2.8,Math.max(b.height*2.4,b.width*1.1),imageWidth,imageHeight);
          if(searched(area))continue;
          recoveryReads++;
          onProgress?.({phase:"recovery",completed:used++,total:budget});
          scannedAreas.push(area);
          try{await scanRegion(area,4,1280);}catch{failed=true;}
        }
        refreshAnchors();
        if(needsGrid && !tiledComplete()){
          for(let i=0;i<4 && used<budget;i++){
            if(options?.cancelled())return [];
            recoveryReads++;
            onProgress?.({phase:"recovery",completed:used++,total:budget});
            try { await scanTile(i%2,Math.floor(i/2),2,true); } catch { failed=true; }
          }
        }
        refreshAnchors();
        if(!tiledComplete()){
          for(const area of recoveryWindows(currentBoxes(),imageWidth,imageHeight)){
            if(used>=budget)break;
            if(options?.cancelled()) return [];
            if(searched(area))continue;
            recoveryReads++;
            onProgress?.({phase:"recovery",completed:used++,total:budget});
            scannedAreas.push(area);
            try { await scanRegion(area,4,1280); } catch { /* Retain successful reads. */ }
          }
        }
      }
    }
  } finally { releaseBitmap(); }
  if(options?.cancelled())return [];
  if (options) for (const partial of uncertain) {
    if (!geometryDetections.some(d=>overlapsSameBarcode(d.bounds,partial.bounds))) geometryDetections.push(partial);
  }
  if(options?.checkStickers && !options.cancelled()){
    // Preserve all still-unread physical/text anchors as review entries.
    for(const bounds of shapes){
      if(unresolvedAnchor(bounds))
        geometryDetections.push({bounds,barcode:"",possible:true,issue:"Possible missed sticker · check label"});
    }
    // Re-estimate text geometry using the completed native detections, keeping
    // the original OCR observations rather than recognizing the sheet again.
    for(const bounds of stickerCandidates(lines,geometryDetections.map(d=>d.bounds),imageWidth,imageHeight))
      geometryDetections.push({bounds,barcode:"",possible:true,issue:"Possible missed sticker · check label"});
    const boxes=geometryDetections.filter(d=>!d.possible).map(d=>d.bounds);
    const regions=geometryDetections.map(d=>({
      d,crop:labelCropRegion(imageWidth,imageHeight,d.bounds,boxes,d.possible),local:new Set<string>()
    }));
    for(const {frame:f,text} of lines){
      if(!f || !(printedEans(text).length || /\d[.,]\d{3}/.test(text))) continue;
      const y=f.top+f.height/2;
      const matches=regions.filter(({crop})=>f.left>=crop.originX && f.left+f.width<=crop.originX+crop.width &&
        y>=crop.originY && y<=crop.originY+crop.height);
      if(matches.length===1) matches[0].local.add(text);
    }
    for(const {d,local} of regions){
      if(!d.unsupported && d.bounds.height<=d.bounds.width) d.smartText=[...local].join("\n");
    }
    options.checkStickers(checked);
  }
  const detections=geometryDetections.filter(d=>
    (!expectedPrefix || d.barcode.startsWith(expectedPrefix)) && (!d.issue || options));
  const widths = detections.map(item => item.bounds.width).sort((a, b) => a - b);
  const medianWidth = widths.length ? widths[Math.floor(widths.length / 2)] : imageWidth * 0.03;
  // Allow normal camera perspective/skew within a printed column. The prior
  // tight tolerance split labels from the same column into separate columns.
  const columnTolerance = Math.max(28, medianWidth * 1.35, imageWidth * 0.012);
  const columns: Array<{ center: number; items: typeof detections }> = [];
  for (const detection of [...detections].sort((a, b) =>
    (a.bounds.x + a.bounds.width / 2) - (b.bounds.x + b.bounds.width / 2)
  )) {
    const center = detection.bounds.x + detection.bounds.width / 2;
    let column = columns.find(item => Math.abs(item.center - center) <= columnTolerance);
    if (!column) { column = { center, items: [] }; columns.push(column); }
    column.items.push(detection);
    column.center = column.items.reduce((sum, item) => sum + item.bounds.x + item.bounds.width / 2, 0) / column.items.length;
  }
  columns.sort((a, b) => a.center - b.center);
  const orderedDetections: Array<Located & { column: number; row: number; scanOrder: number }> = [];
  for (let columnIndex = 0; columnIndex < columns.length; columnIndex++) {
    const orderedInColumn = [...columns[columnIndex].items].sort((a, b) =>
      (a.bounds.y + a.bounds.height / 2) - (b.bounds.y + b.bounds.height / 2)
    );
    for (let rowIndex = 0; rowIndex < orderedInColumn.length; rowIndex++) {
      orderedDetections.push({ ...orderedInColumn[rowIndex], column: columnIndex + 1, row: rowIndex + 1, scanOrder: orderedDetections.length + 1 });
    }
  }
  const cropped: CroppedSheetLabel[] = [];
  const allBounds = geometryDetections.filter(item=>!item.possible).map(item => item.bounds);
  const rotationFiles=new Set<string>();
  const keptPreviews=new Set<string>();
  const rotatedSheet = createSheetRotationCache(
    { uri: scanUri, width: imageWidth, height: imageHeight },
    async turn => {
      const photo=await ImageManipulator.manipulateAsync(scanUri, [{ rotate: turn === 1 ? 90 : turn === 3 ? 270 : 180 }], {
        compress: 1, format: ImageManipulator.SaveFormat.JPEG
      });
      rotationFiles.add(photo.uri);
      return photo;
    }
  );
  const detectionMs=Date.now()-started;
  const labelStarted=Date.now();
  sheetPublished=!!onProgress;
  onProgress?.({ phase:"detected", detections:orderedDetections, width:imageWidth,height:imageHeight,uri:scanUri });
  function finish(label:CroppedSheetLabel) {
    if(label.photoUri)keptPreviews.add(label.photoUri);
    cropped.push(label);
    onProgress?.({phase:"checked",label});
  }
  try {
  for (let index = 0; index < orderedDetections.length; index++) {
    if(options?.cancelled()) return [];
    const detection = orderedDetections[index];
    onProgress?.({
      phase: "cropping",
      current: index + 1,
      total: detections.length,
      barcode: detection.barcode,
      bounds: detection.bounds
    });
    // Keep excluded PLUs in spatial ordering and the rejection report.
    if(detection.unsupported || (options && validLearningBarcode(detection.barcode) && !options.include(detection.barcode))) {
      finish({...detection,photoUri:"", ocrText:""});
      continue;
    }
    // A vertical EAN means the physical label is sideways. Rotate the sheet
    // and its barcode geometry together before calculating the sticker crop.
    const preferredTurns:SheetQuarterTurn[]=detection.bounds.height>detection.bounds.width*1.18?[1,3]:[0,2];
    const turns=fast?preferredTurns.slice(0,1):preferredTurns;
    let best: { score: number; text: string } | null = null;
    // OCR retries may read sideways. Only a geometry-aligned crop can be
    // displayed. Prefer the original sheet direction when evidence is weak.
    let attemptedOcr = false;
    let previewUri = "";
    let previewEvidence = 0;
    const scratch=new Set<string>();
    try {
    orientations: for (const turn of turns) {
      try {
        const rotated = await rotatedSheet(turn);
        const b = detection.bounds;
        const box: Bounds = turn === 0 ? b : turn === 1
          ? { x: imageHeight - b.y - b.height, y: b.x, width: b.height, height: b.width }
          : turn === 3
            ? { x: b.y, y: imageWidth - b.x - b.width, width: b.height, height: b.width }
            : { x: imageWidth - b.x - b.width, y: imageHeight - b.y - b.height, width: b.width, height: b.height };
        const neighbours = allBounds.map(other => {
          if (other === b) return box;
          if (turn === 1) return { x: imageHeight - other.y - other.height, y: other.x, width: other.height, height: other.width };
          if (turn === 3) return { x: other.y, y: imageWidth - other.x - other.width, width: other.height, height: other.width };
          if (turn === 2) return { x: imageWidth - other.x - other.width, y: imageHeight - other.y - other.height, width: other.width, height: other.height };
          return other;
        });
        const crop = labelCropRegion(rotated.width, rotated.height, box, neighbours,detection.possible);
        const sticker = await ImageManipulator.manipulateAsync(rotated.uri, [{
          crop: { originX: crop.originX, originY: crop.originY, width: crop.width, height: crop.height }
        }], { compress: 0.94, format: ImageManipulator.SaveFormat.JPEG });
        scratch.add(sticker.uri);
        if (!previewUri) previewUri = sticker.uri;
        // Single-rate production still needs a sticker image for review.
        const sheetEvidence=detection.smartText||"";
        const trustedSheetText=fast && !detection.issue &&
          printedEans(sheetEvidence).length===1 && printedEans(sheetEvidence)[0]===detection.barcode &&
          /WEIGHT/i.test(sheetEvidence) && /UNIT\s*PRICE/i.test(sheetEvidence) && /TOTAL/i.test(sheetEvidence) &&
          options?.accept(detection.barcode,sheetEvidence);
        if(trustedSheetText){best={score:1,text:sheetEvidence};break orientations;}
        if ((!fast && detection.issue) || detection.issue?.startsWith("Conflicting reads") ||
          options?.skipOcr?.(detection.barcode) || (fast && detection.possible && printedEans(sheetEvidence).length===1)) {
          best = {score:0,text:""};
          break orientations;
        }
        attemptedOcr = true;
        // Try all four readable orientations after isolating the sticker.
        for (const stickerTurn of fast?[0]:[0,90,180,270]) {
          if(options?.cancelled()) return [];
          let score = 0;
          let recognizedText = "";
          const ocrStarted=Date.now();
          try {
            // Rotate and upscale in one native operation. Previously every
            // sideways retry encoded/decoded two temporary JPEGs.
            const oddTurn=stickerTurn===90 || stickerTurn===270;
            const candidateWidth=oddTurn?sticker.height:sticker.width;
            const candidateHeight=oddTurn?sticker.width:sticker.height;
            const actions:ImageManipulator.Action[]=[];
            if(stickerTurn!==0)actions.push({rotate:stickerTurn});
            if(fast){
              // One native OCR attempt on a bounded sticker image, not eight
              // rotations/upscales and multiple JS enhance/rectify passes.
              if(Math.max(candidateWidth,candidateHeight)!==1200)
                actions.push({resize:candidateWidth>=candidateHeight?{width:1200}:{height:1200}});
            }else if(candidateWidth<1800)actions.push({resize:{width:1800}});
            const ocrCandidate=actions.length
              ? await ImageManipulator.manipulateAsync(sticker.uri,actions,{compress:1,format:ImageManipulator.SaveFormat.JPEG})
              : sticker;
            if(ocrCandidate.uri!==sticker.uri)scratch.add(ocrCandidate.uri);
            labelOcrReads++;
            const recognized = await TextRecognition.recognize(ocrCandidate.uri);
            recognizedText = String(recognized.text || "");
            if(fast){
              const nativeLines=(recognized.blocks??[]).flatMap(block=>block.lines.flatMap(line=>[line,...(line.elements??[])]));
              const fields=nativeStickerFields(nativeLines);
              if(fields)recognizedText=[recognizedText,fields].filter(Boolean).join("\n");
            }
            const text = recognizedText.toUpperCase();
            const lines = text.split(/\r?\n/).filter(line => line.trim()).length;
            score = text.length + lines * 4 +
              (/(?:NET\s*)?WEIGHT|\bWT\b|الوزن/.test(text) ? 35 : 0) +
              (/TOTAL|إجمالي السعر/.test(text) ? 25 : 0) +
              (/PRICE|BD\s*\/\s*KG|BHD\s*\/\s*KG/.test(text) ? 35 : 0) +
              (/BEEF|PAKISTAN|ALHELLI/.test(text) ? 20 : 0) +
              (candidateWidth >= candidateHeight ? 3 : 0);
          } catch { score = 0; }
          finally{labelOcrMs+=Date.now()-ocrStarted;}
          if (stickerTurn === 0) {
            const evidence = [/ALHELLI/i,/WEIGHT|الوزن/i,/PRICE/i,/TOTAL/i,/\bKG\b/i]
              .filter(pattern => pattern.test(recognizedText)).length;
            if (turn === turns[0] || (evidence >= 2 && evidence > previewEvidence)) {
              previewEvidence = evidence;
              previewUri = sticker.uri;
            }
          }
          // A readable upright sticker with three numeric fields benefits
          // from cell isolation instead of seven further rotation attempts.
          const isolate=options?.recover && stickerTurn===0 && previewEvidence>=2 &&
            (recognizedText.match(/\b\d{1,2}[.,]\d{3}\b/g)?.length ?? 0)>=3;
          if (options?.accept(detection.barcode,recognizedText) || isolate) {
            best = {score,text:recognizedText};
            break orientations;
          }
          if (!best || score > best.score) best = { score, text: recognizedText };
        }
      } catch { /* Try the opposite orientation before abandoning this label. */ }
    }
    if (best) {
      const label={...detection,photoUri:previewUri,ocrText:best.text,
      issue:detection.issue || (attemptedOcr && !best.text.trim() ? "Text unreadable · check sticker" : undefined)};
      if(options?.cancelled()) return [];
      const recoveryStarted=Date.now();
      if(!fast && options?.visualRecovery && label.photoUri && !validLearningBarcode(label.barcode)){
        try{
          const retry=await secondaryRead(label.photoUri);
          if(retry.codes.length===1 && retry.repeated){
            const candidate=retry.codes[0];
            const printed=printedEans([label.smartText,label.ocrText].join("\n"));
            if(printed.some(code=>code!==candidate)){
              label.issue="Conflicting reads · check barcode";
            }else{
              label.barcode=candidate;
              label.possible=false;
              label.issue="Check recovered barcode";
            }
          }else if(retry.codes.length>1)label.issue="Conflicting reads · check barcode";
        }catch{/* Keep uncertain label in review */}
      }
      await (fast?options?.fastRecover:options?.recover)?.(label);
      labelRecoveryMs+=Date.now()-recoveryStarted;
      if(options?.cancelled()) return [];
      finish(label);
    } else if (options) finish({...detection,photoUri:"",ocrText:"",issue:detection.issue || "Sticker crop failed · check label"});
    } finally {
      for(const path of scratch)if(!keptPreviews.has(path) && !rotationFiles.has(path))discard(path);
    }
  }
  options?.metrics?.({nativeReads,recoveryReads,detectionMs,stickerCheckMs,labelMs:Date.now()-labelStarted,mode:fast?"fast":"deep",visualMs,sheetTextMs,labelOcrReads,labelOcrMs,labelRecoveryMs});
  return cropped;
  } finally {
    for(const path of rotationFiles)if(!keptPreviews.has(path))discard(path);
  }
  } finally {
    // Before progress publishes a normalized sheet, no UI owns that copy.
    if(!sheetPublished && scanUri!==uri)try{new File(scanUri).delete();}catch{}
  }
}

type Positioned={bounds:Bounds;column:number;row:number};
export function insertionPosition(items:Positioned[],bounds:Bounds){
  const closest=[...items].sort((a,b)=>Math.abs(midX(a.bounds)-midX(bounds))-Math.abs(midX(b.bounds)-midX(bounds)))[0];
  const column=closest && Math.abs(midX(closest.bounds)-midX(bounds))<=1.35*Math.max(bounds.width,closest.bounds.width)
    ? closest.column : Math.max(0,...items.map(d=>d.column))+1;
  const row=1+items.filter(d=>d.column===column && midY(d.bounds)<midY(bounds)).length;
  return {column,row};
}

export async function retryAt(uri:string,width:number,height:number,items:Positioned[],x:number,y:number){
  const boxes=items.map(d=>d.bounds);
  const size=median(boxes.map(b=>b.width)) || width*.08;
  const near=(b:Bounds)=>Math.abs(midX(b)-x)<b.width*.75 && Math.abs(midY(b)-y)<Math.max(b.height,b.width*.45);
  if(boxes.some(near)) return null;
  let found:Located|undefined;
  for(const factor of [2.6,4]){
    const crop=windowAt(x,y,size*factor,size*factor*.68,width,height);
    try {
      const tile=await ImageManipulator.manipulateAsync(uri,[{crop},{resize:{width:Math.min(1440,crop.width*5)}}],
        {compress:1,format:ImageManipulator.SaveFormat.PNG});
      try {
      const sx=crop.width/tile.width,sy=crop.height/tile.height;
      const candidates:Located[]=[];
      for(const item of await readDetections(tile.uri)){
        const b=item.boundingBox,barcode=String(item.rawValue || item.value || "").trim();
        if(item.format!==32 || !b || !validLearningBarcode(barcode)) continue;
        const bounds={x:crop.originX+b.x*sx,y:crop.originY+b.y*sy,width:b.width*sx,height:b.height*sy};
        if(near(bounds) && !boxes.some(other=>overlapsSameBarcode(other,bounds))) candidates.push({bounds,barcode});
      }
      if(candidates.length===1){found=candidates[0];break;}
      }finally{if(tile.uri!==uri)try{new File(tile.uri).delete();}catch{}}
    } catch { /* Try a wider crop, then offer a manual row. */ }
  }
  const bounds=found?.bounds ?? {x:Math.max(0,Math.min(width-size,x-size/2)),y:Math.max(0,Math.min(height-size*.4,y-size*.2)),width:size,height:size*.4};
  if(boxes.some(b=>overlapsSameBarcode(b,bounds))) return null;
  const crop=labelCropRegion(width,height,bounds,boxes);
  const photo=await ImageManipulator.manipulateAsync(uri,[{crop}],{compress:1,format:ImageManipulator.SaveFormat.JPEG});
  return {...insertionPosition(items,bounds),bounds,barcode:found?.barcode ?? "",photoUri:photo.uri,
    issue:found?"Check recovered barcode":"Enter the printed barcode"};
}


// Only unresolved stickers reach this pass. Keep the original review image.
export async function readStickerDetail(uri:string,needDigits=true,cancelled=()=>false,rectifyRetry=false){
  const photo=await ImageManipulator.manipulateAsync(uri,[{resize:{width:800}}],
    {compress:1,format:ImageManipulator.SaveFormat.PNG});
  const scratch=new File(photo.uri);
  const text:string[]=[];
  try{
    const result=await TextRecognition.recognize(photo.uri);
    const lines=(result.blocks ?? []).flatMap(b=>b.lines);
    text.push(result.text || "");
    for(const line of lines) if(printedEans(line.text).length) text.push(line.text);
    if(!cancelled() && photo.width>=photo.height && photo.height>=250 && photo.width<=1000 && photo.uri!==uri){
      try{
        const cells=await fieldImage(await scratch.bytes(),tilt(lines));
        scratch.write(cells);
        const isolated=await TextRecognition.recognize(photo.uri);
        text.push(fieldText(isolated.blocks.flatMap(b=>b.lines)));
      }catch{ /* Keep the full crop reading if the bitmap cannot be enhanced. */ }
    }
    if(rectifyRetry && !cancelled())try{
      const corrected=await correctedPhoto(uri);
      if(corrected){
        try{
          const result=await TextRecognition.recognize(corrected);
          text.push(result.text || "");
        }finally{try{new File(corrected).delete();}catch{}}
      }
    }catch{/* OCR observations remain available */}
    if(needDigits && !cancelled() && !printedEans(text.join("\n")).length){
      const strip=await ImageManipulator.manipulateAsync(uri,[{resize:{width:1700}},{crop:{
        originX:0,originY:Math.floor(photo.height*1700/photo.width*.61),width:969,
        height:Math.max(1,Math.floor(photo.height*1700/photo.width*.39)-3)}}],{format:ImageManipulator.SaveFormat.PNG});
      try{
        const digits=await TextRecognition.recognize(strip.uri);
        text.push(...printedEans(digits.text || ""));
      }finally{if(strip.uri!==uri) try{new File(strip.uri).delete();}catch{}}
    }
  }catch(error){if(!text.length) throw error;}
  finally{if(photo.uri!==uri) try{scratch.delete();}catch{}}
  return text.join("\n");
}

// Recheck one sticker without the sheet's spatial deduplication. A second
// sticker in a close-up must never silently replace the selected row.
export async function rescanLabel(uri:string,useSecondary=true){
  const codes=new Set<string>();
  async function scan(photo:string){
    try{
      for(const hit of await readDetections(photo)){
        const code=String(hit.rawValue || hit.value || "").trim();
        if(hit.format===32 && /^\d{13}$/.test(code) && validLearningBarcode(code)) codes.add(code);
      }
    }catch{ /* OCR can still recover printed fields. */ }
  }
  await scan(uri);
  if(!codes.size){
    for(const rotate of [0,-6,6]){
      try{
        const enlarged=await ImageManipulator.manipulateAsync(uri,[{resize:{width:1500}},...(rotate?[{rotate}]:[])],
          {format:ImageManipulator.SaveFormat.PNG});
        try{await scan(enlarged.uri);}
        finally{if(enlarged.uri!==uri) try{new File(enlarged.uri).delete();}catch{}}
      }catch{ /* Continue with the next angle. */ }
      if(codes.size) break;
    }
  }
  if(useSecondary && !codes.size)try{
    const recovered=await secondaryRead(uri);
    if(recovered.repeated || recovered.codes.length>1) recovered.codes.forEach(code=>codes.add(code));
  }catch{/* Primary and OCR remain available */}
  const text=await readStickerDetail(uri,!codes.size,()=>false,useSecondary).catch(()=>"");
  const scanned=codes.size===1?[...codes][0]:"";
  for(const code of printedEans(text)) codes.add(code);
  return {text,scanned,barcode:codes.size===1?[...codes][0]:"",conflict:codes.size>1};
}
