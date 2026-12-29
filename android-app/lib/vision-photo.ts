import {File} from "expo-file-system";
import * as Manipulator from "expo-image-manipulator";
import {stickerShapes,rectify,photoQuality,type Raster} from "./sheet-vision";
import {validLearningBarcode} from "./barcode-learning-core";

export async function rasterPhoto(uri:string,size=1000,height?:number,width?:number){
  const actions:Manipulator.Action[]=height && width && Math.max(height,width)<=size?[]:
    [{resize:height && width && height>width?{height:size}:{width:size}}];
  const photo=await Manipulator.manipulateAsync(uri,actions,{format:Manipulator.SaveFormat.PNG});
  try{
    const {decode}=await import("fast-png");
    const decoded=decode(await new File(photo.uri).bytes());
    if(decoded.depth!==8 || decoded.width*decoded.height>2_200_000)throw Error("Unsupported image");
    return decoded;
  }finally{if(photo.uri!==uri)try{new File(photo.uri).delete();}catch{}}
}
export const findStickerShapes=async(uri:string,width:number,height:number,size=1400)=>{
  const image=await rasterPhoto(uri,size,height,width);
  return stickerShapes(image).map(s=>({x:s.bars.x*width/image.width,y:s.bars.y*height/image.height,
    width:s.bars.width*width/image.width,height:s.bars.height*height/image.height}));
};
export const assessPhoto=async(uri:string,width:number,height:number)=>photoQuality(await rasterPhoto(uri,640,height,width));

// Run an independent ZXing EAN decoder on the original crop and on the
// rectified grid. ZXing requires a quiet zone and validates the EAN checksum.
export async function alternateDecode(image:Raster){
  const {EAN13Reader,BitArray}=await import("@zxing/library");
  const {width:w,height:h,data,channels:c}=image;
  const codes=new Set<string>(),votes=new Map<string,number>();
  for(const vertical of [false,true]){
    const span=vertical?h:w,rows=vertical?w:h;
    const values=new Uint8Array(span),bits=new BitArray(span),reader=new EAN13Reader();
    const hints=new Map();
    let lastRow=-1;
    // Dense but bounded scan lines, covering the barcode even when the crop
    // includes a large amount of white paper or is rotated.
    for(let k=1;k<=28;k++){
      const row=Math.min(rows-1,Math.round(rows*k/29));
      if(row===lastRow)continue;
      lastRow=row;
      let min=255,max=0;
      for(let x=0;x<span;x++){
        const i=(vertical?x*w+row:row*w+x)*c;
        const v=c>=3?(77*data[i]+150*data[i+1]+29*data[i+2])>>8:data[i];
        values[x]=v;min=Math.min(min,v);max=Math.max(max,v);
      }
      if(max-min<38)continue;
      const found=new Set<string>();
      for(const f of [.42,.57]){
        const threshold=min+(max-min)*f;
        // A full EAN-13 has 59 alternating runs. Lines with fewer than
        // 50 transitions cannot yield a valid code (allow minor noise).
        let transitions=0,previous=values[0]<threshold;
        bits.clear();
        for(let i=0;i<span;i++){
          const dark=values[i]<threshold;
          if(i && dark!==previous)transitions++;
          if(dark)bits.set(i);
          previous=dark;
        }
        if(transitions<50)continue;
        for(const reverse of [false,true]){
          if(reverse)bits.reverse();
          try{
            const text=reader.decodeRow(row,bits,hints).getText();
            if(validLearningBarcode(text))found.add(text);
          }catch{}
        }
      }
      for(const code of found){
        codes.add(code);votes.set(code,(votes.get(code)??0)+1);
      }
    }
    if(codes.size>1)break;
  }
  return {codes:[...codes],repeated:codes.size===1 && (votes.get([...codes][0])??0)>=2};
}
export async function secondaryRead(uri:string){
  const original=await rasterPhoto(uri,1100);
  const direct=await alternateDecode(original);
  const shapes=stickerShapes(original);
  const straight=shapes.length===1?rectify(original,shapes[0].grid):null;
  const warped=straight?await alternateDecode(straight):{codes:[],repeated:false};
  const codes=[...new Set([...direct.codes,...warped.codes])];
  return {codes,repeated:codes.length===1 && (direct.repeated || warped.repeated),straight};
}

export async function correctedPhoto(uri:string){
  const image=await rasterPhoto(uri,900);
  const shapes=stickerShapes(image);
  const straight=shapes.length===1?rectify(image,shapes[0].grid):null;
  if(!straight)return null;
  const {encode}=await import("fast-png");
  const tmp=await Manipulator.manipulateAsync(uri,[{resize:{width:32}}],{format:Manipulator.SaveFormat.PNG});
  if(tmp.uri===uri)return null;
  const file=new File(tmp.uri);
  try{
    file.write(encode({width:straight.width,height:straight.height,channels:3,data:Uint8Array.from(straight.data)},{zlib:{level:1}}));
    return tmp.uri;
  }catch{try{file.delete();}catch{};return null;}
}
