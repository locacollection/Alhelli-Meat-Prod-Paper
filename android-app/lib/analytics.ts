import {savedForm,type SavedPaper} from "./saved-paper";
import {deliveryChecks,fieldKey,quantity,validOrderDate,type OrderData} from "./meat-order";
import {shiftOrderDate,smartOrderRecommendations,stockMovementsForData,productIdentity} from "./order-analytics";

export type Period={start:string;end:string};
export type ScanLog={id:string;date:string;seconds:number;mode:string;verified:number;review:number;possible:number;excluded:number;issues:string[];corrections:string[]};
export const tabs=["Overview","Production","Orders","Stock","Scanner"] as const;
export type Tab=typeof tabs[number];
export type Point={label:string;values:(number|null)[];details:string[]};
export type Plot={title:string;unit:string;series:string[];points:Point[]};
export type Report={cards:[string,string][];plots:Plot[];notes:string[]};
export const validPeriod=({start,end}:Period)=>validOrderDate(start)&&validOrderDate(end)&&start<=end;
export function previous(period:Period){
  const length=Math.round((Date.parse(period.end)-Date.parse(period.start))/86400000)+1;
  return {start:shiftOrderDate(period.start,-length),end:shiftOrderDate(period.start,-1)};
}
export const inPeriod=(day:string,p:Period)=>day>=p.start&&day<=p.end;
export function recipeKey(p:SavedPaper){
  const issue=savedForm(p).printable.recipe.issue;
  return issue?issue.code||issue.name:"GRN only";
}
const fmt=(n:number)=>String(Number(n.toFixed(3)));
const percent=(n:number,d:number)=>d?(100*n/d).toFixed(1)+"%":"—";
export function report(tab:Tab,period:Period,papers:SavedPaper[],orders:OrderData|null,logs:ScanLog[],filter=""):Report{
  const cards:Report["cards"]=[],notes:string[]=[],plots:Plot[]=[];
  const overview=tab==="Overview";
  const card=(label:string,value:string)=>cards.push([label,value]);
  function plot(title:string,unit:string,series:string[]){
    const chart:Plot={title,unit,series,points:[]};
    plots.push(chart);
    const map=new Map<string,Point>();
    return (label:string,values:(number|null)[],detail:string)=>{
      if(values.every(v=>v==null))return;
      let point=map.get(label);
      if(!point){point={label,values:series.map(()=>null),details:[]};map.set(label,point);chart.points.push(point);}
      values.forEach((v,i)=>{if(v!==null)point!.values[i]=Number(((point!.values[i]??0)+v).toFixed(3));});
      point.details.push(detail);
    };
  }
  if(overview||tab==="Production"){
    const weights=plot("Production by date","kg",["Input","Output","Waste"]);
    const products=plot("Finished products","kg",["Output"]);
    const value=plot("Production value","BHD",["Value"]);
    const waste=plot("Waste by recipe","%",["Waste"]);
    const monthly=period.start.slice(0,7)!==period.end.slice(0,7)?plot("Monthly output","kg",["Output"]):null;
    const grn=plot("GRN only","kg",["Received"]);
    const recipes=new Map<string,{input:number;loss:number;details:string[]}>();
    let input=0,output=0,loss=0,fils=0,count=0,received=0,grns=0;
    for(const p of papers){
      if(!inPeriod(p.production_date,period)||filter&&filter!==recipeKey(p))continue;
      const form=savedForm(p),issue=form.printable.recipe.issue;
      const date=p.production_date;
      const label=(issue?.name??"GRN")+" · "+(p.paper_reference||p.id.slice(0,8))+" · "+fmt(form.finishedGrams/1000)+" kg";
      if(!issue){received+=form.finishedGrams;grns++;grn(date,[form.finishedGrams/1000],label);continue;}
      input+=p.issue_weight_grams;output+=form.finishedGrams;loss+=p.wastage_weight_grams;fils+=p.finished_value_fils;count++;
      weights(date,[p.issue_weight_grams/1000,form.finishedGrams/1000,p.wastage_weight_grams/1000],label);
      monthly?.(date.slice(0,7),[form.finishedGrams/1000],date+" · "+label);
      value(date,[p.finished_value_fils/1000],label+" · "+(p.finished_value_fils/1000).toFixed(3)+" BHD");
      for(const item of form.products)products(item.name+" "+item.code,[item.grams/1000],date+" · "+label+" · "+fmt(item.grams/1000)+" kg");
      const key=issue.name+" "+issue.code;
      const roll=recipes.get(key)??{input:0,loss:0,details:[]};
      roll.input+=p.issue_weight_grams;roll.loss+=p.wastage_weight_grams;roll.details.push(date+" · "+label);recipes.set(key,roll);
    }
    if(count){
      card("Output",fmt(output/1000)+" kg");card("Yield",percent(output,input));card("Waste",fmt(loss/1000)+" kg");card("Production value",(fils/1000).toFixed(3)+" BHD");
      card("Input",fmt(input/1000)+" kg");card("Production papers",String(count));
      for(const [name,r] of recipes)if(r.input)waste(name,[100*r.loss/r.input],r.details.join("\n"));
      const ranked=productsData(plots[1]);
      const losses=productsData(plots[3]);
      if(losses.length>1)notes.push("Highest waste rate · "+losses[0].label+" · "+losses[0].values[0]+"%");
      if(ranked.length)notes.push("Highest output · "+ranked[0].label+" · "+ranked[0].values[0]+" kg");
    }
    if(grns)card("GRN only",fmt(received/1000)+" kg");
  }
  if(orders&&(overview||tab==="Orders"||tab==="Stock")){
    const stock=tab==="Stock";
    const byUnit=new Map<string,ReturnType<typeof plot>>();
    function add(title:string,unit:string,series:string[]){
      const key=title+unit;
      if(!byUnit.has(key))byUnit.set(key,plot(title,unit,series));
      return byUnit.get(key)!;
    }
    let days=0,missed=0,short=0,extra=0,matched=0,unknown=0;
    const totals=new Map<string,{ordered:number;filled:number}>();
    const usage=new Map<string,{name:string;unit:string;total:number;n:number;closing:number|null;date:string}>();
    const history=new Map<string,{date:string;used:number}[]>();
    const accuracy=new Map<string,{error:number;actual:number;samples:number}>();
    const weekdays=new Map<string,{sum:number;n:number;unit:string;day:number;details:string[]}>();
    for(const date of Object.keys(orders.book).sort()){
      if(!inPeriod(date,period)&&(!stock||date>=period.start||Date.parse(period.start)-Date.parse(date)>29*86400000))continue;
      const entry=orders.book[date],ps=entry.products.filter(p=>!filter||productIdentity(p)===filter);
      if(!ps.length)continue;
      days++;
      if(stock){
        for(const m of stockMovementsForData(orders,date,ps)){
          const name=m.product.name;
          if(m.unit && m.status==="complete" && m.used!==null && m.available!>0 && m.product.fields.filter(f=>f.order).length===1){
            const key=productIdentity(m.product)+m.unit;
            const records=history.get(key)??[];
            // Recreate the forecast available on the prior order date, excluding that day's observations.
            const samples=records.filter(x=>{
              const age=(Date.parse(date)-Date.parse(x.date))/86400000;
              return age>=2&&age<=29;
            });
            if(samples.length>=3 && date>=period.start){
              const same=samples.filter(x=>new Date(x.date).getUTCDay()===new Date(date).getUTCDay());
              const selected=same.length>=2?same:samples;
              const predicted=selected.reduce((sum,x)=>sum+x.used,0)/selected.length;
              const t=accuracy.get(m.unit)??{error:0,actual:0,samples:0};
              t.error+=Math.abs(predicted-m.used);t.actual+=m.used;t.samples++;accuracy.set(m.unit,t);
              add("Demand backtest",m.unit,["Predicted","Used"])(date,[predicted,m.used],name+" · "+fmt(predicted)+" predicted · "+m.used+" used");
            }
            history.set(key,[...records.slice(-29),{date,used:m.used}]);
          }
          if(date<period.start)continue;
          if(date===period.end&&m.closingParts.length===2&&m.closingParts.every(a=>a.value===0))notes.push(name+" · Zero stock recorded on "+date);
          if(m.unit&&m.closing!==null&&m.status==="complete"&&m.used!==null){
            const unit=m.unit,used=m.used;
            const detail=name+" · "+m.opening+" + "+m.received.value+" − "+m.closing+" = "+used+" "+unit;
            add("Stock & estimated use",unit,["Closing","Used"])(date,[m.closing,used],detail);
            if(m.available!>0){
              const day=new Date(date+"T00:00:00Z").getUTCDay(),key=unit+day;
              const w=weekdays.get(key)??{sum:0,n:0,unit,day,details:[]};
              w.sum+=used;w.n++;w.details.push(date+" · "+detail);weekdays.set(key,w);
            }
            const k=productIdentity(m.product)+unit;
            const row=usage.get(k)??{name,unit,total:0,n:0,date,closing:null};
            if(m.available!>0){row.total+=used;row.n++;}
            row.closing=m.closing;row.date=date;usage.set(k,row);
          }else unknown++;
          for(const a of m.closingParts)if(a.value!==null)
            add("Recorded balances",a.unit,["Display","Store"])(date,a===m.closingParts[0]?[a.value,null]:[null,a.value],name+" · "+a.label+" "+a.value+" "+a.unit);
        }
        continue;
      }
      for(const d of deliveryChecks(orders.book,date,ps)){
        const p=d.product,raw=entry.values[fieldKey(p.id,"received")];
        for(const f of p.fields.filter(x=>x.order)){
          const n=quantity(entry.values[fieldKey(p.id,f.id)],f.unit);
          if(n!==null)add(f.id==="order"?"Requests placed":"Requests · "+f.label,f.unit,["Requested"])(date,[n],p.name+" · "+n+" "+f.unit);
        }
        if(!raw?.trim()||!d.received||d.received.value===null){unknown++;continue;}
        const {unit,value}=d.received;
        const detail=p.name+" · Requested "+d.ordered+" · Received "+value+" "+unit;
        add("Actual receipts",unit,["Received"])(date,[value],detail);
        if(d.status==="short")short++;
        if(d.status==="extra"||d.status==="unplanned")extra++;
        if(d.status==="not-received")missed++;
        if(d.status==="matched")matched++;
        if(d.difference===null){unknown++;continue;}
        const ordered=Number((value-d.difference).toFixed(3));
        add("Delivery vs prior request",unit,["Requested","Received"])(date,[ordered,value],detail);
        const t=totals.get(unit)??{ordered:0,filled:0};
        t.ordered+=ordered;t.filled+=Math.min(ordered,value);totals.set(unit,t);
      }
    }
    if(stock){
      for(const [unit,t] of accuracy){
        card("Mean forecast error · "+unit,fmt(t.error/t.samples)+" "+unit);
        notes.push("Backtest · "+t.samples+" "+unit+" observations. Estimates use earlier records, not saved recommendations.");
      }
      for(const w of [...weekdays.values()].sort((a,b)=>a.day-b.day))
        add("Mean use per product observation",w.unit,["Estimated use"])(["Sun","Mon","Tue","Wed","Thu","Fri","Sat"][w.day],[w.sum/w.n],w.details.join("\n"));
      for(const p of plots.filter(p=>p.title.startsWith("Mean use"))){
        const high=productsData(p)[0];
        if(high&&p.points.length>=2)notes.push("Highest mean use · "+high.label+" · "+high.values[0]+" "+p.unit);
      }
      for(const r of usage.values()){
        if(!r.n)continue;
        const avg=r.total/r.n;
        notes.push(r.name+" · "+fmt(avg)+" "+r.unit+"/day ("+r.n+" days)"+(r.n>=3&&avg>0&&r.date===period.end?" · "+(r.closing!/avg).toFixed(1)+" days of stock":""));
      }
      if(!accuracy.size)notes.push("Insufficient compatible history for a demand backtest.");
      if(unknown)notes.push(unknown+" incomplete or incompatible stock records excluded from use estimates.");
      notes.push("Estimated use includes losses and adjustments. Only recorded, compatible units are compared.");
    }else if(days){
      card("Order days",String(days));card("Matched deliveries",String(matched));card("Short / missed",short+" / "+missed);card("Extra / unplanned",String(extra));
      for(const [unit,t] of totals)if(t.ordered)card("Fulfilment · "+unit,percent(t.filled,t.ordered));
      if(unknown)notes.push(unknown+" missing or non-comparable records excluded from fulfilment.");
      if(!overview&&orders.book[period.end]){
        for(const r of smartOrderRecommendations(orders,period.end)){
          if(filter&&productIdentity(r.product)!==filter||r.recommended===null)continue;
          const n=quantity(orders.book[period.end].values[fieldKey(r.product.id,r.field.id)],r.field.unit);
          add("End-date plan · current targets",r.field.unit,["Requested","Suggested"])(r.product.name+" "+r.field.label,[n,r.recommended],r.learningNote);
        }
      }
    }
  }
  if(overview||tab==="Scanner"){
    const scans=logs.filter(s=>inPeriod(s.date,period));
    const speed=plot("Mean seconds per sheet","s",["Fast","Deep"]);
    const labels=plot("Initial scan results","labels",["Verified","Review","Possible","Excluded"]);
    const issues=plot("Review flags by PLU","labels",["Flags"]);
    const fixes=plot("Labels corrected","labels",["Corrections"]);
    const times=new Map<string,{total:number;n:number;deep:boolean;date:string}>();
    let verified=0,total=0,seconds=0,possible=0,corrected=0;
    for(const s of scans){
      const detail=s.date+" · "+s.mode+" · "+s.seconds+" s · "+s.id.slice(-8);
      labels(s.date,[s.verified,s.review,s.possible,s.excluded],detail);
      const key=s.date+s.mode;
      const t=times.get(key)??{total:0,n:0,deep:s.mode==="deep",date:s.date};
      t.total+=s.seconds;t.n++;times.set(key,t);
      for(const plu of s.issues)issues(plu,[1],detail);
      fixes(s.date,[s.corrections.length],detail);
      corrected+=s.corrections.length;possible+=s.possible;seconds+=s.seconds;verified+=s.verified;total+=s.verified+s.review+s.possible;
    }
    for(const t of times.values())speed(t.date,t.deep?[null,t.total/t.n]:[t.total/t.n,null],t.n+" sheets");
    if(scans.length){card("Sheets",String(scans.length));card("Mean scan",(seconds/scans.length).toFixed(1)+" s");card("Auto-verified",percent(verified,total));card("Possible misses",String(possible));card("Corrected labels",String(corrected));card("Correction rate",percent(corrected,total));}
    if(!overview)notes.push("Last 1,500 local sheets since this update. Possible misses are flags. Auto-verification excludes out-of-scope labels.");
  }
  return {cards,plots:plots.filter(p=>p.points.length),notes};
}
function productsData(chart:Plot){return [...chart.points].sort((a,b)=>Number(b.values[0])-Number(a.values[0]));}
