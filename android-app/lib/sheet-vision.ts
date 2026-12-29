export type Point={x:number;y:number};
export type Rect={x:number;y:number;width:number;height:number};
export type Quad=[Point,Point,Point,Point];
export type Raster={width:number;height:number;channels:number;data:ArrayLike<number>;depth?:number};
type Panel=Rect & {quad:Quad;area:number};
export type Sticker={bars:Rect;grid:Quad};
const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n));
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
const center=(r:Rect)=>({x:r.x+r.width/2,y:r.y+r.height/2});
const green=(r:number,g:number,b:number)=>g>46 && g>r*.94 && g>b*1.24 && g-b>15;

// On AlHelli labels the two separated green panels are a distinctive physical
// pattern. Bridge narrow white text/rules, then pair compatible panels.
export function stickerShapes(image:Raster):Sticker[]{
  const {width:w,height:h,channels:c,data}=image;
  if(c<3 || w<30 || h<30 || w*h>2_200_000) return [];
  const mask=new Uint8Array(w*h);
  for(let i=0,offset=0;i<mask.length;i++,offset+=c){
    const r=data[offset],g=data[offset+1],b=data[offset+2];
    if(green(r,g,b))mask[i]=1;
  }
  const gap=Math.max(2,Math.round(w/260));
  // Row-major bridging keeps memory accesses local in BOTH directions.
  // The previous vertical pass repeatedly jumped over entire scan lines.
  for(let y=0;y<h;y++){
    const base=y*w;
    let last=-gap-2;
    for(let x=0;x<w;x++){
      if(!mask[base+x])continue;
      if(x-last<=gap+1)for(let j=last+1;j<x;j++)mask[base+j]=1;
      last=x;
    }
  }
  const lastY=new Int32Array(w).fill(-gap-2);
  for(let y=0,base=0;y<h;y++,base+=w)for(let x=0;x<w;x++){
    if(!mask[base+x])continue;
    const last=lastY[x];
    if(y-last<=gap+1)for(let j=last+1;j<y;j++)mask[j*w+x]=1;
    lastY[x]=y;
  }
  const queue=new Int32Array(mask.length),panels:Panel[]=[];
  for(let i=0;i<mask.length;i++){
    if(!mask[i])continue;
    let tail=1,head=0;queue[0]=i;mask[i]=0;
    let l=w,r=0,t=h,b=0;
    // Store pixel indices rather than allocating four new Point objects each
    // time a component edge grows. Tiny green speckles allocate nothing.
    let minSum=Infinity,maxDiff=-Infinity,maxSum=-Infinity,minDiff=Infinity;
    let tl=i,tr=i,br=i,bl=i;
    while(head<tail){
      const p=queue[head++],y=Math.floor(p/w),x=p-y*w;
      if(x<l)l=x;if(x>r)r=x;if(y<t)t=y;if(y>b)b=y;
      const sum=x+y,diff=x-y;
      if(sum<minSum){minSum=sum;tl=p;}
      if(diff>maxDiff){maxDiff=diff;tr=p;}
      if(sum>maxSum){maxSum=sum;br=p;}
      if(diff<minDiff){minDiff=diff;bl=p;}
      if(x && mask[p-1]){mask[p-1]=0;queue[tail++]=p-1;}
      if(x<w-1 && mask[p+1]){mask[p+1]=0;queue[tail++]=p+1;}
      if(y && mask[p-w]){mask[p-w]=0;queue[tail++]=p-w;}
      if(y<h-1 && mask[p+w]){mask[p+w]=0;queue[tail++]=p+w;}
    }
    const width=r-l+1,height=b-t+1;
    if(width>=8 && height>=7 && width<=w*.47 && height<=h*.55 &&
       width/height>=.55 && width/height<=5 && tail/(width*height)>.36){
      const point=(p:number)=>({x:p%w,y:Math.floor(p/w)});
      panels.push({x:l,y:t,width,height,area:tail,quad:[point(tl),point(tr),point(br),point(bl)]});
    }
  }
  if(panels.length>220)return [];
  const result:Sticker[]=[];
  // Pair only mutually compatible cells, from closest right-hand panel.
  const used=new Set<Panel>();
  for(const left of panels.sort((a,b)=>a.x-b.x)){
    if(used.has(left))continue;
    const candidates=panels.filter(right=>{
      if(used.has(right))return false;
      const delta=right.x-left.x, ratio=right.width/left.width, hc=right.height/left.height;
      return ratio>.55 && ratio<1.8 && hc>.55 && hc<1.8 &&
        delta>left.width*1.25 && delta<left.width*3.25 &&
        Math.abs(center(right).y-center(left).y)<Math.max(left.height,right.height)*.53;
    }).sort((a,b)=>a.x-b.x);
    const right=candidates[0];
    if(!right)continue;
    // Usual AlHelli label: left panel, weight number, right panel, price.
    const grid:Quad=[left.quad[0],right.quad[1],right.quad[2],left.quad[3]];
    const width=distance(grid[0],grid[1]),height=distance(grid[0],grid[3]);
    if(width<23 || height<8 || height/width>.72)continue;
    const map=project(grid);
    if(!map)continue;
    const estimated=map(.26,1.65),barWidth=width*.68,barHeight=barWidth*.32;
    const bars={x:clamp(estimated.x-barWidth/2,0,w-1),y:clamp(estimated.y-barHeight/2,0,h-1),width:barWidth,height:barHeight};
    bars.width=Math.min(w-bars.x,bars.width);bars.height=Math.min(h-bars.y,bars.height);
    if(bars.width<12 || bars.height<4)continue;
    if(result.some(s=>Math.abs(center(s.bars).x-center(bars).x)<barWidth*.8 && Math.abs(center(s.bars).y-center(bars).y)<barWidth*.75))continue;
    used.add(left);used.add(right);
    result.push({grid,bars});
    if(result.length>=100)break;
  }
  return result;
}

