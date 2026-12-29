import {Ionicons} from "@expo/vector-icons";
import {router,useFocusEffect} from "expo-router";
import {useCallback,useState} from "react";
import {AppState,Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useAuth} from "../providers/auth-provider";
import {listDrafts} from "../lib/local-batches";
import {loadOrders} from "../lib/order-storage";
import {bahrainDate,orderStatus,type OrderData} from "../lib/meat-order";
import {shiftOrderDate} from "../lib/order-analytics";
import {AlhelliSeal} from "./AlhelliSeal";

const navy="#131B35",blue="#3544D7",lime="#D5FC73",muted="#53607C";
const destinations=[
 ["Products & prices","pricetags-outline","/(tabs)/learning","Catalog"],
 ["Recipes","book-outline","/recipe-manager","Catalog"],
 ["Barcode catalog","barcode-outline","/barcode-catalog","Catalog"],
 ["Barcode tester","scan-outline","/barcode-tester","Catalog"],
 ["Production history","documents-outline","/production-history","Records"],
 ["Order history","calendar-outline","/(tabs)/orders","Records"],
 ["Analytics","pulse-outline","/(tabs)/insights","Records"],
 ["Temporary files","folder-open-outline","/temporary-media","Device"],
 ["Settings","options-outline","/(tabs)/settings","Device"]
] as const;
function open(path:string){
 if(path==="/(tabs)/orders")router.navigate({pathname:path,params:{task:"history",stamp:String(Date.now())}} as any);
 else router.navigate(path as any);
}
function LinkRow({item}:{item:typeof destinations[number]}){
 return <Pressable accessibilityRole="button" onPress={()=>open(item[2])} style={({pressed})=>[s.link,pressed&&{opacity:.6}]}>
   <View style={s.icon}><Ionicons name={item[1]} size={21} color={blue}/></View>
   <Text style={[s.label,{flex:1}]}>{item[0]}</Text><Ionicons name="arrow-forward" color={muted} size={18}/>
 </Pressable>;
}
function Header({title}:{title:string}){
 return <View style={s.row}><AlhelliSeal/><View style={{flex:1}}>
   <Text style={s.micro}>ALHELLI   /   SEEF ARAD</Text><Text style={s.title}>{title}</Text>
 </View><Pressable accessibilityLabel="Settings" onPress={()=>open("/(tabs)/settings")} style={[s.icon,{backgroundColor:"white"}]}><Ionicons name="options-outline" size={23} color={navy}/></Pressable></View>;
}
export function ShiftLibrary(){
 const inset=useSafeAreaInsets(),[search,setSearch]=useState("");
 const matches=destinations.filter(d=>d[0].toLowerCase().includes(search.trim().toLowerCase()));
 return <ScrollView style={s.page} keyboardShouldPersistTaps="handled" contentContainerStyle={[s.content,{paddingTop:inset.top+16}]}>
   <Header title="Library"/>
   <View style={[s.row,{backgroundColor:"white",paddingHorizontal:16,borderRadius:16}]}><Ionicons name="search" color={muted} size={20}/>
    <TextInput accessibilityLabel="Search library" placeholder="Find a tool or record" placeholderTextColor={muted} value={search} onChangeText={setSearch} style={{flex:1,minHeight:52,color:navy}}/>
    {!!search&&<Pressable accessibilityLabel="Clear search" hitSlop={12} onPress={()=>setSearch("")}><Ionicons name="close" size={22} color={navy}/></Pressable>}
   </View>
   {!matches.length&&<Text style={s.label}>No matching tools</Text>}
   {["Catalog","Records","Device"].map(group=>{
     const rows=matches.filter(d=>d[3]===group);
     return rows.length?<View key={group} style={{gap:8}}><Text style={s.micro}>{group.toUpperCase()}</Text><View style={s.group}>{rows.map(item=><LinkRow key={item[0]} item={item}/>)}</View></View>:null;
   })}
 </ScrollView>;
}
export function ShiftHome(){
 const {user}=useAuth(),owner=user?.id,inset=useSafeAreaInsets();
 const [book,setBook]=useState<OrderData|null>(null),[day,setDay]=useState(bahrainDate),[drafts,setDrafts]=useState<number|null>(null);
 const [failed,setFailed]=useState(false);
 useFocusEffect(useCallback(()=>{
   let active=true;
   const refresh=()=>{
     setDay(bahrainDate());
     loadOrders().then(data=>{if(active){setBook(data);setFailed(false);}}).catch(()=>{if(active){setFailed(true);setBook(null);}});
     if(owner)listDrafts(owner).then(d=>{if(active)setDrafts(d.length);}).catch(()=>{if(active)setDrafts(null);});
   };
   setDrafts(null);refresh();
   const listener=AppState.addEventListener("change",s=>{if(s==="active")refresh();});
   const timer=setInterval(()=>setDay(bahrainDate()),30000);
   return ()=>{active=false;listener.remove();clearInterval(timer);};
 },[owner]));
 const saved=book?.book[day],status=saved?orderStatus(saved.values,saved.products):null;
 const days=Array.from({length:7},(_,i)=>shiftOrderDate(day,i-6));
 const title=new Date(day+"T12:00:00Z").toLocaleDateString("en-GB",{weekday:"long",month:"short",day:"numeric",timeZone:"UTC"});
 return <ScrollView style={s.page} contentContainerStyle={[s.content,{paddingTop:inset.top+16}]}>
   <Header title="My shift"/>
   <View style={{backgroundColor:navy,borderRadius:25,padding:19,gap:17}}>
    <View style={s.row}><Text style={[s.micro,{color:lime,flex:1}]}>ORDER LOG</Text><Text style={{fontWeight:"700",color:"white"}}>{title}</Text></View>
    <View style={[s.row,{justifyContent:"space-between",gap:3}]}>{days.map(date=>{
      const entry=book?.book[date],now=date===day;
      return <Pressable key={date} accessibilityLabel={date+(entry?" saved":"")} onPress={()=>router.navigate({pathname:"/(tabs)/orders",params:{task:now?"today":"history",date,stamp:String(Date.now())}} as any)}
       style={{flex:1,alignItems:"center",paddingVertical:10,borderRadius:14,backgroundColor:now?lime:"#253050",gap:6}}>
       <Text style={{fontSize:11,color:now?navy:"#C3CBE1"}}>{"SMTWTFS"[new Date(date).getUTCDay()]}</Text>
       <Text style={{fontWeight:"800",color:now?navy:"white",fontSize:16}}>{date.slice(-2)}</Text>
       <View style={{height:5,width:5,borderRadius:3,backgroundColor:entry?(now?navy:lime):"transparent"}}/>
      </Pressable>;
    })}</View>
    <Pressable style={s.row} onPress={()=>router.navigate({pathname:"/(tabs)/orders",params:{task:"today",stamp:String(Date.now())}} as any)}>
     <View style={{flex:1,gap:4}}><Text style={{fontSize:22,color:"white",fontWeight:"800"}}>{failed?"Check orders":!book?"Loading…":status?status.ordered+" items to order":"Start daily order"}</Text>
      <Text style={{color:"#C6CFE7",fontSize:13}}>{status?!status.ready?"Check quantities":status.filled+" / "+status.total+" fields entered":"Stock, receipts and requests"}</Text></View>
     <Ionicons name="arrow-forward-circle" size={42} color={lime}/>
    </Pressable>
   </View>
   <View style={s.row}>
    <Pressable style={[s.tile,{backgroundColor:blue,flex:1.25}]} onPress={()=>router.navigate("/(tabs)/production")}>
      <Ionicons name="scan-outline" size={31} color="white"/><View><Text style={[s.label,{color:"white",fontSize:18}]}>Production</Text><Text style={{fontSize:12,color:"#E1E5FF",marginTop:4}}>{drafts?drafts+" saved drafts":"Recipes & GRN"}</Text></View>
    </Pressable>
    <Pressable style={s.tile} onPress={()=>open("/(tabs)/insights")}>
      <Ionicons name="analytics-outline" size={31} color={blue}/><View><Text style={[s.label,{fontSize:18}]}>Insights</Text><Text style={{fontSize:12,color:muted,marginTop:4}}>View reports</Text></View>
    </Pressable>
   </View>
   <Text style={s.micro}>QUICK ACCESS</Text>
   <View style={s.group}>{[4,0,1,5].map(i=><LinkRow key={i} item={destinations[i]}/>)}</View>
 </ScrollView>;
}
const s=StyleSheet.create({
 page:{flex:1,backgroundColor:"#F1F3FA"},content:{padding:16,gap:16,paddingBottom:30},
 row:{flexDirection:"row",alignItems:"center",gap:12},icon:{height:42,width:42,borderRadius:14,alignItems:"center",justifyContent:"center",backgroundColor:"#EDF0FF"},
 title:{fontSize:27,letterSpacing:-1,fontWeight:"900",color:navy},label:{fontWeight:"700",fontSize:15,color:navy},
 micro:{color:muted,fontSize:10,fontWeight:"900",letterSpacing:1.5},group:{borderRadius:20,overflow:"hidden",backgroundColor:"white"},
 link:{flexDirection:"row",alignItems:"center",padding:12,gap:12,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:"#D9DEEF"},
 tile:{flex:1,minHeight:134,padding:15,backgroundColor:"white",borderRadius:21,justifyContent:"space-between",gap:18}
});
