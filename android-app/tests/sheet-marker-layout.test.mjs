import {test} from "node:test";
import assert from "node:assert/strict";
import {sheetMarkerLayout} from "../lib/sheet-marker-layout.ts";
const det=(x,y,width=70,height=25,state="verified")=>({state,bounds:{x,y,width,height}});
const overlaps=(a,b)=>a.x<b.x+b.width && a.x+a.width>b.x && a.y<b.y+b.height && a.y+a.height>b.y;
test("tiny barcodes and missed stickers all receive readable numbers",()=>{
  const image={width:3000,height:4000},area={width:300,height:400};
  const markers=sheetMarkerLayout([det(20,20),det(700,900,30,10,"possible"),det(2900,3900,40,10,"review"),det(2000,1400,20,6,"excluded")],image,area);
  assert.deepEqual(markers.map(m=>m.number),[1,2,3,4]);
  for(const {badge} of markers){
    assert.ok(badge.width>=22 && badge.height>=19);
    assert.ok(badge.x>=0 && badge.y>=0 && badge.x+badge.width<=area.width && badge.y+badge.height<=area.height);
  }
});
test("adjacent small numbers use different positions and dismissed items keep their original indices",()=>{
  const image={width:1200,height:1600},area={width:300,height:400};
  const labels=[det(100,100),det(120,180),{...det(130,255),dismissed:true},det(141,270)];
  const markers=sheetMarkerLayout(labels,image,area);
  assert.deepEqual(markers.map(m=>m.number),[1,2,4]);
  for(let i=0;i<markers.length;i++)for(let j=i+1;j<markers.length;j++)
    assert.ok(!overlaps(markers[i].badge,markers[j].badge));
});
test("three-digit numbers have enough width and stay inside letterboxed landscape view",()=>{
  const image={width:1600,height:900},area={width:320,height:450};
  const many=Array.from({length:110},(_,i)=>det(20+(i%11)*130,20+Math.floor(i/11)*80,40,14));
  const markers=sheetMarkerLayout(many,image,area);
  assert.equal(markers.length,110);
  assert.equal(markers[109].number,110);
  assert.ok(markers[109].badge.width>=34);
  assert.ok(markers.every(m=>m.badge.x>=0 && m.badge.x+m.badge.width<=area.width && m.badge.y>=0 && m.badge.y+m.badge.height<=area.height));
});
