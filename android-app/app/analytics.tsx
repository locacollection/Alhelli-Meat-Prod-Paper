import {ShiftChart} from "../components/ShiftChart";
import {useIsFocused} from "@react-navigation/native";
import {useEffect,useMemo,useState} from "react";
import {ActivityIndicator,Alert,FlatList,Modal,Pressable,ScrollView,Share,Text,TextInput,View} from "react-native";
import {SafeAreaView,SafeAreaProvider} from "react-native-safe-area-context";
import {router} from "expo-router";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as FS from "expo-file-system/legacy";
import {Ionicons} from "@expo/vector-icons";
import {useAppearance} from "../providers/appearance";
import {useAuth} from "../providers/auth-provider";
import {supabase} from "../lib/supabase";
import {bahrainDate,type OrderData} from "../lib/meat-order";
import {loadOrders,onOrdersSaved} from "../lib/order-storage";
import {productIdentity,shiftOrderDate} from "../lib/order-analytics";
import {scanHistory} from "../lib/scan-history";
import {report,previous,validPeriod,tabs,recipeKey,type Period,type Plot,type Tab,type ScanLog} from "../lib/analytics";
import {exportReport,chartMax} from "../lib/analytics-export";
import {savedForm,type SavedPaper} from "../lib/saved-paper";

