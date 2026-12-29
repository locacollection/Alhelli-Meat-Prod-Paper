// Daily WhatsApp orders have an independent product catalogue and archive.
// A saved order carries the product definitions used on that date.
export type OrderUnit="pcs"|"kg";
export type OrderField={id:string;label:string;unit:OrderUnit;order?:boolean};
export type OrderProduct={id:string;code:string;name:string;fields:readonly OrderField[]};
export type ProductConfig={
  code:string;name:string;received:OrderUnit;display:OrderUnit;store:OrderUnit;
  orderUnit:OrderUnit;orderType:"quantity"|"cuts";
};

const unit=(value:unknown):value is OrderUnit=>value==="pcs" || value==="kg";
export function makeOrderProduct(id:string,config:ProductConfig):OrderProduct{
  const code=config.code.trim(),name=config.name.trim().replace(/ +/g," ").toUpperCase();
  if(!/^[a-z0-9-]+$/.test(id))throw Error("Invalid product ID");
  if(!/^\d{1,12}$/.test(code))throw Error("Enter a numeric product code (up to 12 digits).");
  if(!name || name.length>80 || /[\r\n*_`~\u0000-\u001f]/.test(name))throw Error("Enter a valid product name (up to 80 characters).");
  if(![config.received,config.display,config.store,config.orderUnit].every(unit) ||
    !["quantity","cuts"].includes(config.orderType))throw Error("Select valid quantity units.");
  const fields:OrderField[]=[
    {id:"received",label:"Received",unit:config.received},
    {id:"display",label:"Display balance",unit:config.display},
    {id:"store",label:"Store balance",unit:config.store}
  ];
  if(config.orderType==="cuts")fields.push(
    {id:"leg",label:"Order · leg",unit:"pcs",order:true},
    {id:"shoulder",label:"Order · shoulder",unit:"pcs",order:true}
  );
  else fields.push({id:"order",label:"Order",unit:config.orderUnit,order:true});
  return {id,code,name,fields};
}
export function productConfig(product:OrderProduct):ProductConfig{
  const get=(field:string)=>product.fields.find(f=>f.id===field)?.unit??"pcs";
  return {code:product.code,name:product.name,received:get("received"),display:get("display"),store:get("store"),
    orderUnit:get("order"),orderType:product.fields.some(f=>f.id==="leg")?"cuts":"quantity"};
}
const preset=(id:string,code:string,name:string,display:OrderUnit,orderType:ProductConfig["orderType"]="quantity",
  received:OrderUnit="pcs",store:OrderUnit="pcs",orderUnit:OrderUnit="pcs")=>
    makeOrderProduct(id,{code,name,received,display,store,orderUnit,orderType});
export const orderProducts:readonly OrderProduct[]=[
  preset("kenya","7187","KENYA MUTTON","pcs"),
  preset("droper","6773","AFRICAN DROPER LAMB","kg"),
  preset("pakistani","6777","PAKISTANI BEEF","kg","cuts"),
  preset("arabic-mutton","5060","ARABIC MUTTON","kg"),
  preset("arabic-veal","5876","ARABIC VEAL BEEF","kg","cuts"),
  preset("veal-liver","5088","ARABIC VEAL LIVER","kg","quantity","kg","kg","kg")
];
export const fieldKey=(product:string,field:string)=>product+":"+field;
export const fieldsFor=(products:readonly OrderProduct[])=>products.flatMap(p=>p.fields.map(f=>({...f,key:fieldKey(p.id,f.id),product:p.id})));
export const orderFields=fieldsFor(orderProducts);
export type OrderValues=Record<string,string>;
export type DailyOrder={imported?:boolean;date:string;updatedAt:number;values:OrderValues;products:readonly OrderProduct[]};
export type OrderBook=Record<string,DailyOrder>;
export type OrderFormat={header:string;product:string;cuts:string;legOnly:string;shoulderOnly:string};
type LegacyOrderFormat=Pick<OrderFormat,"header"|"product"|"cuts">;
const oldDefaultCuts="Leg: {leg} · Shoulder: {shoulder}";
export const defaultOrderFormat:OrderFormat={
  header:"*MEAT.ORDER.SEEF.ARAD*\n*Date:* {date}",
  product:"*{product}*\nReceived: {received}\nDisplay balance: {display}\nStore balance: {store}\n*Order:* {order}",
  cuts:"{leg} Leg · {shoulder} Shoulder",
  legOnly:"{leg} Leg",
  shoulderOnly:"{shoulder} Shoulder"
};
export type OrderPlanning={
  targets:Record<string,string>;
  counts:Record<string,Record<string,{value:string;basis:string}>>;
};
export type OrderShareMark={count:number;lastOpenedAt:number};
export type OrderData={version:2;products:readonly OrderProduct[];book:OrderBook;format:OrderFormat;planning?:OrderPlanning;shares?:Record<string,OrderShareMark>};
export function blankOrderData():OrderData{return {version:2,products:orderProducts,book:{},format:{...defaultOrderFormat}};}

// Keep automatically generated values in the format. The user can freely
// change wording, line breaks, order and WhatsApp styling around these tokens.
const templates=[
  {key:"header",title:"Header",tokens:["date"],max:400},
  {key:"product",title:"Product block",tokens:["product","received","display","store","order"],max:1000},
  {key:"cuts",title:"Both cuts",tokens:["leg","shoulder"],max:300},
  {key:"legOnly",title:"Leg only",tokens:["leg"],max:150},
  {key:"shoulderOnly",title:"Shoulder only",tokens:["shoulder"],max:150}
] as const;
export function validateOrderFormat(format:OrderFormat|LegacyOrderFormat):OrderFormat{
  // Older custom formats still govern the both-cuts case. Only the previous
  // built-in split format migrates to the new compact default.
  const legacy=!!format && typeof format==="object" && !("legOnly" in format) && !("shoulderOnly" in format);
  const normalized={
    ...format,
    ...(legacy?{
      legOnly:defaultOrderFormat.legOnly,
      shoulderOnly:defaultOrderFormat.shoulderOnly,
      cuts:format.cuts===oldDefaultCuts?defaultOrderFormat.cuts:format.cuts
    }:{})
  } as OrderFormat;
  const clean={} as OrderFormat;
  for(const {key,title,tokens,max} of templates){
    const value=normalized[key];
    if(typeof value!=="string" || !value.trim() || value.length>max)throw Error(title+" must contain text (up to "+max+" characters).");
    const seen=new Set<string>();
    const remainder=value.replace(/\{([a-z]+)\}/g,(_,token:string)=>{
      if(!(tokens as readonly string[]).includes(token))throw Error(title+": unknown field {"+token+"}.");
      seen.add(token);return "";
    });
    if(/[{}]/.test(remainder))throw Error(title+": check the field placeholders.");
    const missing=tokens.filter(t=>!seen.has(t));
    if(missing.length)throw Error(title+": include "+missing.map(t=>"{"+t+"}").join(", ")+".");
    clean[key]=value;
  }
  return clean;
}
function renderFormat(template:string,parts:Record<string,string>){
  return template.replace(/\{([a-z]+)\}/g,(_,key:string)=>parts[key]);
}

// Fixed UTC+03:00 for Bahrain, regardless of device timezone.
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
  // An untouched quantity explicitly means no stock / no order. Invalid
  // typed values are still rejected, never silently converted to zero.
  if(!v || /^no$/i.test(v))return 0;
  if(unit==="pcs" ? !/^\d{1,6}$/.test(v) : !/^(?:\d{1,6}(?:\.\d{1,3})?|\.\d{1,3})$/.test(v))return null;
  const number=Number(v);
  return Number.isFinite(number) && number>=0 && number<=999999 ? number:null;
}
export function formatOrderQuantity(value:string|undefined,unit:OrderUnit){
  const n=quantity(value,unit);
  if(n===null)throw Error("Enter a valid "+unit+" quantity");
  if(n===0)return "No";
  return (unit==="kg" && !Number.isInteger(n)?n.toFixed(3):String(n))+" "+(unit==="pcs" && n===1?"pc":unit);
}
export function orderStatus(values:OrderValues,products:readonly OrderProduct[]=orderProducts){
  const invalid:string[]=[];
  let completed=0,ordered=0,filled=0,total=0;
  for(const p of products){
    let okay=true,positive=false;
    for(const f of p.fields){
      const key=fieldKey(p.id,f.id),value=values[key];
      total++;
      const n=quantity(value,f.unit);
      if(n===null){invalid.push(key);okay=false;}
      else {if(value?.trim())filled++;if(f.order && n>0)positive=true;}
    }
    if(okay)completed++;
    if(positive)ordered++;
  }
  return {invalid,completed,ordered,filled,total,ready:!invalid.length};
}
// A cut with quantity zero is not an order. Choose the appropriate single
// or combined format rather than printing a zero/No line for an absent cut.
export function formatCutOrder(legValue:string|undefined,shoulderValue:string|undefined,template:OrderFormat=defaultOrderFormat){
  const leg=quantity(legValue,"pcs"),shoulder=quantity(shoulderValue,"pcs");
  if(leg===null || shoulder===null)throw Error("Enter valid cut quantities.");
  if(leg===0 && shoulder===0)return "No";
  const parts={leg:leg+" pcs",shoulder:shoulder+" pcs"};
  return renderFormat(leg && shoulder?template.cuts:leg?template.legOnly:template.shoulderOnly,parts);
}
export function buildOrderMessage(date:string,values:OrderValues,products:readonly OrderProduct[]=orderProducts,format:OrderFormat|LegacyOrderFormat=defaultOrderFormat,imported=false){
  if(!orderStatus(values,products).ready)throw Error("Correct invalid quantities first.");
  const template=validateOrderFormat(format);
  const rows=products.map(p=>{
    const formatted=(f:OrderField)=>imported&&values[fieldKey(p.id,f.id)]===undefined?"Unknown":formatOrderQuantity(values[fieldKey(p.id,f.id)],f.unit);
    const field=(id:string)=>formatted(p.fields.find(f=>f.id===id)!);
    const order=p.fields.some(f=>f.id==="leg")?
      formatCutOrder(values[fieldKey(p.id,"leg")],values[fieldKey(p.id,"shoulder")],template):field("order");
    // Codes identify products in-app only, never in an exported template.
    return renderFormat(template.product,{product:p.name,received:field("received"),display:field("display"),store:field("store"),order});
  });
  return [renderFormat(template.header,{date:displayOrderDate(date)}),...rows].join("\n\n");
}
export function shareOrderText(generated:string,edited:string|null){
  const message=edited??generated;
  if(!message.trim())throw Error("Enter a message to share.");
  return message;
}
export function previousOrder(book:OrderBook,today:string){
  return Object.values(book).filter(entry=>entry.date<today)
    .sort((a,b)=>b.date.localeCompare(a.date))[0];
}
// Advisory only: never use stock findings as order validation or mutate the
// entered quantities. External/manual orders may explain discrepancies.
export type StockAmount={value:number|null;unit:OrderUnit};
export type StockCheck={
  product:OrderProduct;
  yesterday:{display:StockAmount;store:StockAmount;order:string}|null;
  today:{received:StockAmount;display:StockAmount;store:StockAmount};
  status:"zero"|"review"|"no-history"|"invalid"|"not-applicable";
};
export function yesterdayOrderDate(date:string){
  if(!validOrderDate(date))throw Error("Invalid order date");
  return new Date(Date.parse(date+"T00:00:00Z")-86400000).toISOString().slice(0,10);
}
export function stockChecks(book:OrderBook,date:string,values:OrderValues,products:readonly OrderProduct[]):StockCheck[]{
  const prior=book[yesterdayOrderDate(date)];
  // Use the exact previous calendar day, not the latest available order.
  const byId=new Map(prior?.products.map(product=>[product.id,product]));
  const amount=(p:OrderProduct,v:OrderValues,id:string):StockAmount=>{
    const f=p.fields.find(field=>field.id===id)!;
    return {value:quantity(v[fieldKey(p.id,id)],f.unit),unit:f.unit};
  };
  return products.map(product=>{
    const old=byId.get(product.id);
    const today={received:amount(product,values,"received"),display:amount(product,values,"display"),store:amount(product,values,"store")};
    let yesterday:StockCheck["yesterday"]=null;
    if(prior && old && old.code===product.code){
      const requested=old.fields.filter(f=>f.order);
      const valid=requested.every(f=>quantity(prior.values[fieldKey(old.id,f.id)],f.unit)!==null);
      const order=valid?(old.fields.some(f=>f.id==="leg")
        ?formatCutOrder(prior.values[fieldKey(old.id,"leg")],prior.values[fieldKey(old.id,"shoulder")])
        :formatOrderQuantity(prior.values[fieldKey(old.id,"order")],requested[0].unit)):"Invalid";
      yesterday={display:amount(old,prior.values,"display"),store:amount(old,prior.values,"store"),order};
    }
    let status:StockCheck["status"]="not-applicable";
    if((book[date]?.imported&&["received","display","store"].some(id=>values[fieldKey(product.id,id)]===undefined))||
      (prior?.imported&&["display","store"].some(id=>prior.values[fieldKey(product.id,id)]===undefined)))status="not-applicable";
    else if(Object.values(today).some(v=>v.value===null))status="invalid";
    else if(!yesterday)status="no-history";
    else if(yesterday.display.value===null||yesterday.store.value===null)status="invalid";
    else if(yesterday.display.value===0&&yesterday.store.value===0&&today.received.value===0){
      status=today.display.value===0&&today.store.value===0?"zero":"review";
    }
    return {product,yesterday,today,status};
  });
}
// Compare recorded requests to actual receipts as informational supplier
// variations. Never feed these differences into validation or next-day orders.
export type DeliveryStatus="matched"|"short"|"extra"|"not-received"|"unplanned"|"none"|"no-history"|"not-entered"|"not-comparable"|"invalid";
export type DeliveryCheck={
  product:OrderProduct;
  ordered:string;
  received:StockAmount|undefined;
  difference:number|null;
  status:DeliveryStatus;
};
const precise=(n:number)=>Math.round(n*1000)/1000;
export function deliveryChecks(book:OrderBook,date:string,products:readonly OrderProduct[]):DeliveryCheck[]{
  const prior=book[yesterdayOrderDate(date)],current=book[date];
  const previousProducts=new Map(prior?.products.map(p=>[p.id,p]));
  return products.map(product=>{
    const old=previousProducts.get(product.id),receivedField=product.fields.find(f=>f.id==="received")!;
    const received=current&&!(current.imported&&current.values[fieldKey(product.id,"received")]===undefined)?{value:quantity(current.values[fieldKey(product.id,"received")],receivedField.unit),unit:receivedField.unit}:undefined;
    const row:DeliveryCheck={product,ordered:"—",received,difference:null,status:"no-history"};
    if(!prior||!old||old.code!==product.code)return row;
    const requested=old.fields.filter(f=>f.order);
    const amounts=requested.map(f=>quantity(prior.values[fieldKey(old.id,f.id)],f.unit));
    if(amounts.some(n=>n===null)){row.ordered="Invalid";row.status="invalid";return row;}
    const cuts=requested.length>1;
    const none=amounts.every(value=>value===0);
    row.ordered=none?"0 "+requested[0].unit:cuts?formatCutOrder(prior.values[fieldKey(old.id,"leg")],prior.values[fieldKey(old.id,"shoulder")])
      :formatOrderQuantity(prior.values[fieldKey(old.id,requested[0].id)],requested[0].unit);
    if(!received){row.status="not-entered";return row;}
    if(received.value===null){row.status="invalid";return row;}
    // A zero can be identified regardless of unit. Nonzero cut/whole-piece
    // and kg/pcs quantities cannot be compared without knowing their equivalence.
    const comparable=!cuts&&requested[0].unit===received.unit;
    if(comparable)row.difference=precise(received.value-(amounts[0]??0));
    if(none)row.status=received.value===0?"none":"unplanned";
    else if(received.value===0)row.status="not-received";
    else if(!comparable)row.status="not-comparable";
    else row.status=row.difference===0?"matched":row.difference! < 0?"short":"extra";
    return row;
  });
}

export type Recommendation={
  product:OrderProduct;field:OrderField;key:string;
  targetInput:string;countInput:string;remaining:number|null;recommended:number|null;
  needsCount:boolean;reason:string|null;
};
const planningKey=(p:OrderProduct,f:OrderField)=>p.id+":"+p.code+":"+f.id+":"+f.unit;
const countBasis=(p:OrderProduct,v:OrderValues)=>JSON.stringify(p.fields.filter(f=>!f.order).map(f=>[f.id,f.unit,v[fieldKey(p.id,f.id)]??""]));
const planningAmount=(v:string|undefined,u:OrderUnit)=>v?.trim()?quantity(v,u):null;
export function orderRecommendations(data:OrderData,date:string):Recommendation[]{
  const products=productsForOrder(data,date),values=data.book[date]?.values??{};
  return products.flatMap(product=>{
    const balanceFields=product.fields.filter(f=>f.id==="display"||f.id==="store");
    const balances=balanceFields.map(f=>planningAmount(values[fieldKey(product.id,f.id)],f.unit));
    const cutOrder=product.fields.filter(f=>f.order).length>1;
    const basis=countBasis(product,values);
    return product.fields.filter(f=>f.order).map(field=>{
      const key=planningKey(product,field);
      const targetInput=data.planning?.targets[key]??"",target=planningAmount(targetInput,field.unit);
      const counted=data.planning?.counts[date]?.[key];
      const countInput=counted?.basis===basis?counted.value:"";
      const invalid=balanceFields.some((f,i)=>Boolean(values[fieldKey(product.id,f.id)]?.trim())&&balances[i]===null);
      const needsCount=cutOrder||balanceFields.some((f,i)=>f.unit!==field.unit&&balances[i]!==0);
      // The closing display + store balances already contain any real receipts;
      // adding receipts again (or yesterday's undelivered order) double-counts stock.
      const remaining=invalid?null:needsCount?planningAmount(countInput,field.unit):
        balances.every(n=>n!==null)?precise(balances.reduce<number>((sum,n)=>sum+(n??0),0)):null;
      const reason=invalid?"Correct invalid stock quantity":
        target===null?(targetInput?"Invalid target":"Set target stock"):
        remaining===null?(needsCount?(countInput?"Invalid actual stock count":"Enter actual stock in "+field.unit):"Enter both balances (0 if none)"):null;
      return {product,field,key,targetInput,countInput,remaining,recommended:reason===null?precise(Math.max(0,target!-remaining!)):null,needsCount,reason};
    });
  });
}
export function setOrderPlanningValue(data:OrderData,date:string,key:string,kind:"target"|"count",value:string):OrderData{
  const row=orderRecommendations(data,date).find(r=>r.key===key);
  if(!row)throw Error("Order product not found");
  const text=cleanOrderInput(value).slice(0,16);
  const planning=data.planning??{targets:{},counts:{}};
  if(kind==="target"){
    const targets={...planning.targets};
    if(text)targets[key]=text;else delete targets[key];
    return {...data,planning:{...planning,targets}};
  }
  const counts={...planning.counts},day={...counts[date]};
  if(text)day[key]={value:text,basis:countBasis(row.product,data.book[date]?.values??{})};else delete day[key];
  counts[date]=day;
  return {...data,planning:{...planning,counts}};
}
// Planning is an optional, advisory layer. Ignore malformed auxiliary entries
// rather than preventing access to existing order quantities or sharing.
function readOrderPlanning(raw:unknown):OrderPlanning|undefined{
  if(!raw||typeof raw!=="object"||Array.isArray(raw))return undefined;
  const r=raw as Partial<OrderPlanning>;
  const targets:OrderPlanning["targets"]={},counts:OrderPlanning["counts"]={};
  const goodKey=(key:string)=>/^[a-z0-9-]+:\d{1,12}:(order|leg|shoulder):(pcs|kg)$/.test(key);
  const goodValue=(v:unknown):v is string=>typeof v==="string"&&v.length<=16;
  if(r.targets&&typeof r.targets==="object"&&!Array.isArray(r.targets))for(const [key,value] of Object.entries(r.targets)){
    if(goodKey(key)&&goodValue(value))targets[key]=value;
  }
  if(r.counts&&typeof r.counts==="object"&&!Array.isArray(r.counts))for(const [date,day] of Object.entries(r.counts)){
    if(!validOrderDate(date)||!day||typeof day!=="object"||Array.isArray(day))continue;
    const saved:OrderPlanning["counts"][string]={};
    for(const [key,entry] of Object.entries(day)){
      if(goodKey(key)&&entry&&goodValue(entry.value)&&typeof entry.basis==="string"&&entry.basis.length<512)saved[key]={value:entry.value,basis:entry.basis};
    }
    counts[date]=saved;
  }
  return {targets,counts};
}
// A quantity is copied only if the same product, field and unit still exist.
export function compatibleValues(values:OrderValues,from:readonly OrderProduct[],to:readonly OrderProduct[]):OrderValues{
  const before=new Map(fieldsFor(from).map(f=>[f.key,f.unit]));
  const next:OrderValues={};
  for(const f of fieldsFor(to)){
    if(before.get(f.key)===f.unit && values[f.key]!==undefined)next[f.key]=values[f.key];
  }
  return next;
}
// Explicitly reusing a prior request must not copy yesterday's actual receipt
// or closing balance into today. Keep today's physical counts intact.
export function copyPreviousRequests(current:OrderValues,previous:DailyOrder,products:readonly OrderProduct[]):OrderValues{
  const result={...current};
  for(const product of products){
    const old=previous.products.find(p=>p.id===product.id&&p.code===product.code);
    if(!old)continue;
    for(const field of product.fields){
      if(!field.order||!old.fields.some(f=>f.order&&f.id===field.id&&f.unit===field.unit))continue;
      const key=fieldKey(product.id,field.id),value=previous.values[key];
      if(value===undefined)delete result[key];else result[key]=value;
    }
  }
  return result;
}
export function saveOrderValues(book:OrderBook,date:string,values:OrderValues,
  products:readonly OrderProduct[]=orderProducts,now=Date.now()):OrderBook{
  if(!validOrderDate(date))throw Error("Invalid order date");
  return {...book,[date]:{...(book[date]?.imported?{imported:true}:{}),date,updatedAt:now,values:{...values},products:products.map(p=>({...p,fields:p.fields.map(f=>({...f}))}))}};
}
// A successful handoff to WhatsApp / the share sheet is not proof of sending.
export function markOrderShare(data:OrderData,date:string,now=Date.now()):OrderData{
  if(!validOrderDate(date)||!data.book[date]||!Number.isFinite(now)||now<=0)return data;
  const previous=data.shares?.[date];
  return {...data,shares:{...data.shares,[date]:{count:Math.min(999999,(previous?.count??0)+1),lastOpenedAt:now}}};
}
export function deleteOrderFromHistory(data:OrderData,date:string):OrderData{
  if(!validOrderDate(date)||!data.book[date])return data;
  const book={...data.book};delete book[date];
  const next={...data,book};
  if(data.shares){
    const shares={...data.shares};delete shares[date];next.shares=shares;
  }
  if(data.planning){
    const counts={...data.planning.counts};delete counts[date];
    next.planning={...data.planning,counts};
  }
  return next;
}
export function putOrderProduct(products:readonly OrderProduct[],product:OrderProduct):readonly OrderProduct[]{
  if(products.some(p=>p.id!==product.id && p.code===product.code))throw Error("A product with this code already exists.");
  return products.some(p=>p.id===product.id)?products.map(p=>p.id===product.id?product:p):[...products,product];
}
// The catalogue stores defaults; a dated order snapshots its actual units.
export function productsForOrder(data:OrderData,date:string):readonly OrderProduct[]{
  return data.book[date]?.products??data.products;
}
export function displayUnit(product:OrderProduct):OrderUnit{
  return product.fields.find(f=>f.id==="display")!.unit;
}
function withDisplayUnit(product:OrderProduct,selected:OrderUnit):OrderProduct{
  if(displayUnit(product)===selected)return product;
  return {...product,fields:product.fields.map(f=>f.id==="display"?{...f,unit:selected}:f)};
}
export function setOrderDisplayUnit(data:OrderData,date:string,id:string,selected:OrderUnit):OrderData{
  if(!unit(selected))throw Error("Select kg or pcs.");
  const current=productsForOrder(data,date);
  const product=current.find(p=>p.id===id);
  if(!product)throw Error("Order product not found.");
  if(displayUnit(product)===selected)return data;
  const products=current.map(p=>p.id===id?withDisplayUnit(p,selected):p);
  // Never reinterpret an existing weight as a piece count, or vice versa.
  const values=compatibleValues(data.book[date]?.values??{},current,products);
  return {...data,book:saveOrderValues(data.book,date,values,products)};
}
export function replaceOrderCatalog(data:OrderData,date:string,products:readonly OrderProduct[]):OrderData{
  if(!products.length)throw Error("Keep at least one order product.");
  const entry=data.book[date];
  // Keep a deliberate daily override when editing anything in the catalogue.
  // If a product uses its default, a changed default applies to today's draft.
  const defaults=new Map(data.products.map(p=>[p.id,p]));
  const used=new Map(entry?.products.map(p=>[p.id,p]));
  const snapshot=products.map(p=>{
    const before=defaults.get(p.id),actual=used.get(p.id);
    return before && actual && displayUnit(before)!==displayUnit(actual)?withDisplayUnit(p,displayUnit(actual)):p;
  });
  const book=entry?saveOrderValues(data.book,date,compatibleValues(entry.values,entry.products,snapshot),snapshot):data.book;
  return {...data,products,book};
}
function readCatalogue(raw:unknown):readonly OrderProduct[]{
  if(!Array.isArray(raw) || !raw.length)throw Error("Invalid order product list");
  const list:OrderProduct[]=[];
  for(const p of raw){
    if(!p || typeof p.id!=="string" || typeof p.code!=="string" || typeof p.name!=="string" || !Array.isArray(p.fields))throw Error("Invalid saved product");
    const get=(id:string)=>p.fields.find((f:OrderField)=>f?.id===id)?.unit;
    const isCuts=Boolean(p.fields.some((f:OrderField)=>f?.id==="leg"));
    const config:ProductConfig={code:p.code,name:p.name,received:get("received"),display:get("display"),
      store:get("store"),orderUnit:isCuts?"pcs":get("order"),orderType:isCuts?"cuts":"quantity"};
    const product=makeOrderProduct(p.id,config);
    if(list.some(old=>old.id===product.id || old.code===product.code))throw Error("Duplicate saved order product");
    // Reject incompatible snapshots instead of silently changing units.
    if(product.fields.length!==p.fields.length || product.fields.some(f=>get(f.id)!==f.unit))throw Error("Invalid saved product units");
    list.push(product);
  }
  return list;
}
function readBook(raw:unknown,legacy:boolean):OrderBook{
  if(!raw || typeof raw!=="object" || Array.isArray(raw))throw Error("Invalid orders");
  const result:OrderBook={};
  for(const [key,entry] of Object.entries(raw)){
    if(!validOrderDate(key) || !entry || typeof entry!=="object" || entry.date!==key ||
      !Number.isFinite(entry.updatedAt) || !entry.values || typeof entry.values!=="object" || Array.isArray(entry.values))
      throw Error("Invalid saved order");
    // V1 had no product snapshots and no Arabic Veal shoulder field. Stable
    // IDs preserve every old quantity; the added field simply defaults to No.
    const products=legacy?orderProducts:readCatalogue(entry.products);
    const values:OrderValues={};
    for(const f of fieldsFor(products)){
      const value=entry.values[f.key];
      if(value===undefined)continue;
      if(typeof value!=="string" || value.length>16)throw Error("Invalid saved quantity");
      values[f.key]=value;
    }
    result[key]={...(entry.imported===true?{imported:true}:{}),date:key,updatedAt:entry.updatedAt,values,products};
  }
  return result;
}
export function readOrderData(raw:string|null):OrderData{
  if(raw===null)return blankOrderData();
  const data=JSON.parse(raw);
  if(!data || typeof data!=="object" || Array.isArray(data))throw Error("Invalid orders");
  if(data.version===2){
    const planning=readOrderPlanning(data.planning),book=readBook(data.book,false);
    const shares:Record<string,OrderShareMark>={};
    if(data.shares&&typeof data.shares==="object"&&!Array.isArray(data.shares)){
      for(const [date,mark] of Object.entries(data.shares as Record<string,OrderShareMark>)){
        if(validOrderDate(date)&&book[date]&&mark&&Number.isInteger(mark.count)&&mark.count>0&&mark.count<=999999&&Number.isFinite(mark.lastOpenedAt)&&mark.lastOpenedAt>0)
          shares[date]={count:mark.count,lastOpenedAt:mark.lastOpenedAt};
      }
    }
    return {version:2,products:readCatalogue(data.products),book,
      format:data.format===undefined?{...defaultOrderFormat}:validateOrderFormat(data.format),...(planning?{planning}:{}),
      ...(data.shares&&typeof data.shares==="object"&&!Array.isArray(data.shares)?{shares}:{})};
  }
  if("version" in data)throw Error("Unsupported order format");
  return {version:2,products:orderProducts,book:readBook(data,true),format:{...defaultOrderFormat}};
}
export function whatsappOrderUrl(message:string){
  return "whatsapp://send?text="+encodeURIComponent(message);
}
