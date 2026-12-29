import test from "node:test";
import assert from "node:assert/strict";
import {encode,decode} from "fast-png";
import {fieldImage,fieldText,tilt} from "../lib/sticker-fields.ts";

test("separate numeric bands reject crossing lines and retain conflicting readings",()=>{
  const lines=["3,960","3.500","13.860"].map((text,i)=>({text,frame:{top:i*180+60,height:40}}));
  lines.push({text:"9.999",frame:{top:158,height:38}});
  assert.equal(fieldText(lines),"WEIGHT 3.960\nUNIT PRICE 3.500\nTOTAL PRICE 13.860");
});
test("tilt correction and contrast recovery on a dark synthetic sticker",async()=>{
  const w=800,h=520,data=new Uint8Array(w*h*3).fill(62);
  const angle=tilt([.1,.1,-.4].map(m=>({cornerPoints:[{x:0,y:0},{x:100,y:m*100}]})));
  assert.equal(angle,Math.atan2(10,100));
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const distance=Math.abs(y-(.66*h+.1*(x-.4*w)));
    if(x>230 && x<410 && distance<14) data.fill(24+Math.round(distance),3*(y*w+x),3*(y*w+x)+3);
  }
  const png=await fieldImage(encode({width:w,height:h,channels:3,data}),angle);
  const image=decode(png);
  assert.equal(image.channels,1);
  for(const x of [150,240,335]) assert.ok(image.data[90*480+x]<45);
  assert.ok(image.data[34*480+240]>230);
  assert.ok(image.data.slice(180*480).every(n=>n===255));
});
