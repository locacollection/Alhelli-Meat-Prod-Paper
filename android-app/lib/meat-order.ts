// The daily WhatsApp order is intentionally independent of production recipes,
// PLUs, production labels and the production paper database.
export type OrderUnit="pcs"|"kg";
export type OrderField={id:string;label:string;unit:OrderUnit;optional?:boolean;order?:boolean};
export type OrderProduct={id:string;name:string;fields:readonly OrderField[]};
const stock=(display:OrderUnit,received:OrderUnit="pcs",store:OrderUnit="pcs"):OrderField[]=>[
  {id:"received",label:"Received",unit:received},
  {id:"display",label:"Display balance",unit:display},
  {id:"store",label:"Store balance",unit:store}
];
const order=(unit:OrderUnit="pcs"):OrderField=>({id:"order",label:"Order",unit,order:true});
export const orderProducts:readonly OrderProduct[]=[
  {id:"kenya",name:"KENYA MUTTON",fields:[...stock("pcs"),order()]},
  {id:"droper",name:"AFRICAN DROPER LAMB",fields:[...stock("kg"),order()]},
  {id:"pakistani",name:"PAKISTANI BEEF",fields:[...stock("kg"),
    {id:"leg",label:"Order · leg",unit:"pcs",order:true},
    {id:"shoulder",label:"Order · shoulder",unit:"pcs",order:true}]},
  {id:"arabic-mutton",name:"ARABIC MUTTON",fields:[...stock("kg"),order()]},
  {id:"arabic-veal",name:"ARABIC VEAL BEEF",fields:[...stock("kg"),
    {id:"leg",label:"Order · leg",unit:"pcs",order:true}]},
  {id:"veal-liver",name:"ARABIC VEAL LIVER",fields:[
    {id:"received",label:"Received",unit:"kg"},
    {id:"display",label:"Display balance",unit:"kg"},
    {id:"store",label:"Store balance",unit:"kg",optional:true},order("kg")]}
];
export const fieldKey=(product:string,field:string)=>product+":"+field;
export const orderFields=orderProducts.flatMap(p=>p.fields.map(f=>({...f,key:fieldKey(p.id,f.id),product:p.id})));
export type OrderValues=Record<string,string>;
export type DailyOrder={date:string;updatedAt:number;values:OrderValues};
export type OrderBook=Record<string,DailyOrder>;

// Fixed UTC+03:00 for Bahrain, irrespective of device timezone or daylight
// saving in the user's travel location.
export function bahrainDate(now:Date|number=new Date()){
  return new Date(Number(now)+3*60*60*1000).toISOString().slice(0,10);
}
export function validOrderDate(date:string){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
  const value=new Date(date+"T00:00:00Z");
  return Number.isFinite(Number(value)) && value.toISOString().slice(0,10)===date;
}
export function displayOrderDate(date:string){
  if(!validOrderDate(date))throw Error("Invalid order date");
  const [y,m,d]=date.split("-");
  return d+"/"+m+"/"+y;
}
export const cleanOrderInput=(text:string)=>text.trim().replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
  .replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٫,]/g,".");
export function quantity(value:string|undefined,unit:OrderUnit):number|null{
  const v=cleanOrderInput(value??"");
  if(unit==="pcs" ? !/^\d{1,6}$/.test(v) : !/^(?:\d{1,6}(?:\.\d{1,3})?|\.\d{1,3})$/.test(v))return null;
  const number=Number(v);
  return Number.isFinite(number) && number>=0 && number<=999999 ? number:null;
}
export function formatOrderQuantity(value:string|undefined,unit:OrderUnit){
  const n=quantity(value,unit);
  if(n===null)throw Error("Enter a valid "+unit+" quantity");
  if(n===0)return "no "+unit;
  return (unit==="kg" && !Number.isInteger(n)?n.toFixed(3):String(n))+" "+unit;
}
export function orderStatus(values:OrderValues){
  const invalid:string[]=[];
  let completed=0,ordered=0,filled=0;
  for(const p of orderProducts){
    let okay=true,positive=false;
    for(const f of p.fields){
      const key=fieldKey(p.id,f.id),value=values[key];
      if(f.optional && !value?.trim())continue;
      const n=quantity(value,f.unit);
      if(n===null){invalid.push(key);okay=false;}
      else{if(!f.optional)filled++;if(f.order && n>0)positive=true;}
    }
    if(okay)completed++;
    if(positive)ordered++;
  }
  return {invalid,completed,ordered,filled,total:orderFields.filter(f=>!f.optional).length,ready:!invalid.length};
}
export function fillOrderBlanks(values:OrderValues):OrderValues{
  const next={...values};
  for(const f of orderFields)if(!f.optional && !next[f.key]?.trim())next[f.key]="0";
  return next;
}
export function buildOrderMessage(date:string,values:OrderValues){
  if(!orderStatus(values).ready)throw Error("Complete all required quantities first.");
  const rows=orderProducts.map(p=>{
    const value=(id:string)=>values[fieldKey(p.id,id)];
    const formatted=(id:string)=>formatOrderQuantity(value(id),p.fields.find(f=>f.id===id)!.unit);
    const text=[p.name,"Received : "+formatted("received"),
      (p.id==="veal-liver"?"BALANCE":"BALANCE in Display")+" : "+formatted("display")];
    if(p.id!=="veal-liver" || value("store")?.trim())text.push("Balance in store : "+formatted("store"));
    const orders=p.fields.filter(f=>f.order).map(f=>formatted(f.id)+(f.id==="leg"?" leg":f.id==="shoulder"?" shoulder":""));
    text.push("ORDER : "+orders.join(", "));
    return text.join("\n");
  });
  return ["MEAT.ORDER.SEEF.ARAD\nDATE:  "+displayOrderDate(date),...rows].join("\n\n");
}
// Copy amounts only, never the archived date. Previous-day drafts including
// incomplete values remain editable without inventing missing stock.
export function previousOrder(book:OrderBook,today:string){
  return Object.values(book).filter(entry=>entry.date<today)
    .sort((a,b)=>b.date.localeCompare(a.date))[0];
}
export function saveOrderValues(book:OrderBook,date:string,values:OrderValues,now=Date.now()):OrderBook{
  if(!validOrderDate(date))throw Error("Invalid order date");
  return {...book,[date]:{date,updatedAt:now,values:{...values}}};
}
export function readOrderBook(raw:string|null):OrderBook{
  if(raw===null)return {};
  const data:unknown=JSON.parse(raw);
  if(!data || typeof data!=="object" || Array.isArray(data))throw Error("Invalid orders");
  const result:OrderBook={};
  for(const [key,entry] of Object.entries(data)){
    if(!validOrderDate(key) || !entry || typeof entry!=="object" || entry.date!==key ||
      !Number.isFinite(entry.updatedAt) || !entry.values || typeof entry.values!=="object" || Array.isArray(entry.values))
      throw Error("Invalid saved order");
    const values:OrderValues={};
    for(const f of orderFields){
      const value=entry.values[f.key];
      if(value===undefined)continue;
      if(typeof value!=="string" || value.length>16)throw Error("Invalid saved quantity");
      values[f.key]=value;
    }
    result[key]={date:key,updatedAt:entry.updatedAt,values};
  }
  return result;
}
export function whatsappOrderUrl(message:string){
  return "whatsapp://send?text="+encodeURIComponent(message);
}
