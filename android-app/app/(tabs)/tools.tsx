import {ShiftLibrary} from "../../components/ShiftDesk";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {ScrollView,StyleSheet,Text,View,Pressable} from "react-native";
import {useRouter} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {useAppearance,screenStyles} from "../../providers/appearance";
import {AlhelliSeal} from "../../components/AlhelliSeal";
const groups=[
{title:"Reports",items:[{title:"Analytics",icon:"stats-chart-outline",route:"/analytics"}]},
{title:"Production records",items:[{title:"Production history",icon:"time-outline",route:"/production-history"}]},
{title:"Barcode utilities",items:[{title:"Barcode tester",icon:"scan-outline",route:"/barcode-tester"},{title:"Barcode catalog",icon:"barcode-outline",route:"/barcode-catalog"}]},
{title:"Recipe setup",items:[{title:"Recipe manager",icon:"book-outline",route:"/recipe-manager"}]}
] as const;
export default function ToolsScreen(){
  const {mode,colors,pulse}=useAppearance();
  const styles=getStyles(mode);
  const insets = useSafeAreaInsets();
const router=useRouter();
  if(mode==="shift")return <ShiftLibrary/>;
return <ScrollView style={[styles.page, {marginTop:insets.top}]} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
<View style={styles.masthead}><AlhelliSeal/><View style={styles.mastCopy}><Text style={styles.kicker}>ALHELLI</Text><Text style={styles.title}>{pulse?"Tools":"Records"}</Text></View></View>
{pulse && <Pressable onPress={()=>router.navigate("/(tabs)/settings")} style={styles.item}>
<Ionicons name="settings-outline" size={22} color={colors.brand}/><Text style={[styles.itemTitle,styles.copy]}>Settings</Text><Ionicons name="chevron-forward" size={17} color={colors.muted}/>
</Pressable>}
{groups.map(group=><View key={group.title} style={styles.group}><View style={styles.groupHead}><Text style={styles.groupTitle}>{group.title}</Text><View style={styles.groupRule}/></View>
{group.items.map(item=>{return <Pressable key={item.route} onPress={()=>router.push(item.route as any)} style={({pressed})=>[styles.item,pressed&&styles.pressed]}>
<View style={styles.itemIcon}><Ionicons name={item.icon as any} size={19} color={colors.green}/></View><View style={styles.copy}><Text style={styles.itemTitle}>{item.title}</Text></View><Ionicons name="arrow-forward" size={17} color={colors.brand}/>
</Pressable>;})}</View>)}
</ScrollView>;
}
const getStyles=screenStyles(({colors,spacing,radius,type,pulse})=>StyleSheet.create({page:{flex:1,backgroundColor:colors.canvas},content:{paddingHorizontal:spacing.lg,paddingTop:22,paddingBottom:34},
masthead:{flexDirection:"row",alignItems:"center",gap:12,paddingBottom:17,borderBottomWidth:2,borderBottomColor:colors.ink, ...(pulse ? {borderBottomWidth:0,paddingBottom:16} as const : {}) },mastCopy:{flex:1},
kicker:{color:colors.brand,fontSize:11,fontWeight:"900",letterSpacing:1.2, ...(pulse ? {fontSize:11,letterSpacing:1.6} as const : {}) },title:{color:colors.ink,fontFamily:type.display,fontSize:27,fontWeight:"700",marginTop:3, ...(pulse ? {fontWeight:'800',letterSpacing:-0.7,fontSize:25,lineHeight:31} as const : {}) },
description:{color:colors.muted,fontSize:12,lineHeight:19,marginTop:13,marginBottom:27},group:{marginBottom:16},groupHead:{flexDirection:"row",alignItems:"center",gap:10,marginBottom:4, ...(pulse ? {marginBottom:10} as const : {}) },
groupTitle:{color:colors.ink,fontFamily:type.display,fontSize:16,fontWeight:"700"},groupRule:{flex:1,height:1,backgroundColor:colors.line, ...(pulse ? {display:'none'} as const : {}) },
item:{flexDirection:"row",alignItems:"center",gap:11,minHeight:58,borderBottomWidth:1,borderBottomColor:colors.line,paddingVertical:10, ...(pulse ? {borderRadius:14,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line,paddingHorizontal:14,marginBottom:8,minHeight:60} as const : {}) },
number:{width:23,color:colors.brand,fontFamily:type.display,fontSize:14},itemIcon:{width:27,alignItems:"center", ...(pulse ? {backgroundColor:colors.blueSoft,width:42,height:42,borderRadius:14,alignItems:'center',justifyContent:'center'} as const : {}) },copy:{flex:1},
itemTitle:{color:colors.ink,fontSize:13,fontWeight:"800", ...(pulse ? {fontSize:15} as const : {}) },itemSub:{color:colors.muted,fontSize:11,lineHeight:15,marginTop:3},
footer:{color:colors.muted,fontSize:11,fontWeight:"800",letterSpacing:1,marginTop:14,textAlign:"center"},pressed:{opacity:0.65,backgroundColor:colors.greenSoft}
}));
