// Associate native OCR captions and their numeric cells without decoding a
// bitmap in JavaScript. Geometry is evidence only when all three fields are
// individually unambiguous and their arithmetic agrees.
type Frame={left:number;top:number;width:number;height:number};
type Observation={text:string;frame?:Frame};
const fieldNames=["WEIGHT","UNIT PRICE","TOTAL PRICE"] as const;
function fieldIndex(text:string){
  const name=text.toUpperCase().replace(/[^A-Z]/g,"");
  return name==="WEIGHT" || name==="NETWEIGHT"?0:name==="UNITPRICE"?1:name==="TOTALPRICE"?2:-1;
}
const cx=(f:Frame)=>f.left+f.width/2;
const cy=(f:Frame)=>f.top+f.height/2;
export function nativeStickerFields(observations:Observation[]){
  const items=observations.filter((o):o is Observation&{frame:Frame} =>
    !!o.frame && o.frame.width>0 && o.frame.height>0 && Number.isFinite(o.frame.left+o.frame.top));
  const numbers=items.filter(o=>/^\d{1,2}[.,]\d{3}$/.test(o.text.trim())).map(o=>({
    ...o,value:o.text.trim().replace(",",".")
  }));
  const unique=numbers.filter((n,i)=>!numbers.slice(0,i).some(p=>p.value===n.value &&
    Math.abs(cx(p.frame)-cx(n.frame))<Math.max(2,n.frame.width*.15) &&
    Math.abs(cy(p.frame)-cy(n.frame))<Math.max(2,n.frame.height*.3)));
  const selected:typeof unique=[];
  for(let field=0;field<3;field++){
    const captions=items.filter(o=>fieldIndex(o.text)===field);
    if(!captions.length)return "";
    const hits=unique.filter(n=>captions.some(c=>{
      const dx=n.frame.left-(c.frame.left+c.frame.width);
      const dy=cy(n.frame)-cy(c.frame);
      // Same printed field row, with the number to the right. Require a
      // short separation; never infer a value from a distant sticker.
      return dx>=-c.frame.width*.15 && dx<=Math.max(c.frame.width*2,n.frame.width*1.5) &&
        Math.abs(dy)<=Math.max(c.frame.height,n.frame.height)*.72;
    }));
    if(hits.length!==1 || selected.includes(hits[0]))return "";
    selected.push(hits[0]);
  }
  const [weight,unit,total]=selected.map(n=>Math.round(Number(n.value)*1000));
  if(weight<=0 || unit<=0 || total<=0 || Math.abs(weight*unit-total*1000)>5000)return "";
  return selected.map((n,i)=>fieldNames[i]+" "+n.value).join("\n");
}

// A crop may include the bottom of the previous label. Ignore amount
// lines above a single store header only when the field row is below it.
// Retain barcode lines so competing EANs still trigger barcode review.
export function stickerLines<T extends Observation>(lines:T[]){
  const headers=lines.filter(l=>l.frame && /AL\s*HELLI/i.test(l.text));
  const header=headers[0]?.frame;
  if(headers.length!==1||!header||!lines.some(l=>l.frame&&l.frame.top>header.top+header.height&&
    /WEIGHT|UNIT\s*PRICE/i.test(l.text)))return lines;
  return lines.filter(({text,frame})=>!frame||frame.top+frame.height>=header.top||
    text.replace(/\D/g,"").length>=13||!(/\d[.,]\d{3}|TOTAL|UNIT\s*PRICE/i.test(text)));
}

export function stickerOcrText(result:{text:string;blocks?:{lines:Observation[]}[]}){
  const lines=(result.blocks??[]).flatMap(b=>b.lines);
  const kept=stickerLines(lines);
  return kept.length===lines.length?result.text||"":kept.map(l=>l.text).join("\n");
}
