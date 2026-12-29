import {useState} from "react";
import {Pressable,Text,View} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import type {Plot} from "../lib/analytics";
import {adjacent,scaleTop} from "../lib/shift";
const tones=["#3544D7","#C54D1B","#007460","#B62577"];
const ink="#131B35",muted="#53607C",line="#E2E6F2";
export function ShiftChart({plot,expand}:{plot:Plot;expand?:()=>void}){
 const daily=plot.points.length>1&&plot.points.every(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.label));
 const [trend,setTrend]=useState(daily),[page,setPage]=useState(0),[index,setIndex]=useState(0),[width,setWidth]=useState(0);
 const size=trend?7:5;
 const pages=Math.ceil(plot.points.length/size);
 const current=Math.min(page,pages-1);
 const end=daily?plot.points.length-current*size:Math.min(plot.points.length,(current+1)*size);
 const start=daily?Math.max(0,end-size):current*size;
 const points=plot.points.slice(start,end);
 const focus=Math.min(index,points.length-1);
 const selected=points[focus];
 const top=scaleTop(plot.points.flatMap(p=>p.values));
 const height=expand?135:230;
 const gap=width/Math.max(1,points.length);
 const y=(v:number)=>height*(1-v/top);
 const move=(n:number)=>{setPage(n);setIndex(0);};
 const pageButton=(delta:number)=>{
   const target=current+(daily?-delta:delta),off=target<0||target>=pages;
   return <Pressable accessibilityLabel={delta<0?"Previous points":"Next points"} disabled={off} onPress={()=>move(target)} style={{padding:9,opacity:off?.24:1}}>
     <Ionicons name={delta<0?"chevron-back":"chevron-forward"} size={19} color={ink}/>
   </Pressable>;
 };
 return <View style={{backgroundColor:"white",padding:15,borderRadius:22,gap:13}}>
   <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
     <View style={{flex:1}}><Text style={{fontWeight:"800",fontSize:16,color:ink}}>{plot.title}</Text>
      <Text style={{fontSize:12,color:muted,marginTop:3}}>{plot.unit} · {plot.points.length} {daily?"days":"records"}</Text>
     </View>
     {daily&&<Pressable onPress={()=>{setTrend(!trend);move(0);}} style={{padding:10,backgroundColor:"#E9EEFE",borderRadius:12}}>
       <Text style={{fontSize:12,fontWeight:"800",color:tones[0]}}>{trend?"Bars":"Trend"}</Text>
     </Pressable>}
     {expand&&<Pressable accessibilityLabel="Expand chart" onPress={expand} style={{padding:9}}><Ionicons name="expand-outline" size={19} color={ink}/></Pressable>}
   </View>
   <View style={{flexDirection:"row",gap:10,flexWrap:"wrap"}}>{plot.series.map((s,i)=><Text key={s} style={{color:tones[i],fontWeight:"700",fontSize:12}}>● {s}</Text>)}</View>
   {trend?<View style={{flexDirection:"row",gap:6,paddingVertical:5}}>
     <View style={{height,justifyContent:"space-between"}}>{[top,top/2,0].map(v=><Text key={v} style={{fontSize:10,color:muted}}>{Number(v.toPrecision(4))}</Text>)}</View>
     <View onLayout={e=>setWidth(e.nativeEvent.layout.width)} style={{height:height+28,flex:1}}>
       {[0,.5,1].map(t=><View key={t} style={{position:"absolute",top:t*height,width:"100%",height:1,backgroundColor:line}}/>)}
       {width>0&&points.map((p,i)=><View key={p.label} pointerEvents="none" style={{position:"absolute",top:0,left:gap*(i+.5)}}>
         {i===focus&&<View style={{position:"absolute",height,backgroundColor:"#BCC6F6",width:1}}/>}
         {p.values.map((v,j)=>{
           if(v===null)return null;
           const prev=points[i-1],last=prev?.values[j];
           const dy=last==null?0:y(v)-y(last),len=Math.hypot(gap,dy);
           return <View key={j} style={{position:"absolute",top:y(v)}}>
             {last!=null&&adjacent(prev.label,p.label)&&<View style={{position:"absolute",height:2,width:len,left:-(gap+len)/2,top:-dy/2-1,transform:[{rotate:Math.atan2(dy,gap)+"rad"}],backgroundColor:tones[j]}}/>}
             <View style={{position:"absolute",left:-4,top:-4,width:8,height:8,borderRadius:5,borderWidth:1,borderColor:"white",backgroundColor:tones[j]}}/>
           </View>;
         })}
       </View>)}
       <View style={{flexDirection:"row",flex:1}}>{points.map((p,i)=><Pressable key={p.label} accessibilityLabel={p.label} onPress={()=>setIndex(i)} style={{flex:1,justifyContent:"flex-end",alignItems:"center"}}>
         <Text adjustsFontSizeToFit numberOfLines={1} style={{color:i===focus?tones[0]:muted,fontSize:10,fontWeight:"700"}}>{p.label.slice(8)}/{p.label.slice(5,7)}</Text>
       </Pressable>)}</View>
     </View>
   </View>:points.map((p,i)=><Pressable onPress={()=>setIndex(i)} key={p.label} style={{padding:10,backgroundColor:i===focus?"#F1F3FC":"white",borderRadius:12,gap:6}}>
     <Text style={{fontWeight:"700",color:ink,fontSize:13}}>{p.label}</Text>
     {p.values.map((v,j)=><View key={j} style={{flexDirection:"row",alignItems:"center",gap:8}}>
      <View style={{height:9,flex:1,borderRadius:5,backgroundColor:line}}><View style={{height:9,borderRadius:5,width:`${100*(v??0)/top}%`,backgroundColor:tones[j]}}/></View>
      <Text style={{fontWeight:"700",color:tones[j],minWidth:54,textAlign:"right"}}>{v??"—"}</Text>
     </View>)}
   </Pressable>)}
   {pages>1&&<View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}>{pageButton(-1)}<Text style={{color:muted}}>{start+1}–{end} / {plot.points.length}</Text>{pageButton(1)}</View>}
   {selected&&<View style={{gap:6,padding:13,backgroundColor:ink,borderRadius:15}}>
    <Text style={{fontSize:12,color:"#D5FC73",fontWeight:"800"}}>{selected.label}</Text>
    {trend&&selected.values.map((v,i)=><Text key={i} style={{color:"white",fontWeight:"700"}}>{plot.series[i]}   {v===null?"—":v+" "+plot.unit}</Text>)}
    {selected.details.slice(0,expand?2:undefined).map((d,i)=><Text selectable key={i} style={{fontSize:12,lineHeight:17,color:"#DFE6FF"}}>{d}</Text>)}
    {expand&&selected.details.length>2&&<Pressable onPress={expand}><Text style={{color:"#D5FC73"}}>Expand for all records</Text></Pressable>}
   </View>}
 </View>;
}
