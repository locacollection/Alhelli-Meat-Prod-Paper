import {fieldKey,orderProducts,quantity,saveOrderValues,validOrderDate,type OrderData,type OrderValues} from "./meat-order";

// SEEF1 rows: date | Kenya | Droper | Pakistani | Arabic mutton | Veal | Liver.
// Each group is received, display, store, request (leg then shoulder for cuts).
const ids=["kenya","droper","pakistani","arabic-mutton","arabic-veal","veal-liver"];
export function prepareOrderImport(data:OrderData,text:string,today:string){
  const [header,...rows]=text.trim().split(/\r?\n/);
  if(!rows.length||rows.length>366||header.trim()!=="SEEF1 "+rows.length)
    throw Error("Paste the complete SEEF1 order block, including its first line.");
  const book={...data.book},added:string[]=[],skipped:string[]=[],missing:string[]=[];
  const seen=new Set<string>();
  rows.forEach((line,index)=>{
    const [date,...groups]=line.trim().split("|");
    if(!validOrderDate(date)||date>=today||seen.has(date)||groups.length!==ids.length)
      throw Error("Check the date and six products on line "+(index+2)+". Only unique past dates are allowed.");
    seen.add(date);
    const values:OrderValues={},unknown:string[]=[];
    const products=ids.map((id,i)=>{
      const product=orderProducts.find(p=>p.id===id)!;
      const tokens=groups[i].trim().split(/\s+/);
      if(tokens.length!==product.fields.length)throw Error(date+" · Check "+product.name);
      const fields=product.fields.map((field,j)=>{
        const token=tokens[j],key=fieldKey(id,field.id);
        if(token==="?"&&!field.order){unknown.push(product.name+" "+field.label);return field;}
        const pieces=field.id==="display"&&token.endsWith("p");
        const raw=pieces?token.slice(0,-1):token;
        const unit=pieces?"pcs" as const:field.unit;
        if(!/^\d+(?:\.\d+)?$/.test(raw)||quantity(raw,unit)===null)
          throw Error(date+" · Check "+product.name+" "+field.label);
        values[key]=raw;
        return {...field,unit};
      });
      return {...product,fields};
    });
    if(book[date]){skipped.push(date);return;}
    book[date]={...saveOrderValues({},date,values,products)[date],imported:true};
    added.push(date);
    if(unknown.length)missing.push(date+" · "+unknown.join(", "));
  });
  return {next:{...data,book},added:added.sort(),skipped,missing};
}
