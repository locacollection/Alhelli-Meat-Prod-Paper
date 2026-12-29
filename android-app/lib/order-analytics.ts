// Historical analytics are strictly derived from saved physical stock and requests.
// No inferred quantities are written to the order book.
import {deliveryChecks,fieldKey,orderRecommendations,quantity,validOrderDate,yesterdayOrderDate,type DailyOrder,type DeliveryStatus,type OrderBook,type OrderData,type OrderProduct,type OrderUnit,type Recommendation} from "./meat-order";

const dayMs=86400000;
const round=(n:number)=>Math.round(n*1000)/1000;
export const productIdentity=(p:OrderProduct)=>p.id+":"+p.code;
export function shiftOrderDate(date:string,days:number):string{
  if(!validOrderDate(date)||!Number.isInteger(days))throw Error("Invalid order date");
  return new Date(Date.parse(date+"T00:00:00Z")+days*dayMs).toISOString().slice(0,10);
}
const daysEnding=(end:string,days:number)=>Array.from({length:days},(_,i)=>shiftOrderDate(end,i-days+1));
const sameProduct=(entry:DailyOrder|undefined,product:OrderProduct)=>entry?.products.find(p=>p.id===product.id&&p.code===product.code);
const weekday=(date:string)=>new Date(date+"T00:00:00Z").getUTCDay();

export type PhysicalAmount={label:string;unit:OrderUnit;value:number|null;state:"recorded"|"missing"|"invalid"};
export type StockMovement={
  product:OrderProduct;date:string;openingParts:PhysicalAmount[];received:PhysicalAmount;closingParts:PhysicalAmount[];
  unit:OrderUnit|null;opening:number|null;closing:number|null;available:number|null;used:number|null;
  source?:"counted";
  status:"complete"|"missing-opening"|"missing-count"|"mixed-unit"|"invalid"|"inconsistent";
};
function physical(entry:DailyOrder|undefined,product:OrderProduct,fieldId:string):PhysicalAmount{
  const field=product.fields.find(f=>f.id===fieldId)!;
  const raw=entry?.values[fieldKey(product.id,fieldId)];
  if(!raw?.trim())return {label:field.label,unit:field.unit,value:null,state:"missing"};
  const value=quantity(raw,field.unit);
  return {label:field.label,unit:field.unit,value,state:value===null?"invalid":"recorded"};
}
const balances=(entry:DailyOrder|undefined,p:OrderProduct)=>["display","store"].map(id=>physical(entry,p,id));
export function stockMovements(book:OrderBook,date:string,products:readonly OrderProduct[]):StockMovement[]{
  const prior=book[yesterdayOrderDate(date)],current=book[date];
  return products.map(product=>{
    const previousProduct=sameProduct(prior,product),currentProduct=sameProduct(current,product);
    const openingParts=previousProduct?balances(prior,previousProduct):[];
    const closingParts=balances(currentProduct?current:undefined,product);
    const received=physical(currentProduct?current:undefined,product,"received");
    const row:StockMovement={product,date,openingParts,received,closingParts,unit:null,opening:null,closing:null,available:null,used:null,status:"missing-opening"};
    const all=[...openingParts,received,...closingParts];
    if(all.some(a=>a.state==="invalid")){row.status="invalid";return row;}
    if(!previousProduct)return row;
    if(all.some(a=>a.state==="missing")){row.status="missing-count";return row;}
    // Zero is unit-independent; positive values must all share a known unit.
    const nonzeroUnits=new Set(all.filter(a=>a.value!>0).map(a=>a.unit));
    if(nonzeroUnits.size>1){row.status="mixed-unit";return row;}
    row.unit=[...nonzeroUnits][0]??received.unit;
    row.opening=round(openingParts.reduce((sum,a)=>sum+a.value!,0));
    row.closing=round(closingParts.reduce((sum,a)=>sum+a.value!,0));
    row.available=round(row.opening+received.value!);
    const used=round(row.available-row.closing);
    if(used<0){row.status="inconsistent";return row;}
    row.used=used;row.status="complete";return row;
  });
}

