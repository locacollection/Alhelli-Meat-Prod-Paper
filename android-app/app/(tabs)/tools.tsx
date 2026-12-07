import {ScrollView,StyleSheet,Text,View,Pressable} from "react-native";
import {useRouter} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {colors,spacing,type} from "../../theme";
import {AlhelliSeal} from "../../components/AlhelliSeal";
const groups=[
{title:"Production records",items:[{title:"Production history",subtitle:"Saved papers, yield, wastage and label details",icon:"time-outline",route:"/production-history"}]},
{title:"Barcode utilities",items:[{title:"Barcode tester",subtitle:"Scan or enter an EAN-13 and inspect its values",icon:"scan-outline",route:"/barcode-tester"},{title:"Barcode catalog",subtitle:"Find a barcode for a product and weight",icon:"barcode-outline",route:"/barcode-catalog"}]},
{title:"Recipe setup",items:[{title:"Recipe manager",subtitle:"Configure input products and finished products",icon:"book-outline",route:"/recipe-manager"}]}
] as const;
export default function ToolsScreen(){
const router=useRouter();let rowNo=1;
return <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
<View style={styles.masthead}><AlhelliSeal/><View style={styles.mastCopy}><Text style={styles.kicker}>ALHELLI  /  REFERENCE DESK</Text><Text style={styles.title}>Books & tools</Text></View></View>
<Text style={styles.description}>The records and small utilities used around the production room.</Text>
{groups.map(group=><View key={group.title} style={styles.group}><View style={styles.groupHead}><Text style={styles.groupTitle}>{group.title}</Text><View style={styles.groupRule}/></View>
{group.items.map(item=>{const number=String(rowNo++).padStart(2,"0");return <Pressable key={item.route} onPress={()=>router.push(item.route as any)} style={({pressed})=>[styles.item,pressed&&styles.pressed]}>
<Text style={styles.number}>{number}</Text><View style={styles.itemIcon}><Ionicons name={item.icon as any} size={19} color={colors.green}/></View><View style={styles.copy}><Text style={styles.itemTitle}>{item.title}</Text><Text style={styles.itemSub}>{item.subtitle}</Text></View><Ionicons name="arrow-up-right" size={17} color={colors.brand}/>
</Pressable>;})}</View>)}
<Text style={styles.footer}>ALHELLI MEAT OPERATIONS  ·  REFERENCE EDITION</Text>
</ScrollView>;
}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:colors.canvas},content:{paddingHorizontal:spacing.lg,paddingTop:22,paddingBottom:34},
masthead:{flexDirection:"row",alignItems:"center",gap:12,paddingBottom:17,borderBottomWidth:2,borderBottomColor:colors.ink},mastCopy:{flex:1},
kicker:{color:colors.brand,fontSize:8,fontWeight:"900",letterSpacing:1.2},title:{color:colors.ink,fontFamily:type.display,fontSize:27,fontWeight:"700",marginTop:3},
description:{color:colors.muted,fontSize:12,lineHeight:19,marginTop:13,marginBottom:27},group:{marginBottom:24},groupHead:{flexDirection:"row",alignItems:"center",gap:10,marginBottom:4},
groupTitle:{color:colors.ink,fontFamily:type.display,fontSize:16,fontWeight:"700"},groupRule:{flex:1,height:1,backgroundColor:colors.line},
item:{flexDirection:"row",alignItems:"center",gap:11,minHeight:70,borderBottomWidth:1,borderBottomColor:colors.line,paddingVertical:10},
number:{width:23,color:colors.brand,fontFamily:type.display,fontSize:14},itemIcon:{width:27,alignItems:"center"},copy:{flex:1},
itemTitle:{color:colors.ink,fontSize:13,fontWeight:"800"},itemSub:{color:colors.muted,fontSize:10,lineHeight:15,marginTop:3},
footer:{color:colors.muted,fontSize:8,fontWeight:"800",letterSpacing:1,marginTop:14,textAlign:"center"},pressed:{opacity:0.65,backgroundColor:colors.greenSoft}
});