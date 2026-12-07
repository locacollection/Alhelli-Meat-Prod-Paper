import { ScrollView,StyleSheet,Text,View,Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors,spacing,type } from "../../theme";
import { AlhelliSeal } from "../../components/AlhelliSeal";
const otaCommit=process.env.EXPO_PUBLIC_GIT_COMMIT?.slice(0,7)??"LOCAL BUILD";
export default function HomeScreen(){
const router=useRouter();
return <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
<View style={styles.masthead}><AlhelliSeal size="large"/><View style={styles.brandCopy}><Text style={styles.brandOverline}>ALHELLI SUPERMARKET</Text><Text style={styles.brandName}>THE MEAT ROOM</Text><Text style={styles.brandCaption}>PRODUCTION & STOCK RECORDS</Text></View></View>
<View style={styles.mastheadRule}><View style={styles.ruleRed}/><View style={styles.ruleDark}/></View>
<View style={styles.intro}><Text style={styles.dateLine}>DAILY OPERATIONS  /  WORKING DESK</Text><Text style={styles.headline}>Good work starts{"\n"}with a clear record.</Text><Text style={styles.introText}>Production papers, product labels and verified barcode records, together in one place.</Text></View>
<Pressable onPress={()=>router.push("/(tabs)/production" as any)} style={({pressed})=>[styles.productionEntry,pressed&&styles.pressed]}>
<View style={styles.entryStamp}><Ionicons name="clipboard-outline" size={24} color={colors.surface}/></View><View style={styles.entryCopy}><Text style={styles.entryKicker}>01  /  DAILY PRODUCTION</Text><Text style={styles.entryTitle}>Open production book</Text><Text style={styles.entryText}>Choose a recipe, scan labels and prepare the paper.</Text></View><Ionicons name="arrow-forward" size={20} color={colors.brand}/>
</Pressable>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Other work</Text><Text style={styles.sectionNote}>REFERENCE DESK</Text></View>
<Pressable onPress={()=>router.push("/(tabs)/learning" as any)} style={({pressed})=>[styles.menuRow,pressed&&styles.pressed]}><Text style={styles.rowNumber}>02</Text><View style={styles.rowIcon}><Ionicons name="barcode-outline" size={19} color={colors.green}/></View><View style={styles.rowCopy}><Text style={styles.rowTitle}>Barcode learning</Text><Text style={styles.rowSub}>Products, price versions and saved label samples</Text></View><Ionicons name="chevron-forward" size={17} color={colors.muted}/></Pressable>
<Pressable onPress={()=>router.push("/(tabs)/tools" as any)} style={({pressed})=>[styles.menuRow,pressed&&styles.pressed]}><Text style={styles.rowNumber}>03</Text><View style={styles.rowIcon}><Ionicons name="book-outline" size={19} color={colors.green}/></View><View style={styles.rowCopy}><Text style={styles.rowTitle}>Records and tools</Text><Text style={styles.rowSub}>History, barcode checks, catalog and recipes</Text></View><Ionicons name="chevron-forward" size={17} color={colors.muted}/></Pressable>
<View style={styles.bottomNote}><View style={styles.noteRule}/><Text style={styles.noteTitle}>A proper record of every batch.</Text><Text style={styles.noteText}>Your existing recipes, verified profiles and production history stay connected.</Text></View>
<View style={styles.versionLine}><View style={styles.versionDot}/><View style={styles.versionCopy}><Text style={styles.versionTitle}>{otaCommit==="LOCAL BUILD"?"LOCAL APP BUILD":"PRODUCTION UPDATE LIVE"}</Text><Text style={styles.versionHash}>COMMIT  {otaCommit}</Text></View><Text style={styles.versionLabel}>ANDROID</Text></View>
</ScrollView>;
}
const styles=StyleSheet.create({
page:{flex:1,backgroundColor:colors.canvas},content:{paddingHorizontal:21,paddingTop:22,paddingBottom:30},
masthead:{flexDirection:"row",alignItems:"center",gap:13,paddingBottom:17},brandCopy:{flex:1},brandOverline:{color:colors.muted,fontSize:9,fontWeight:"800",letterSpacing:1.7},
brandName:{color:colors.ink,fontFamily:type.display,fontSize:20,fontWeight:"700",letterSpacing:0.3,marginTop:2},brandCaption:{color:colors.brand,fontSize:8,fontWeight:"800",letterSpacing:1.2,marginTop:3},
mastheadRule:{height:3,flexDirection:"row",marginBottom:30},ruleRed:{width:58,backgroundColor:colors.brand},ruleDark:{flex:1,backgroundColor:colors.ink},
intro:{marginBottom:24},dateLine:{color:colors.green,fontSize:9,fontWeight:"800",letterSpacing:1.3,marginBottom:11},headline:{color:colors.ink,fontFamily:type.display,fontSize:32,lineHeight:37,fontWeight:"700"},
introText:{color:colors.muted,fontSize:13,lineHeight:20,marginTop:10,maxWidth:310},
productionEntry:{flexDirection:"row",alignItems:"center",gap:13,backgroundColor:colors.brand,padding:15,marginBottom:28,borderLeftWidth:5,borderLeftColor:colors.ink},
entryStamp:{width:43,height:43,borderWidth:1,borderColor:"#E6C9B9",alignItems:"center",justifyContent:"center"},entryCopy:{flex:1},
entryKicker:{color:"#F0D8C8",fontSize:8,fontWeight:"800",letterSpacing:1.1,marginBottom:5},entryTitle:{color:"#FFFFFF",fontFamily:type.display,fontSize:17,fontWeight:"700"},
entryText:{color:"#F0E1D8",fontSize:10,lineHeight:15,marginTop:4},sectionHead:{flexDirection:"row",alignItems:"baseline",justifyContent:"space-between",borderBottomWidth:1,borderBottomColor:colors.ink,paddingBottom:8,marginBottom:4},
sectionTitle:{color:colors.ink,fontFamily:type.display,fontSize:19,fontWeight:"700"},sectionNote:{color:colors.muted,fontSize:8,fontWeight:"800",letterSpacing:1.1},
menuRow:{flexDirection:"row",alignItems:"center",gap:11,minHeight:72,borderBottomWidth:1,borderBottomColor:colors.line,paddingVertical:10},rowNumber:{color:colors.brand,fontFamily:type.display,fontSize:16,width:22},
rowIcon:{width:30,alignItems:"center"},rowCopy:{flex:1},rowTitle:{color:colors.ink,fontSize:13,fontWeight:"800"},rowSub:{color:colors.muted,fontSize:10,lineHeight:15,marginTop:4},
bottomNote:{marginTop:28,marginBottom:20},noteRule:{width:34,height:2,backgroundColor:colors.brand,marginBottom:10},noteTitle:{color:colors.ink,fontFamily:type.display,fontSize:17,fontWeight:"700"},
noteText:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:5},versionLine:{flexDirection:"row",alignItems:"center",borderTopWidth:1,borderTopColor:colors.line,paddingTop:12,gap:9},
versionDot:{width:7,height:7,backgroundColor:colors.green},versionCopy:{flex:1},versionTitle:{color:colors.green,fontSize:9,fontWeight:"900",letterSpacing:1},versionHash:{color:colors.muted,fontSize:9,fontFamily:type.mono,marginTop:3},
versionLabel:{color:colors.muted,fontSize:8,fontWeight:"800",letterSpacing:1},pressed:{opacity:0.68}
});