// Explicit order-unit stock counts are already supported by Recommended Order.
// When both adjacent days have a compatible count, they can safely replace
// incompatible kg/pcs display totals in historical movement calculations.
export function stockMovementsForData(data:OrderData,date:string,products:readonly OrderProduct[]):StockMovement[]{
  const rows=stockMovements(data.book,date,products);
  const priorDate=yesterdayOrderDate(date);
  if(!data.planning||!data.book[priorDate]||!data.book[date])return rows;
  const prior=new Map(orderRecommendations(data,priorDate).map(row=>[row.key,row]));
  const current=new Map(orderRecommendations(data,date).map(row=>[productIdentity(row.product)+":"+row.field.id,row]));
  return rows.map(row=>{
    const fields=row.product.fields.filter(f=>f.order);
    if(fields.length!==1||(row.status==="invalid"||row.status==="inconsistent")||row.received.state!=="recorded")return row;
    const field=fields[0];
    if(row.status==="complete"&&row.unit===field.unit)return row;
    if(row.received.value!==0&&row.received.unit!==field.unit)return row;
    const close=current.get(productIdentity(row.product)+":"+field.id),open=close?prior.get(close.key):undefined;
    if(!close||!open||!sameProduct(data.book[priorDate],row.product)||open.product.fields.filter(f=>f.order).length!==1||
      close.remaining===null||open.remaining===null||(!close.needsCount&&!open.needsCount))return row;
    const available=round(open.remaining+row.received.value!),used=round(available-close.remaining);
    if(used<0)return {...row,source:"counted",status:"inconsistent",unit:field.unit,opening:open.remaining,closing:close.remaining,available,used:null};
    return {...row,source:"counted",status:"complete",unit:field.unit,opening:open.remaining,closing:close.remaining,available,used};
  });
}

export type DemandForecast={target:number;average:number;samples:number;weekdaySamples:number;method:"weekday"|"average"};
export type SmartRecommendation=Recommendation&{
  forecast:DemandForecast|null;effectiveTarget:number|null;source:"learned"|"fixed"|"none";
  learningNote:string;
};
export function smartOrderRecommendations(data:OrderData,date:string,smart=true):SmartRecommendation[]{
  const samples=new Map<string,{date:string;used:number}[]>();
  if(smart){
    for(const d of daysEnding(shiftOrderDate(date,-1),28)){
      const entry=data.book[d];
      if(!entry)continue;
      for(const row of stockMovementsForData(data,d,entry.products)){
        // A fully out-of-stock day cannot establish demand. Never mix kg,
        // pieces, cuts, missing records, negative balances or today’s draft.
        if(row.status!=="complete"||row.available===null||row.available<=0||row.unit===null||row.used===null||
          row.product.fields.filter(f=>f.order).length!==1)continue;
        const key=productIdentity(row.product)+":"+row.unit;
        const list=samples.get(key)??[];list.push({date:d,used:row.used});samples.set(key,list);
      }
    }
  }
  const tomorrow=weekday(shiftOrderDate(date,1));
  return orderRecommendations(data,date).map(row=>{
    const single=row.product.fields.filter(f=>f.order).length===1;
    const history=single?samples.get(productIdentity(row.product)+":"+row.field.unit)??[]:[];
    const sameDay=history.filter(sample=>weekday(sample.date)===tomorrow);
    const selected=sameDay.length>=2?sameDay:history;
    const average=selected.length?selected.reduce((sum,x)=>sum+x.used,0)/selected.length:0;
    const rounded=row.field.unit==="pcs"?Math.ceil(average):Math.ceil(average*1000-1e-8)/1000;
    const forecast:DemandForecast|null=smart&&history.length>=3&&rounded<=999999?{
      target:rounded,average:round(average),samples:history.length,weekdaySamples:sameDay.length,method:sameDay.length>=2?"weekday":"average"
    }:null;
    const fixed=row.targetInput.trim()?quantity(row.targetInput,row.field.unit):null;
    const effectiveTarget=forecast?Math.max(forecast.target,fixed??0):fixed;
    const source=forecast?"learned":fixed===null?"none":"fixed";
    const learningNote=!smart?"Fixed target mode":!single?"Separate cut usage is not recorded; fixed target only":
      forecast?`${forecast.method==="weekday"?"Weekday pattern":"Recent average"} · ${forecast.method==="weekday"?forecast.weekdaySamples:forecast.samples} days`:
      `${history.length}/3 complete stock days needed for learning`;
    // No forecast overrides an invalid entered target or invalid actual balance.
    if(!forecast||row.reason==="Correct invalid stock quantity"||(row.targetInput.trim()&&fixed===null))
      return {...row,forecast,effectiveTarget,source,learningNote};
    const reason=row.remaining===null?(row.needsCount?(row.countInput?"Invalid actual stock count":"Enter actual stock in "+row.field.unit):"Enter both balances (0 if none)"):null;
    return {...row,reason,recommended:reason===null?round(Math.max(0,effectiveTarget!-row.remaining!)):null,forecast,effectiveTarget,source,learningNote};
  });
}

