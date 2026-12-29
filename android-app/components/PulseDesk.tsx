import {Ionicons} from "@expo/vector-icons";
import {useRouter} from "expo-router";
import {Pressable, ScrollView, StyleSheet, Text, View} from "react-native";
import {useSafeAreaInsets} from "react-native-safe-area-context";

const links=[
  ["Saved papers","documents-outline","/production-history","#DDE6FF","#364AB0"],
  ["Recipes","book-outline","/recipe-manager","#D9F6EF","#007363"],
  ["Products","pricetags-outline","/(tabs)/learning","#FFE8D1","#9B4713"],
  ["Test barcode","barcode-outline","/barcode-tester","#EDE3FF","#6737AC"]
] as const;

export function PulseDesk({version}:{version:string}){
  const router=useRouter();
  const insets=useSafeAreaInsets();
  return <ScrollView style={{flex:1,backgroundColor:"#EFF4F9"}} contentContainerStyle={{padding:18,paddingTop:insets.top+18,paddingBottom:32}}>
    <View style={s.header}>
      <View style={{flex:1}}>
        <Text style={s.brand}>ALHELLI  /  MEAT</Text>
        <Text style={s.headline}>Workspace</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={()=>router.navigate("/(tabs)/settings")} style={s.gear}>
        <Ionicons name="settings-outline" size={23} color="#10213C"/>
      </Pressable>
    </View>
    <Pressable accessibilityRole="button" onPress={()=>router.navigate("/(tabs)/production")} style={({pressed})=>[s.hero,pressed&&s.down]}>
      <View pointerEvents="none" style={s.orbit}/>
      <View pointerEvents="none" style={[s.orbit,{right:-102,top:-85,borderColor:"#4748C9"}]}/>
      <View style={s.header}>
        <Ionicons name="scan-outline" size={38} color="#8BF4D8"/>
        <Text style={s.date}>{new Date().toLocaleDateString("en-GB",{weekday:"short",day:"numeric",month:"short"})}</Text>
      </View>
      <Text style={s.heroTitle}>Production</Text>
      <View style={s.cta}><Text style={s.ctaText}>Open batch</Text><Ionicons name="arrow-forward" size={19} color="#10213C"/></View>
    </Pressable>
    <Pressable accessibilityRole="button" onPress={()=>router.navigate("/(tabs)/orders" as any)} style={({pressed})=>[s.orderHero,pressed&&s.down]}>
      <View style={[s.icon,{backgroundColor:"#D9F6EF"}]}><Ionicons name="clipboard-outline" size={25} color="#007363"/></View>
      <View style={{flex:1}}><Text style={s.tileTitle}>Daily meat order</Text><Text style={s.orderDetail}>Seef Arad · WhatsApp</Text></View>
      <Ionicons name="chevron-forward" color="#475E76" size={21}/>
    </Pressable>
    <Text style={s.label}>Quick access</Text>
    <View style={s.grid}>{links.map(([title,icon,route,bg,fg])=>
      <Pressable key={route} accessibilityRole="button" onPress={()=>router.navigate(route as any)} style={({pressed})=>[s.tile,pressed&&s.down]}>
        <View style={s.header}><View style={[s.icon,{backgroundColor:bg}]}><Ionicons name={icon} size={23} color={fg}/></View>
        <Ionicons name="arrow-forward" size={16} color="#475E76"/></View>
        <Text style={s.tileTitle}>{title}</Text>
      </Pressable>)}</View>
    <Text selectable style={s.build}>{version}</Text>
  </ScrollView>;
}

const s=StyleSheet.create({
 header:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8},
 brand:{color:"#3844BB",fontWeight:"900",letterSpacing:2,fontSize:10},
 headline:{fontSize:29,letterSpacing:-1,fontWeight:"800",color:"#10213C",marginTop:4},
 gear:{width:48,height:48,alignItems:"center",justifyContent:"center",backgroundColor:"white",borderRadius:17},
 hero:{padding:17,backgroundColor:"#142453",borderRadius:26,overflow:"hidden",marginTop:14},
 orbit:{position:"absolute",height:245,width:245,borderWidth:32,borderRadius:130,borderColor:"#263977",right:-81,top:-69},
 date:{color:"white",fontWeight:"700",fontSize:13,backgroundColor:"#142453",borderRadius:20,paddingHorizontal:12,paddingVertical:6},
 heroTitle:{color:"white",fontWeight:"800",fontSize:27,marginTop:14,letterSpacing:-0.6},
 cta:{backgroundColor:"#8BF4D8",borderRadius:15,paddingHorizontal:16,minHeight:49,marginTop:15,alignItems:"center",justifyContent:"space-between",flexDirection:"row"},
 ctaText:{fontSize:15,color:"#10213C",fontWeight:"800"},
 orderHero:{marginTop:12,padding:14,borderRadius:16,backgroundColor:"white",flexDirection:"row",alignItems:"center",gap:10},
 orderDetail:{color:"#475E76",fontSize:12,marginTop:3},
 label:{fontWeight:"800",fontSize:18,color:"#10213C",marginTop:16,marginBottom:12},
 grid:{flexDirection:"row",gap:12,flexWrap:"wrap"},
 tile:{flexBasis:"45%",flexGrow:1,backgroundColor:"white",borderRadius:16,padding:13,gap:10},
 tileTitle:{fontWeight:"700",color:"#10213C",fontSize:15},
 icon:{width:43,height:43,borderRadius:14,alignItems:"center",justifyContent:"center"},
 down:{opacity:0.78},
 build:{color:"#475E76",fontSize:12,textAlign:"center",marginTop:22}
});
