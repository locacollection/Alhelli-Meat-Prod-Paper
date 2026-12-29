import {fieldKey,orderProducts,quantity,validOrderDate,saveOrderValues,type OrderData,type OrderValues,type OrderUnit} from "./meat-order";

// Only accept the complete Seef Arad layout. Never guess an omitted product or unit.
export function readOrderMessage(source:string,today:string){
  const lines=source.replace(/\*/g,"").split(/\r?\n/).map(l=>l.trim().replace(/\s+/g," ")).filter(Boolean);
  if(lines.shift()?.replace(/\./g," ").toUpperCase()!=="MEAT ORDER SEEF ARAD")throw Error("Paste a complete MEAT ORDER SEEF ARAD message.");
  const match=/^date:\s*(\d\d)\/(\d\d)\/(\d{4})$/i.exec(lines.shift()??"");
  const date=match?match[3]+"-"+match[2]+"-"+match[1]:"";
  if(!validOrderDate(date)||date>today)throw Error("Check the order date. Future dates cannot be imported.");
  const values:OrderValues={};
  const products=orderProducts.map(product=>{
    const fail=()=>Error("Check "+product.name+" quantities, units and field order.");
    if(lines.shift()?.toUpperCase()!==product.name)throw fail();
    function read(label:string){
      const [key,value,...extra]=(lines.shift()??"").split(":");
      if(key.trim().toLowerCase()!==label||!value?.trim()||extra.length)throw fail();
      return value.trim().toLowerCase();
    }
    const fields=product.fields.map(field=>{
      const key=fieldKey(product.id,field.id);
      if(field.id==="leg"||field.id==="shoulder"){values[key]="0";return field;}
      const raw=read(field.label.toLowerCase());
      if(raw==="no"){values[key]="0";return field;}
      const amount=/^(\d+(?:\.\d+)?)\s*(pcs?|kg)$/.exec(raw);
      if(!amount)throw fail();
      const unit:OrderUnit=amount[2]==="kg"?"kg":"pcs";
      if((field.id!=="display"&&field.unit!==unit)||quantity(amount[1],unit)===null)throw fail();
      values[key]=amount[1];
      return {...field,unit};
    });
    if(fields.some(f=>f.id==="leg")){
      const raw=read("order");
      if(raw!=="no"){
        const seen=new Set<string>();
        let rest=raw;
        while(rest){
          const cut=/^(\d{1,6})\s*pcs?\s+(leg|shoulder)\b/.exec(rest);
          if(!cut||seen.has(cut[2]))throw fail();
          seen.add(cut[2]);values[fieldKey(product.id,cut[2])]=cut[1];
          rest=rest.slice(cut[0].length).trim();
          if(rest){
            rest=rest.replace(/^(?:and\b|,|\+|&|·)\s*/,"");
            if(!rest)throw fail();
          }
        }
      }
    }
    return {...product,fields};
  });
  if(lines.length)throw Error("Unexpected text after the order.");
  return {date,values,products};
}
export function applyOrderMessage(data:OrderData,source:string,today:string){
  const {date,values,products}=readOrderMessage(source,today);
  const current=data.book[date]?.products??data.products;
  if(current.length!==products.length||products.some(p=>!current.some(c=>c.id===p.id&&c.code===p.code&&c.name===p.name&&
    c.fields.length===p.fields.length&&p.fields.every(f=>c.fields.some(g=>g.id===f.id&&(g.id==="display"||g.unit===f.unit))))))
    throw Error("The product list differs. Edit this order on the main form to keep your custom products.");
  const book=saveOrderValues(data.book,date,values,products);
  return {date,next:{...data,book},replacing:!!data.book[date]};
}
