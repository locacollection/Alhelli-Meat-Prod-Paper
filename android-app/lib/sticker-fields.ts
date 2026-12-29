
type Line={text:string;cornerPoints?:readonly {x:number;y:number}[];frame?:{top:number;height:number}};
const fields=["WEIGHT","UNIT PRICE","TOTAL PRICE"];
const band=180;

export function tilt(lines:Line[]){
  const angles:number[]=[];
  for(const line of lines){
    const [a,b]=line.cornerPoints??[];
    if(!a || !b || b.x-a.x<45) continue;
    const angle=Math.atan2(b.y-a.y,b.x-a.x);
    if(Math.abs(angle)<Math.PI/6) angles.push(angle);
  }
  return angles.sort((a,b)=>a-b)[Math.floor(angles.length/2)] ?? 0;
}

// Pack the three numeric cells into isolated rows for one recognition call.
// Sample the rotated coordinates directly to avoid another full bitmap.
export async function fieldImage(bytes:Uint8Array,angle:number){
  const {decode,encode}=await import("fast-png");
  const {width:w,height:h,channels,data,depth}=decode(bytes);
  if(depth!==8 || channels<3 || w<h || w>1000) throw Error("Unsupported sticker dimensions");
  const width=480,height=band*3;
  const out=new Uint8Array(width*height).fill(255);
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const cells=[[.22,.53,.58,.79],[.6,.53,.99,.79],[.59,.79,1,1]];
  cells.forEach(([left,top,right,bottom],row)=>{
    const scale=Math.max((right-left)*w/(width-24),(bottom-top)*h/(band-24));
    const gray=new Uint8Array(width*band).fill(255);
    const hist=new Uint32Array(256);
    let count=0;
    for(let y=0;y<band;y++){
      const dy=((top+bottom)/2-.5)*h+(y-band/2)*scale;
      if(Math.abs(dy-((top+bottom)/2-.5)*h)>(bottom-top)*h/2) continue;
      for(let x=0;x<width;x++){
        const dx=((left+right)/2-.5)*w+(x-width/2)*scale;
        if(Math.abs(x-width/2)*scale>(right-left)*w/2) continue;
        const u=Math.round(w/2+dx*cos-dy*sin),v=Math.round(h/2+dx*sin+dy*cos);
        if(u<0||v<0||u>=w||v>=h) continue;
        const i=(v*w+u)*channels;
        const value=(77*data[i]+150*data[i+1]+29*data[i+2])>>8;
        gray[y*width+x]=value;
        hist[value]++;count++;
      }
    }
    // Stretch local contrast and sharpen edges without amplifying flat noise.
    let lo=0,hi=255,n=0;
    while(lo<254 && (n+=hist[lo])<count*.02) lo++;
    n=0;
    while(hi>lo && (n+=hist[hi])<count*.06) hi--;
    const gain=255/Math.max(32,hi-lo);
    for(let i=0;i<gray.length;i++) if(gray[i]>hi) gray[i]=hi;
    for(let i=width+1;i<gray.length-width-1;i++){
      const edge=gray[i]-(gray[i-1]+gray[i+1]+gray[i-width]+gray[i+width])/4;
      out[row*gray.length+i]=Math.max(0,Math.min(255,255+(gray[i]+edge*.8-hi)*gain));
    }
  });
  return encode({width,height,channels:1,data:out},{zlib:{level:1}});
}

export function fieldText(lines:Line[]){
  const rows=fields.map(()=>new Set<string>());
  for(const {frame,text} of lines){
    if(!frame) continue;
    const row=Math.floor(frame.top/band);
    if(!rows[row] || frame.top+frame.height>(row+1)*band) continue;
    for(const match of text.matchAll(/\b\d{1,2}[.,]\d{3}\b/g)) rows[row].add(match[0].replace(",","."));
  }
  return rows.flatMap((values,i)=>[...values].map(value=>fields[i]+" "+value)).join("\n");
}
