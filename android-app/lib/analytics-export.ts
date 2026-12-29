import type {Report,Plot} from "./analytics";
const escape=(v:string)=>v.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const csvField=(v:string)=>'"'+(/^[\s]*[=+@-]/.test(v)?"'":"")+v.replace(/"/g,'""')+'"';
export function chartMax(plot:Plot){return Math.max(0.001,...plot.points.flatMap(p=>p.values.map(v=>v??0)));}
export function exportReport(title:string,r:Report){
 const lines=[title,...r.cards.map(([name,value])=>name+" · "+value),...r.notes];
 const rows=[["Report","Metric","Date or product","Series","Value","Unit"]];
 for(const [name,value] of r.cards)rows.push([title,name,"","",value,""]);
 for(const note of r.notes)rows.push([title,"Note","","",note,""]);
 let html='<meta charset="utf-8"><style>body{font:14px sans-serif;color:#103b36;margin:30px}h2{color:#075a53;break-after:avoid}section{break-inside:avoid;padding:6px 0;border-bottom:1px solid #ddd}i{display:inline-block;background:#14816b;height:9px;margin-right:8px}small{color:#496461}</style><h2>'+escape(title)+'</h2>'+lines.slice(1).map(l=>'<p>'+escape(l)+'</p>').join("");
 for(const p of r.hidden??[])for(const point of p.points)point.values.forEach((v,i)=>{
   if(v!==null)rows.push([title,p.title,point.label,p.series[i],String(v),p.unit]);
 });
 for(const p of r.plots){
   if(!r.cards.length && p.points.length)lines.push(p.title+" · "+p.points.slice(-1).map(v=>v.label+" · "+v.values.map((n,i)=>p.series[i]+" "+(n??"—")).join(", ")+" "+p.unit).join(""));
   const max=chartMax(p);
   html+='<h2>'+escape(p.title)+' · '+escape(p.unit)+'</h2>';
   for(const point of p.points){
     html+='<section><b>'+escape(point.label)+'</b>';
     point.values.forEach((v,i)=>{
       if(v===null)return;
       rows.push([title,p.title,point.label,p.series[i],String(v),p.unit]);
       html+='<div><i style="width:'+55*v/max+'%"></i>'+escape(p.series[i])+' '+v+' '+escape(p.unit)+'</div>';
     });
     html+='</section>';
   }
 }
 return {summary:lines.join("\n"),csv:"\uFEFF"+rows.map(row=>row.map(csvField).join(",")).join("\r\n"),html};
}