export function sameSticker(a:Rect,b:Rect){
  const u=center(a),v=center(b),size=Math.max(a.width,b.width);
  return Math.abs(u.x-v.x)<size*.78 && Math.abs(u.y-v.y)<size*.78;
}

// Four-corner homography maps the two green field panels back onto a rectangle.
export function project(q:Quad){
  const [a,b,c,d]=q;
  const dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x;
  const dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y;
  const det=dx1*dy2-dx2*dy1;
  if(Math.abs(det)<1e-4)return null;
  const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det;
  // Extreme extrapolation is unsafe with clipped/merged panels.
  if(Math.abs(g)>.35 || Math.abs(h)>.35)return null;
  return (u:number,v:number)=>{
    const den=1+g*u+h*v;
    return {x:(a.x+(b.x-a.x+g*b.x)*u+(d.x-a.x+h*d.x)*v)/den,
      y:(a.y+(b.y-a.y+g*b.y)*u+(d.y-a.y+h*d.y)*v)/den};
  };
}
export function rectify(image:Raster,grid:Quad):Raster|null{
  const map=project(grid);
  if(!map)return null;
  const w=image.width,h=image.height,c=image.channels;
  const angle=Math.atan2(grid[1].y-grid[0].y,grid[1].x-grid[0].x);
  const top=distance(grid[0],grid[1]),bottom=distance(grid[3],grid[2]);
  const left=distance(grid[0],grid[3]),right=distance(grid[1],grid[2]);
  if(Math.abs(angle)<.035 && Math.abs(top-bottom)<top*.035 && Math.abs(left-right)<left*.06)return null;
  const bounds=[map(-.08,-1.35),map(1.48,-1.35),map(1.48,2.3),map(-.08,2.3)];
  if(bounds.some(p=>!Number.isFinite(p.x+p.y) || p.x< -w*.25 || p.x>w*1.25 || p.y< -h*.25 || p.y>h*1.25))return null;
  const width=Math.min(1100,Math.max(360,Math.round(top*2))),height=Math.max(150,Math.round(width*.67));
  const out=new Uint8Array(width*height*3).fill(255);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=map(-.08+1.56*x/(width-1),-1.35+3.65*y/(height-1));
    const sx=Math.round(p.x),sy=Math.round(p.y);
    if(sx>=0 && sx<w && sy>=0 && sy<h){
      const i=(sy*w+sx)*c,o=(y*width+x)*3;
      out[o]=image.data[i];out[o+1]=image.data[i+1];out[o+2]=image.data[i+2];
    }
  }
  return {width,height,channels:3,data:out};
}

export function photoQuality(image:Raster){
  const {width:w,height:h,channels:c,data}=image;
  const gray=new Uint8Array(w*h);
  let sum=0,saturated=0,hot=0;
  for(let i=0;i<gray.length;i++){
    const r=data[i*c],g=c>=3?data[i*c+1]:r,b=c>=3?data[i*c+2]:r;
    const l=(77*r+150*g+29*b)>>8;gray[i]=l;sum+=l;
    if(r>=249 && g>=249 && b>=249)saturated++;
  }
  let lap=0,energy=0,n=0;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x,v=gray[i];
    const e=v*4-gray[i-1]-gray[i+1]-gray[i-w]-gray[i+w];
    lap+=e;energy+=e*e;n++;
    if(v>=249 && gray[i-1]>=249 && gray[i+1]>=249 && gray[i-w]>=249 && gray[i+w]>=249) hot++;
  }
  const mean=sum/Math.max(1,gray.length);
  const variance=energy/Math.max(1,n)-(lap/Math.max(1,n))**2;
  const shapes=stickerShapes(image);
  const flags:string[]=[];
  if(mean<64)flags.push("Too dark");
  if(variance<32)flags.push("Hold steady · improve focus");
  if(hot/gray.length>.07 && saturated/gray.length<.8)flags.push("Possible glare");
  if(shapes.length && shapes.every(s=>s.bars.width<w*.07))flags.push("Move closer");
  return {mean,sharpness:variance,stickers:shapes.length,flags};
}
