import {Ionicons} from "@expo/vector-icons";
import {useFocusEffect,useRouter} from "expo-router";
import {useCallback,useState} from "react";
import {Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";
import {useAuth} from "../providers/auth-provider";
import {listDrafts} from "../lib/local-batches";
import {loadOrders} from "../lib/order-storage";
import {bahrainDate,orderStatus,productsForOrder} from "../lib/meat-order";
import {AlhelliSeal} from "./AlhelliSeal";

const shortcuts=[
  ["Saved papers","documents-outline","/production-history"],
  ["Recipes","book-outline","/recipe-manager"],
  ["Products","pricetags-outline","/(tabs)/learning"],
  ["Barcode tester","scan-outline","/barcode-tester"],
  ["Barcode catalog","barcode-outline","/barcode-catalog"],
  ["Temporary files","folder-open-outline","/temporary-media"]
] as const;

export function PulseDesk(){
  const router=useRouter();
  const insets=useSafeAreaInsets();
  const {session}=useAuth();
  const owner=session?.user.id;
  const [drafts,setDrafts]=useState<number|null>(null);
  const [order,setOrder]=useState("");
  const [today,setToday]=useState(bahrainDate);
  useFocusEffect(useCallback(()=>{
    let active=true;
    const day=bahrainDate();
    setToday(day);
    setDrafts(null);
    setOrder("");
    if(owner) listDrafts(owner).then(rows=>{if(active)setDrafts(rows.length);}).catch(()=>{});
    loadOrders().then(data=>{
      if(!active)return;
      const saved=data.book[day];
      const status=orderStatus(saved?.values??{},productsForOrder(data,day));
      const count=data.shares?.[day]?.count;
      setOrder(!saved?"Start today’s order":status.ordered+" items to order"+(count?" · Share opened ×"+count:""));
    }).catch(()=>{if(active)setOrder("Open orders to check status");});
    return ()=>{active=false;};
  },[owner]));
  return <ScrollView style={s.page} contentContainerStyle={{padding:16,paddingTop:insets.top+14,paddingBottom:24}}>
    <View style={s.row}>
      <AlhelliSeal size="large"/>
      <View style={{flex:1}}>
        <Text style={s.brand}>ALHELLI</Text>
        <Text adjustsFontSizeToFit numberOfLines={1} style={s.headline}>Meat Production</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={()=>router.navigate("/(tabs)/settings")} style={s.icon}>
        <Ionicons name="settings-outline" size={23} color="#073B39"/>
      </Pressable>
    </View>
    <View style={[s.row,{marginVertical:16}]}>
      <Text style={[s.title,{flex:1}]}>Seef Arad</Text>
      <Text style={s.detail}>{new Date(today+"T12:00:00Z").toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"})}</Text>
    </View>
    <Pressable accessibilityRole="button" onPress={()=>router.navigate("/(tabs)/production")} style={({pressed})=>[s.hero,pressed&&s.down]}>
      <View style={s.row}>
        <Ionicons name="scan-outline" size={32} color="#68E5C3"/>
        <Text style={[s.title,{flex:1,color:"white",fontSize:21}]}>Production batch</Text>
      </View>
      {!!drafts && <Text style={{color:"#D3F4E9",marginTop:10}}>{drafts} saved {drafts===1?"draft":"drafts"} on this device</Text>}
      <View style={[s.row,s.cta]}>
        <Text style={[s.title,{flex:1}]}>{drafts?"Open batches":"Scan labels"}</Text>
        <Ionicons name="arrow-forward" size={20} color="#073B39"/>
      </View>
    </Pressable>
    <Pressable accessibilityRole="button" onPress={()=>router.navigate("/(tabs)/orders")} style={({pressed})=>[s.row,s.order,pressed&&s.down]}>
      <View style={[s.icon,{backgroundColor:"#FFE8DF"}]}><Ionicons name="clipboard-outline" size={24} color="#A53625"/></View>
      <View style={{flex:1,gap:4}}><Text style={s.title}>Daily meat order</Text><Text style={s.detail}>{order||"Seef Arad"}</Text></View>
      <Ionicons name="chevron-forward" color="#496461" size={20}/>
    </Pressable>
    <Pressable accessibilityRole="button" onPress={()=>router.push("/analytics")} style={({pressed})=>[s.row,s.order,pressed&&s.down]}>
      <Ionicons name="stats-chart-outline" size={24} color="#075A53"/>
      <Text style={[s.title,{flex:1}]}>Analytics</Text><Ionicons name="chevron-forward" color="#496461" size={20}/>
    </Pressable>
    <Text style={[s.title,{fontSize:18,marginTop:20,marginBottom:10}]}>Quick access</Text>
    <View style={s.grid}>{shortcuts.map(([title,icon,route])=>
      <Pressable key={route} accessibilityRole="button" onPress={()=>router.navigate(route)} style={({pressed})=>[s.tile,pressed&&s.down]}>
        <Ionicons name={icon} size={23} color="#075A53"/>
        <Text style={[s.title,{fontSize:14}]}>{title}</Text>
      </Pressable>)}</View>
  </ScrollView>;
}

const s=StyleSheet.create({
 page:{flex:1,backgroundColor:"#F3F7F5"},
 row:{flexDirection:"row",alignItems:"center",gap:11},
 brand:{color:"#075A53",fontWeight:"900",letterSpacing:2,fontSize:11},
 headline:{fontSize:23,letterSpacing:-0.7,fontWeight:"800",color:"#102E2D",marginTop:2},
 hero:{padding:18,backgroundColor:"#073B39",borderRadius:21},
 cta:{backgroundColor:"#68E5C3",borderRadius:12,paddingHorizontal:16,minHeight:50,marginTop:17},
 order:{marginTop:12,padding:14,borderRadius:16,backgroundColor:"white",borderWidth:1,borderColor:"#CFDCD7"},
 detail:{color:"#496461",fontSize:13},
 grid:{flexDirection:"row",gap:10,flexWrap:"wrap"},
 tile:{flexBasis:"45%",flexGrow:1,backgroundColor:"white",borderWidth:1,borderColor:"#DDE7E3",borderRadius:15,padding:14,gap:10},
 title:{fontWeight:"700",color:"#102E2D",fontSize:16},
 icon:{width:46,height:46,borderRadius:14,alignItems:"center",justifyContent:"center",backgroundColor:"white"},
 down:{opacity:0.76}
});
