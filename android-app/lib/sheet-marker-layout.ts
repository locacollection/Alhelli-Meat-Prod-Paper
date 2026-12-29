type Rect={x:number;y:number;width:number;height:number};
type Size={width:number;height:number};
type Detection={bounds:Rect;state:string;dismissed?:boolean};
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const overlap=(a:Rect,b:Rect)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x))*
  Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
export type SheetMarker={index:number;number:number;mask:Rect;badge:Rect};
export function sheetMarkerLayout(detections:Detection[],image:Size,area:Size):SheetMarker[]{
  if(!(area.width>0 && area.height>0 && image.width>0 && image.height>0))return [];
  const scale=Math.min(area.width/image.width,area.height/image.height);
  const offsetX=(area.width-image.width*scale)/2,offsetY=(area.height-image.height*scale)/2;
  const markers:SheetMarker[]=[];
  const within=(x:number,y:number,width:number,height:number):Rect=>{
    width=Math.min(area.width,width);height=Math.min(area.height,height);
    return {x:clamp(x,0,area.width-width),y:clamp(y,0,area.height-height),width,height};
  };
  for(const [index,d] of detections.entries()){
    if(d.dismissed)continue;
    const b=d.bounds, x=offsetX+b.x*scale,y=offsetY+b.y*scale,w=b.width*scale,h=b.height*scale;
    if(!Number.isFinite(x+y+w+h) || w<=0 || h<=0)continue;
    const possible=d.state==="possible";
    const mask=possible?within(x-w*.35,y-w*1.52,Math.max(10,w*2.95),Math.max(7,h+w*1.52+2)):
      within(x,y,Math.max(w,10),Math.max(h,7));
    const number=index+1,bw=Math.max(22,String(number).length*8+10),bh=19;
    const cx=mask.x+mask.width/2,cy=mask.y+mask.height/2;
    // Prefer the barcode's top edge. If it would cover another number,
    // try nearby positions before allowing any overlap on very dense sheets.
    const choices=[
      [cx-bw/2,mask.y-bh-1],[cx-bw/2,mask.y+mask.height+1],
      [mask.x+bw*.05,cy-bh/2],[mask.x+mask.width-bw,cy-bh/2],
      [mask.x-bw-1,cy-bh/2],[mask.x+mask.width+1,cy-bh/2],
      [cx-bw/2,mask.y-bh*2-2],[cx-bw/2,mask.y+mask.height+bh+2]
    ];
    let badge=within(choices[0][0],choices[0][1],bw,bh),best=Infinity;
    for(const [px,py] of choices){
      const candidate=within(px,py,bw,bh);
      const covered=markers.reduce((sum,m)=>sum+overlap(m.badge,candidate),0);
      const score=covered*10+Math.hypot(candidate.x+bw/2-cx,candidate.y+bh/2-cy);
      if(score<best){best=score;badge=candidate;}
    }
    markers.push({index,number,mask,badge});
  }
  return markers;
}
