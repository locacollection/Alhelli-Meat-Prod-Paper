import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {stickerShapes,project,rectify,photoQuality,sameSticker} from "../lib/sheet-vision.ts";
import {clampZoom,pinchZoom,unzoom,initialZoom} from "../lib/zoom-frame.ts";
import {scanTask} from "../lib/scan-queue.ts";

const rgb=(width,height,color=[180,151,145])=>{
  const data=new Uint8Array(width*height*3);
  for(let i=0;i<data.length;i+=3)data.set(color,i);
  return {width,height,channels:3,data};
};
function fill(image,x,y,w,h,color){
  for(let v=y;v<y+h;v++)for(let u=x;u<x+w;u++)image.data.set(color,(v*image.width+u)*3);
}
test("visual green field pairs detect four physical stickers without text or a barcode",()=>{
  const image=rgb(640,800);
  for(const x of [20,310])for(const y of [50,340]){
    fill(image,x,y,230,180,[232,214,209]);
    fill(image,x+25,y+50,48,40,[88,123,22]);
    fill(image,x+120,y+50,48,40,[88,123,22]);
    // Thin white field rules should not split the physical sticker.
    fill(image,x+25,y+69,48,2,[232,214,209]);
    fill(image,x+120,y+69,48,2,[232,214,209]);
  }
  const hits=stickerShapes(image);
  assert.equal(hits.length,4);
  assert.ok(hits.every(h=>h.bars.width>70 && h.bars.height>16));
  assert.equal(stickerShapes(rgb(640,800)).length,0);
  assert.ok(sameSticker(hits[0].bars,{...hits[0].bars,x:hits[0].bars.x+10}));
  assert.ok(!sameSticker(hits[0].bars,hits[3].bars));
});
test("paired panels cannot be reused as another sticker",()=>{
  const image=rgb(640,400);
  for(const x of [30,125,220,315])fill(image,x,100,48,40,[80,120,20]);
  assert.equal(stickerShapes(image).length,2);
});
test("projective correction maps all four corners and produces an upright bounded RGB raster",()=>{
  const quad=[{x:160,y:230},{x:560,y:240},{x:540,y:370},{x:170,y:360}];
  const map=project(quad);
  [[0,0],[1,0],[1,1],[0,1]].forEach(([u,v],i)=>{
    const got=map(u,v);
    assert.ok(Math.hypot(got.x-quad[i].x,got.y-quad[i].y)<1e-6);
  });
  const image=rgb(800,600);
  const corrected=rectify(image,quad);
  assert.ok(corrected && corrected.width>corrected.height);
  assert.equal(corrected.data.length,corrected.width*corrected.height*3);
  assert.equal(project([{x:1,y:1},{x:2,y:2},{x:3,y:3},{x:4,y:4}]),null);
});
test("camera quality detects dark flat images, glare and very small labels",()=>{
  const dark=photoQuality(rgb(320,260,[22,25,24]));
  assert.ok(dark.flags.includes("Too dark"));
  assert.ok(dark.flags.includes("Hold steady · improve focus"));
  const glare=rgb(320,260);
  fill(glare,50,40,160,110,[255,255,255]);
  assert.ok(photoQuality(glare).flags.includes("Possible glare"));
  const distant=rgb(640,480);
  fill(distant,150,80,12,9,[70,130,20]);
  fill(distant,178,80,12,9,[70,130,20]);
  assert.ok(photoQuality(distant).flags.includes("Move closer"));
});
const stubs={
  "expo-file-system":"export class File {}",
  "expo-image-manipulator":"export const SaveFormat={PNG:'png'};"
};
const hooks=registerHooks({resolve(spec,ctx,next){
  if(stubs[spec])return {shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(stubs[spec])};
  return next(["./sheet-vision","./barcode-learning-core"].includes(spec)?spec+".ts":spec,ctx);
}});
const {alternateDecode}=await import("../lib/vision-photo.ts");
hooks.deregister();
// EAN-13 fixture encoded independently from the ZXing decoder.
const left=["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
const parity=["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];
const invert=s=>s.replace(/[01]/g,c=>c==="0"?"1":"0");
function bars(code){
  return "101"+[...code.slice(1,7)].map((n,i)=>parity[+code[0]][i]==="L"?left[+n]:invert([...left[+n]].reverse().join(""))).join("")+
    "01010"+[...code.slice(7)].map(n=>invert(left[+n])).join("")+"101";
}
function paintBarcode(image,code,y,h,reverse=false){
  const pattern=reverse?[...bars(code)].reverse().join(""):bars(code);
  [...pattern].forEach((b,i)=>{if(b==="1")fill(image,60+i*4,y,4,h,[15,15,15]);});
}
function ean(raw){return raw+(10-[...raw].reduce((sum,n,i)=>sum+(+n)*(i%2?3:1),0)%10)%10;}
test("ZXing independently recovers repeated checksum-valid printed bars, including reverse direction",async()=>{
  const code=ean("966780103310");
  for(const reverse of [false,true]){
    const image=rgb(500,230,[230,230,230]);
    paintBarcode(image,code,110,80,reverse);
    assert.deepEqual(await alternateDecode(image),{codes:[code],repeated:true});
  }
});
test("ZXing rejects bad checksum and prevents automatic selection of conflicting barcodes",async()=>{
  const code=ean("966780103310"), other=ean("966777013860");
  const bad=rgb(500,230,[230,230,230]);
  paintBarcode(bad,code.slice(0,12)+((+code[12]+1)%10),50,100);
  assert.deepEqual(await alternateDecode(bad),{codes:[],repeated:false});
  const clash=rgb(500,260,[230,230,230]);
  paintBarcode(clash,code,30,65);
  paintBarcode(clash,other,140,65);
  const result=await alternateDecode(clash);
  assert.deepEqual(new Set(result.codes),new Set([code,other]));
  assert.equal(result.repeated,false);
});
test("zoom preserves the pinch anchor and maps a tap back to the exact sticker",()=>{
  const area={width:320,height:500},point={x:120,y:195};
  const z=pinchZoom(initialZoom,area,point,point,3);
  const tapped=unzoom(z,area,point.x,point.y);
  assert.ok(Math.abs(tapped.x-point.x)<1e-8 && Math.abs(tapped.y-point.y)<1e-8);
  assert.deepEqual(clampZoom({scale:20,x:9000,y:-9000},area),{scale:5,x:640,y:-1000});
});
test("background sheet and manual rescan are serialized and failure does not block remaining sheets",async()=>{
  let resolve;const order=[];
  const first=scanTask(async()=>{order.push("sheet 1");await new Promise(r=>resolve=r);});
  await Promise.resolve();
  const retry=scanTask(async()=>{order.push("manual retry");throw Error("unreadable");});
  const next=scanTask(async()=>{order.push("sheet 2");return 2;});
  assert.deepEqual(order,["sheet 1"]);
  resolve();await first;await assert.rejects(retry,/unreadable/);assert.equal(await next,2);
  assert.deepEqual(order,["sheet 1","manual retry","sheet 2"]);
});
