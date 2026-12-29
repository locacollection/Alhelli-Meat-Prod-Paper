import {ShiftHome} from "../../components/ShiftDesk";
import {PulseDesk} from "../../components/PulseDesk";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Updates from "expo-updates";
import {useAppearance,screenStyles} from "../../providers/appearance";
import { AlhelliSeal } from "../../components/AlhelliSeal";

const appCommit = process.env.EXPO_PUBLIC_GIT_COMMIT?.slice(0, 7) ?? "LOCAL BUILD";
const releaseSource = appCommit === "LOCAL BUILD" ? "LOCAL APP BUILD"
  : Updates.isEnabled && !Updates.isEmbeddedLaunch ? "PRODUCTION UPDATE LIVE" : "APK BUILD";

export default function HomeScreen() {
  const {mode,colors,pulse}=useAppearance();
  const styles=getStyles(mode);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const open = (route: string) => router.push(route as any);
  
  if(mode==="shift")return <ShiftHome/>;
  if(pulse) return <PulseDesk/>;
  return (
    <ScrollView style={[styles.page, {marginTop:insets.top}]} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.topLine}>
        <View style={styles.masthead}>
          <AlhelliSeal size="large" />
          <View style={styles.brandCopy}>
            <Text style={styles.brandOverline}>ALHELLI SUPERMARKET</Text>
            <Text style={styles.brandName}>Meat operations</Text>
          </View>
        </View>
        <Pressable onPress={() => open("/(tabs)/settings")} style={styles.settingsButton} accessibilityRole="button" accessibilityLabel="Open settings">
          <Ionicons name="settings-outline" size={19} color={colors.ink}/>
        </Pressable>
      </View>
      <View style={styles.mastheadRule}><View style={styles.ruleRed}/><View style={styles.ruleDark}/></View>

      <Pressable onPress={() => open("/(tabs)/production")} style={({pressed})=>[styles.productionEntry,pressed&&styles.pressed]}>
        <Ionicons name="scan-outline" size={26} color="#fff"/>
        <View style={styles.entryCopy}>
          <Text style={styles.entryTitle}>Production</Text>
        </View>
        <Ionicons name="arrow-forward" size={21} color="#FFF8ED"/>
      </Pressable>

      <Pressable onPress={() => open("/analytics")} style={({pressed})=>[styles.moduleRow,pressed&&styles.pressed]}>
        <View style={styles.moduleIcon}><Ionicons name="stats-chart-outline" size={20} color={colors.green}/></View>
        <View style={styles.moduleCopy}><Text style={styles.moduleTitle}>Analytics</Text></View>
        <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
      </Pressable>
      <Pressable onPress={() => open("/(tabs)/orders")} style={({pressed})=>[styles.moduleRow,pressed&&styles.pressed]}>
        <View style={styles.moduleIcon}><Ionicons name="clipboard-outline" size={20} color={colors.green}/></View>
        <View style={styles.moduleCopy}><Text style={styles.moduleTitle}>Daily meat order</Text></View>
        <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
      </Pressable>
      <Pressable onPress={() => open("/(tabs)/learning")} style={({pressed})=>[styles.moduleRow,pressed&&styles.pressed]}>
        <View style={styles.moduleIcon}><Ionicons name="pricetag-outline" size={20} color={colors.green}/></View>
        <View style={styles.moduleCopy}><Text style={styles.moduleTitle}>Products</Text></View>
        <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
      </Pressable>
      <Pressable onPress={() => open("/(tabs)/tools")} style={({pressed})=>[styles.moduleRow,pressed&&styles.pressed]}>
        <View style={styles.moduleIcon}><Ionicons name="library-outline" size={20} color={colors.green}/></View>
        <View style={styles.moduleCopy}><Text style={styles.moduleTitle}>Records</Text></View>
        <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
      </Pressable>
      <Pressable onPress={() => open("/recipe-manager")} style={({pressed})=>[styles.moduleRow,pressed&&styles.pressed]}>
        <View style={styles.moduleIcon}><Ionicons name="book-outline" size={20} color={colors.green}/></View>
        <View style={styles.moduleCopy}><Text style={styles.moduleTitle}>Recipes</Text></View>
        <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
      </Pressable>

      <View style={styles.versionLine}>
        <View style={styles.versionDot}/>
        <View style={styles.versionCopy}>
          <Text style={styles.versionTitle}>{releaseSource}</Text>
          <Text style={styles.versionHash}>{appCommit} · {Updates.runtimeVersion ?? "Local"}</Text>
        </View>
      </View>
    </ScrollView>
  );
}

const getStyles=screenStyles(({colors,spacing,radius,type,pulse})=>StyleSheet.create({
  page:{flex:1,backgroundColor:colors.canvas},
  content:{paddingHorizontal:20,paddingTop:21,paddingBottom:30},
  topLine:{flexDirection:"row",alignItems:"center",gap:10},
  masthead:{flex:1,flexDirection:"row",alignItems:"center",gap:12,paddingBottom:14, ...(pulse ? {borderBottomWidth:0,paddingBottom:16} as const : {}) },
  brandCopy:{flex:1},
  brandOverline:{color:colors.muted,fontSize:8,fontWeight:"900",letterSpacing:1.6},
  brandName:{color:colors.ink,fontFamily:type.display,fontSize:22,fontWeight:"700",marginTop:3},
  settingsButton:{width:38,height:38,borderWidth:1,borderColor:colors.line,alignItems:"center",justifyContent:"center",marginBottom:12,backgroundColor:colors.surface},
  mastheadRule:{height:3,flexDirection:"row",marginBottom:25, ...(pulse ? {display:'none'} as const : {}) },
  ruleRed:{width:54,backgroundColor:colors.brand},
  ruleDark:{flex:1,backgroundColor:colors.ink},
  productionEntry:{borderRadius:12,minHeight:78,flexDirection:"row",alignItems:"center",gap:12,backgroundColor:colors.brand,padding:15,marginBottom:16},
  entryCopy:{flex:1},
  entryTitle:{color:"#FFFFFF",fontFamily:type.display,fontSize:21,fontWeight:"700"},
  moduleRow:{backgroundColor:colors.surface,marginBottom:10,paddingHorizontal:14,borderRadius:10,flexDirection:"row",alignItems:"center",gap:10,minHeight:62,borderBottomWidth:1,borderBottomColor:colors.line,paddingVertical:10},
  moduleIcon:{width:31,height:34,borderWidth:1,borderColor:colors.line,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center"},
  moduleCopy:{flex:1},
  moduleTitle:{color:colors.ink,fontSize:15,fontWeight:"700"},
  versionLine:{marginTop:14,flexDirection:"row",alignItems:"center",borderTopWidth:1,borderTopColor:colors.line,paddingTop:11,gap:9},
  versionDot:{width:7,height:7,backgroundColor:colors.green},
  versionCopy:{flex:1},
  versionTitle:{color:colors.green,fontSize:8,fontWeight:"900",letterSpacing:1},
  versionHash:{color:colors.muted,fontSize:8,fontFamily:type.mono,marginTop:3},
  pressed:{opacity:0.72}
}));