const palette=["#087661","#C86827","#5264AD","#AF3952"];
function Graph({plot,expand}:{plot:Plot;expand?:()=>void}){
 const {colors:c}=useAppearance();
 const [selected,setSelected]=useState(-1);
 const max=chartMax(plot),point=plot.points[selected];
 const height=expand?112:222;
 const scale=Math.pow(10,Math.floor(Math.log10(max)));
 const top=Math.ceil(max/scale*2)*scale/2;
 const dated=plot.points.every(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.label));
 if(plot.points.length===1&&plot.series.length===1&&expand){
   const only=plot.points[0];
   return <Pressable onPress={()=>setSelected(selected===0?-1:0)} accessibilityRole="button" style={{gap:6,backgroundColor:c.surface,padding:14,borderRadius:16}}>
     <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
       <View style={{flex:1}}><Text style={{color:c.ink,fontWeight:"700"}}>{plot.title}</Text><Text style={{color:c.muted,fontSize:12}}>{only.label}</Text></View>
       <Text style={{color:c.brand,fontWeight:"800",fontSize:17}}>{only.values[0]} {plot.unit}</Text>
       <Ionicons name={point?"chevron-up":"chevron-down"} size={16} color={c.muted}/>
     </View>
     {point?.details.map((v,i)=><Text key={i} style={{color:c.muted}}>{v}</Text>)}
   </Pressable>;
 }
 return <View style={{gap:10,backgroundColor:c.surface,padding:14,borderRadius:16}}>
   <View style={{flexDirection:"row",alignItems:"center"}}>
     <Text style={{flex:1,fontSize:16,color:c.ink,fontWeight:"800"}}>{plot.title} · {plot.unit}</Text>
     {expand&&<Pressable accessibilityLabel="Expand chart" onPress={expand} style={{padding:10}}><Ionicons name="expand-outline" size={20} color={c.brand}/></Pressable>}
   </View>
   <View style={{flexDirection:"row",flexWrap:"wrap",gap:10}}>{plot.series.map((name,i)=><Text key={name} style={{fontWeight:"700",color:palette[i],fontSize:12}}>● {name}</Text>)}</View>
   <View style={{flexDirection:"row",alignItems:"flex-start",gap:5}}>
   <View style={{height,marginTop:22,justifyContent:"space-between",alignItems:"flex-end"}}>
     {[top,top/2,0].map(t=><Text key={t} style={{fontSize:10,color:c.muted,fontVariant:["tabular-nums"]}}>{Number(t.toPrecision(4))}</Text>)}
   </View>
   <FlatList style={{flex:1}} horizontal data={plot.points} keyExtractor={p=>p.label} extraData={selected} initialNumToRender={6}
     windowSize={4} contentContainerStyle={{paddingBottom:10,gap:6}}
     renderItem={({item:p,index:i})=><Pressable key={p.label} accessibilityRole="button" accessibilityLabel={p.label+" "+p.values.join(", ")}
     onPress={()=>setSelected(i===selected?-1:i)} style={{width:Math.max(66,p.values.length*36),borderRadius:8,padding:3,backgroundColor:i===selected?c.greenSoft:c.surface}}>
     <View style={{height:height+19,flexDirection:"row",alignItems:"flex-end",justifyContent:"center",gap:3}}>
       {[0,0.5,1].map(t=><View key={t} style={{position:"absolute",left:0,right:0,bottom:height*t,borderTopWidth:1,borderColor:c.line}}/>)}
       {p.values.map((v,j)=><View key={j} style={{flex:1,alignItems:"center",gap:4}}>
         <Text adjustsFontSizeToFit numberOfLines={1} style={{fontSize:11,fontWeight:"700",color:c.ink}}>{v??"—"}</Text>
         <View style={{height:v===null?0:v/top*height,width:"72%",borderTopLeftRadius:4,borderTopRightRadius:4,backgroundColor:palette[j]}}/>
       </View>)}
     </View>
     <Text numberOfLines={2} style={{borderTopWidth:1,borderColor:c.line,paddingTop:5,textAlign:"center",color:c.ink,fontSize:11,minHeight:37}}>{dated?p.label.slice(8)+"/"+p.label.slice(5,7):p.label}</Text>
   </Pressable>}/>
   </View>
   {point&&<View style={{gap:6}}><Text style={{fontWeight:"800",color:c.ink}}>{point.label}</Text>
     {point.details.map((v,i)=><Text key={i} selectable style={{color:c.muted}}>{v}</Text>)}</View>}
 </View>;
}
const presets=[["Today",1],["Yesterday",0],["7 days",7],["30 days",30],["Month",31],["Year",365],["Custom",-1]] as const;
function range(days:number):Period{
 const today=bahrainDate(),end=days===0?shiftOrderDate(today,-1):today;
 return {end,start:days===365?end.slice(0,4)+"-01-01":days===31?end.slice(0,7)+"-01":shiftOrderDate(end,1-Math.max(1,days))};
}
export default function Analytics(){return <ReportScreen/>;}
export function ReportScreen({embedded=false}:{embedded?:boolean}){
 const focused=useIsFocused();
 const ChartView=useAppearance().mode==="shift"?ShiftChart:Graph;
 const {colors:c}=useAppearance(),{user}=useAuth(),owner=user?.id??"";
 const [tab,setTab]=useState<Tab>("Overview"),[filter,setFilter]=useState("");
 const [period,setPeriod]=useState(()=>range(7)),[days,setDays]=useState(7);
 const [compare,setCompare]=useState(false),[custom,setCustom]=useState<Period|null>(null);
 const [papers,setPapers]=useState<SavedPaper[]>([]),[orders,setOrders]=useState<OrderData|null>(null),[logs,setLogs]=useState<ScanLog[]>([]);
 const [busy,setBusy]=useState(true),[warnings,setWarnings]=useState<string[]>([]),[refresh,setRefresh]=useState(0);
 const [full,setFull]=useState<Plot|null>(null),[sharing,setSharing]=useState(false);
 useEffect(()=>onOrdersSaved(()=>{
   if(tab==="Overview"||tab==="Orders"||tab==="Stock"){setFull(null);setRefresh(n=>n+1);}
 }),[tab]);
 const valid=validPeriod(period),other=custom??(valid?previous(period):period);
 const start=compare&&other.start<period.start?other.start:period.start,end=compare&&other.end>period.end?other.end:period.end;
 const ready=valid&&(!compare||validPeriod(other));
 const cloud=tab==="Overview"||tab==="Production";
 useEffect(()=>{
   let active=true;
   if(!ready||!focused)return;
   setBusy(true);
   const timer=setTimeout(async()=>{
     const errors:string[]=[],records:SavedPaper[]=[];
     let data:OrderData|null=null,scans:ScanLog[]=[];
     await Promise.all([
       (async()=>{
         if(!cloud)return;
         const db=supabase;
         if(!db||!owner){errors.push("Sign in to load saved production papers.");return;}
         try{
           for(let offset=0;active;offset+=200){
             const result=await db.from("meat_production_papers").select("id,production_date,plant,staff_name,paper_reference,issue_weight_grams,minced_weight_grams,boneless_weight_grams,wastage_weight_grams,finished_value_fils,label_count,label_details,created_at")
              .eq("owner_id",owner).gte("production_date",start).lte("production_date",end).order("production_date").order("id").range(offset,offset+199);
             if(result.error)throw result.error;
             records.push(...result.data as SavedPaper[]);
             if(result.data.length<200)break;
           }
         }catch{records.length=0;errors.push("Production papers unavailable. Refresh to retry.");}
       })(),
       (tab==="Production"||tab==="Scanner")?Promise.resolve():loadOrders().then(v=>{data=v;}).catch(()=>{errors.push("Order history unavailable.");}),
       (tab!=="Scanner"&&tab!=="Overview")?Promise.resolve():scanHistory(owner).then(v=>{scans=v;}).catch(()=>{errors.push("Scanner history unavailable.");})
     ]);
     if(active){setPapers(records);setOrders(data);setLogs(scans);setWarnings(errors);setBusy(false);}
   },180);
   return ()=>{active=false;clearTimeout(timer);};
 },[owner,tab,cloud,start,end,ready,refresh,focused]);
 const options=useMemo(()=>{
   const map=new Map<string,string>();
   if(tab==="Production")for(const p of papers)map.set(recipeKey(p),savedForm(p).printable.recipe.issue?.name??"GRN only");
   if(tab==="Orders"||tab==="Stock")for(const entry of Object.values(orders?.book??{}))for(const p of entry.products)map.set(productIdentity(p),p.name);
   return [...map];
 },[tab,papers,orders]);
 const chosen=filter;
 const results=useMemo(()=>ready?[period,...(compare?[other]:[])].map(p=>({period:p,...report(tab,p,papers,orders,logs,chosen)})):[],
 [ready,period,compare,other.start,other.end,tab,papers,orders,logs,chosen]);
 function chip(label:string,action:()=>void,selected=false){
   return <Pressable key={label} accessibilityRole="button" accessibilityState={{selected}} onPress={action}
    style={{backgroundColor:selected?c.brand:c.surface,borderRadius:12,paddingHorizontal:13,minHeight:43,justifyContent:"center",borderWidth:1,borderColor:selected?c.brand:c.line}}>
     <Text style={{color:selected?"white":c.brand,fontSize:13,fontWeight:"700"}}>{label}</Text></Pressable>;
 }
 function dates(p:Period,change:(v:Period)=>void){
   return <View style={{flexDirection:"row",gap:8}}>{(["start","end"] as const).map(k=>
     <TextInput key={k} accessibilityLabel={k+" date YYYY-MM-DD"} value={p[k]} onChangeText={v=>change({...p,[k]:v})}
      placeholder="YYYY-MM-DD" placeholderTextColor={c.muted} maxLength={10} style={{flex:1,minHeight:46,borderRadius:10,backgroundColor:c.surface,color:c.ink,padding:10}}/>)}</View>;
 }
 async function send(kind:string){
   if(sharing)return;
   setSharing(true);
   try{
     const name=options.find(([k])=>k===chosen)?.[1]??chosen;
     const exports=results.map(r=>exportReport(["Alhelli",tab,name,r.period.start+" – "+r.period.end,...warnings].filter(Boolean).join(" · "),r));
     if(kind==="Share"){await Share.share({message:exports.map(x=>x.summary).join("\n\n")});return;}
     const pdf=kind==="PDF";
     if(!await Sharing.isAvailableAsync())throw Error();
     const uri=pdf?(await Print.printToFileAsync({html:"<html><body>"+exports.map(x=>x.html).join('<div style="page-break-before:always"></div>')+"</body></html>"})).uri:FS.cacheDirectory+"Alhelli-"+tab+"-"+Date.now()+".csv";
     if(!pdf)await FS.writeAsStringAsync(uri,exports.map((x,i)=>i?x.csv.slice(x.csv.indexOf("\r\n")+2):x.csv).join("\r\n"));
     await Sharing.shareAsync(uri,{mimeType:pdf?"application/pdf":"text/csv"});
   }catch{Alert.alert("Export unavailable","Please retry.");}finally{setSharing(false);}
 }
 const strip={gap:7,paddingVertical:2};
 return <SafeAreaView edges={embedded?["top","left","right"]:undefined} style={{flex:1,backgroundColor:c.canvas}}>
  <View style={{flexDirection:"row",alignItems:"center",paddingHorizontal:8}}>
    {!embedded&&<Pressable accessibilityLabel="Back" onPress={()=>router.back()} style={{padding:12}}><Ionicons name="arrow-back" color={c.ink} size={23}/></Pressable>}
    <Text style={{flex:1,fontSize:24,fontWeight:"800",color:c.ink}}>{embedded?"Insights":"Analytics"}</Text>
    <Pressable accessibilityLabel="Refresh analytics" onPress={()=>setRefresh(n=>n+1)} style={{padding:12}}><Ionicons name="refresh" color={c.brand} size={23}/></Pressable>
  </View>
  <ScrollView contentContainerStyle={{padding:14,gap:12,paddingBottom:34}} keyboardShouldPersistTaps="handled">
    <ScrollView horizontal contentContainerStyle={strip}>{tabs.map(t=>chip(t,()=>{setTab(t);setFilter("");},tab===t))}</ScrollView>
    <ScrollView horizontal contentContainerStyle={strip}>{presets.map(([label,n])=>chip(label,()=>{setDays(n);if(n>=0)setPeriod(range(n));setCustom(null);},days===n))}</ScrollView>
    {days===-1&&dates(period,setPeriod)}
    <View style={{flexDirection:"row",alignItems:"center",gap:5}}>
      <Text style={{flex:1,color:c.muted}}>{period.start} – {period.end}</Text>
      {chip("Compare",()=>{setCompare(!compare);setCustom(null);},compare)}
    </View>
    {compare&&<><Text style={{color:c.muted}}>Comparison dates</Text>{dates(other,setCustom)}</>}
    {!ready?<Text style={{color:c.danger}}>Enter valid dates in YYYY-MM-DD order, earliest first.</Text>:busy?<ActivityIndicator color={c.brand}/>:<>
      {(options.length>0||!!chosen)&&<ScrollView horizontal contentContainerStyle={strip}>{chip("All",()=>setFilter(""),!chosen)}
        {chosen&&!options.some(([k])=>k===chosen)&&chip(chosen,()=>setFilter(""),true)}
        {options.map(([key,label])=><View key={key}>{chip(label,()=>setFilter(key),key===chosen)}</View>)}</ScrollView>}
      {warnings.map(w=><Text key={w} style={{color:c.amber}}>{w}</Text>)}
      {results.some(r=>r.plots.length>0)&&<Text style={{color:c.muted,fontSize:12}}>{ChartView===ShiftChart?"Tap a date or bar for details · — means no reading":"Tap a bar for details · Dates in DD/MM · — means no reading"}</Text>}
      {results.some(r=>r.cards.length||r.plots.length)&&<View style={{flexDirection:"row",gap:8}}>{["PDF","CSV","Share"].map(kind=>chip(kind,()=>void send(kind)))}{sharing&&<ActivityIndicator/>}</View>}
      {results.map((r,i)=><View key={JSON.stringify([i,tab,r.period,chosen,refresh])} style={{gap:12}}>
        {compare&&<Text style={{fontSize:17,fontWeight:"800",color:c.ink}}>{i?"Comparison":"Selected"} · {r.period.start} – {r.period.end}</Text>}
        {!r.cards.length&&!r.plots.length?<Text style={{color:c.muted}}>No recorded data for this selection.</Text>:null}
        <View style={{flexDirection:"row",flexWrap:"wrap",gap:10}}>{r.cards.map(([name,value])=>
          <View key={name} style={{flexBasis:"45%",flexGrow:1,gap:6,backgroundColor:ChartView===ShiftChart?c.ink:c.surface,padding:14,borderRadius:14}}>
           <Text style={{color:ChartView===ShiftChart?"#DAE1F7":c.muted,fontSize:12}}>{name}</Text><Text style={{color:ChartView===ShiftChart?"#D5FC73":c.brand,fontSize:19,fontWeight:"800"}}>{value}</Text>
          </View>)}</View>
        {r.notes.map((n,j)=><Text key={j} style={{color:c.muted}}>{n}</Text>)}
        {r.plots.map(p=><ChartView key={p.title+p.unit} plot={p} expand={()=>setFull(p)}/>)}
      </View>)}
    </>}
  </ScrollView>
  {full&&<Modal visible onRequestClose={()=>setFull(null)}><SafeAreaProvider><SafeAreaView style={{flex:1,backgroundColor:c.canvas,padding:12}}>
    <ScrollView contentContainerStyle={{gap:15}}>{chip("Close",()=>setFull(null))}<ChartView plot={full}/></ScrollView>
  </SafeAreaView></SafeAreaProvider></Modal>}
 </SafeAreaView>;
}