const statuses:DeliveryStatus[]=["matched","short","extra","not-received","unplanned","none","no-history","not-entered","not-comparable","invalid"];
export type DeliveryCounts=Record<DeliveryStatus,number>;
const emptyDeliveryCounts=()=>Object.fromEntries(statuses.map(status=>[status,0])) as DeliveryCounts;
export type SupplierStats={start:string;end:string;daysRecorded:number;counts:DeliveryCounts;products:{product:OrderProduct;counts:DeliveryCounts}[]};
export function supplierStatistics(book:OrderBook,end:string,days=30):SupplierStats{
  if(!Number.isInteger(days)||days<1||days>366)throw Error("Invalid report period");
  const dates=daysEnding(end,days),counts=emptyDeliveryCounts();
  const products=new Map<string,{product:OrderProduct;counts:DeliveryCounts}>();
  let daysRecorded=0;
  for(const date of dates){
    const entry=book[date];
    if(!entry)continue;
    daysRecorded++;
    for(const row of deliveryChecks(book,date,entry.products)){
      // A blank receipt in an autosaved draft is not proof that the supplier
      // failed to deliver; statistics need an actual entered receipt (0/No is valid).
      const status=entry.values[fieldKey(row.product.id,"received")]?.trim()?row.status:"not-entered";
      const key=productIdentity(row.product);
      const product=products.get(key)??{product:row.product,counts:emptyDeliveryCounts()};
      product.product=row.product;product.counts[status]++;counts[status]++;products.set(key,product);
    }
  }
  return {start:dates[0],end,daysRecorded,counts,products:[...products.values()]};
}
export type QuantityTotal={label:string;unit:OrderUnit;value:number;days:number};
type ProductWeek={product:OrderProduct;ordered:QuantityTotal[];received:QuantityTotal[];used:QuantityTotal[];validUsageDays:number};
export type WeeklyOrderReport={start:string;end:string;daysRecorded:number;sharesOpened:number;products:ProductWeek[];delivery:SupplierStats};
const addTotal=(totals:QuantityTotal[],label:string,unit:OrderUnit,value:number)=>{
  let total=totals.find(t=>t.label===label&&t.unit===unit);
  if(!total){total={label,unit,value:0,days:0};totals.push(total);}
  total.value=round(total.value+value);total.days++;
};
export function weeklyOrderReport(data:OrderData,end:string):WeeklyOrderReport{
  const dates=daysEnding(end,7),products=new Map<string,ProductWeek>();
  let daysRecorded=0,sharesOpened=0;
  for(const date of dates){
    const entry=data.book[date];
    if(!entry)continue;
    daysRecorded++;sharesOpened+=data.shares?.[date]?.count??0;
    const stock=new Map(stockMovementsForData(data,date,entry.products).map(row=>[productIdentity(row.product),row]));
    for(const product of entry.products){
      const key=productIdentity(product),report=products.get(key)??{product,ordered:[],received:[],used:[],validUsageDays:0};
      report.product=product;
      for(const f of product.fields.filter(f=>f.order||f.id==="received")){
        const raw=entry.values[fieldKey(product.id,f.id)];
        if(!raw?.trim())continue;
        const value=quantity(raw,f.unit);
        if(value!==null)addTotal(f.order?report.ordered:report.received,f.id==="leg"?"Leg":f.id==="shoulder"?"Shoulder":f.id==="order"?"Ordered":"Received",f.unit,value);
      }
      const movement=stock.get(key);
      if(movement?.status==="complete"&&movement.unit!==null&&movement.used!==null){
        addTotal(report.used,"Estimated depletion",movement.unit,movement.used);report.validUsageDays++;
      }
      products.set(key,report);
    }
  }
  return {start:dates[0],end,daysRecorded,sharesOpened,products:[...products.values()],delivery:supplierStatistics(data.book,end,7)};
}

export function monthForOrderDate(date:string){
  if(!validOrderDate(date))throw Error("Invalid order date");
  return date.slice(0,7);
}
export function shiftOrderMonth(month:string,steps:number){
  if(!/^\d{4}-\d{2}$/.test(month)||!validOrderDate(month+"-01")||!Number.isInteger(steps))throw Error("Invalid month");
  const value=new Date(month+"-01T00:00:00Z");value.setUTCMonth(value.getUTCMonth()+steps);
  return value.toISOString().slice(0,7);
}
export type CalendarDay={date:string;day:number;saved:boolean;shareOpened:boolean;today:boolean};
export function orderCalendar(data:OrderData,month:string,today:string):(CalendarDay|null)[]{
  if(!validOrderDate(month+"-01")||!validOrderDate(today))throw Error("Invalid calendar date");
  const first=month+"-01",offset=weekday(first);
  const last=shiftOrderDate(shiftOrderMonth(month,1)+"-01",-1);
  const slots:(CalendarDay|null)[]=Array.from({length:offset},()=>null);
  for(let i=1;i<=Number(last.slice(-2));i++){
    const date=month+"-"+String(i).padStart(2,"0");
    slots.push({date,day:i,saved:Boolean(data.book[date]),shareOpened:Boolean(data.book[date]&&data.shares?.[date]),today:date===today});
  }
  while(slots.length%7)slots.push(null);
  return slots;
}
