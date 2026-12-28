import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Updates from "expo-updates";
import { colors, spacing, type } from "../../theme";
import { AlhelliSeal } from "../../components/AlhelliSeal";

const appCommit = process.env.EXPO_PUBLIC_GIT_COMMIT?.slice(0, 7) ?? "LOCAL BUILD";
const releaseSource = appCommit === "LOCAL BUILD" ? "LOCAL APP BUILD"
  : Updates.isEnabled && !Updates.isEmbeddedLaunch ? "PRODUCTION UPDATE LIVE" : "APK BUILD";

export default function HomeScreen() {
  const router = useRouter();
  const open = (route: string) => router.push(route as any);
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.topLine}>
        <View style={styles.masthead}>
          <AlhelliSeal size="large" />
          <View style={styles.brandCopy}>
            <Text style={styles.brandOverline}>ALHELLI SUPERMARKET</Text>
            <Text style={styles.brandName}>Meat operations</Text>
            <Text style={styles.brandCaption}>PRODUCTION OFFICE  /  BAHRAIN</Text>
          </View>
        </View>
        <Pressable onPress={() => open("/(tabs)/settings")} style={styles.settingsButton} accessibilityRole="button" accessibilityLabel="Open settings">
          <Ionicons name="settings-outline" size={19} color={colors.ink}/>
        </Pressable>
      </View>
      <View style={styles.mastheadRule}><View style={styles.ruleRed}/><View style={styles.ruleDark}/></View>

      <View style={styles.welcome}>
        <Text style={styles.dateLine}>OPERATIONS DESK  /  MAIN MENU</Text>
        <Text style={styles.headline}>What are we working on?</Text>
        <Text style={styles.introText}>Choose a department. Each workspace has its own steps and records.</Text>
      </View>

      <Pressable onPress={() => open("/(tabs)/production")} style={({pressed})=>[styles.productionEntry,pressed&&styles.pressed]}>
        <View style={styles.entryNumber}><Text style={styles.entryNumberText}>01</Text></View>
        <View style={styles.entryCopy}>
          <Text style={styles.entryKicker}>DAILY WORK  /  MAIN WORKSPACE</Text>
          <Text style={styles.entryTitle}>Production</Text>
          <Text style={styles.entryText}>Start a batch, scan labels, verify weights and prepare the production paper.</Text>
        </View>
        <Ionicons name="arrow-forward" size={21} color="#FFF8ED"/>
      </Pressable>

      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Department registers</Text>
        <Text style={styles.sectionMeta}>REFERENCE WORK</Text>
      </View>
      <Pressable onPress={() => open("/(tabs)/learning")} style={({pressed})=>[styles.moduleRow,pressed&&styles.pressed]}>
        <View style={styles.moduleIndex}><Text style={styles.moduleIndexText}>02</Text></View>
        <View style={styles.moduleIcon}><Ionicons name="pricetag-outline" size={20} color={colors.green}/></View>
        <View style={styles.moduleCopy}><Text style={styles.moduleTitle}>Product register</Text><Text style={styles.moduleDescription}>Barcode profiles, price versions and label training</Text></View>
        <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
      </Pressable>
      <Pressable onPress={() => open("/(tabs)/tools")} style={({pressed})=>[styles.moduleRow,pressed&&styles.pressed]}>
        <View style={styles.moduleIndex}><Text style={styles.moduleIndexText}>03</Text></View>
        <View style={styles.moduleIcon}><Ionicons name="library-outline" size={20} color={colors.green}/></View>
        <View style={styles.moduleCopy}><Text style={styles.moduleTitle}>Records & utilities</Text><Text style={styles.moduleDescription}>Saved papers, recipe book, barcode checks and catalogue</Text></View>
        <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
      </Pressable>
      <Pressable onPress={() => open("/recipe-manager")} style={({pressed})=>[styles.moduleRow,pressed&&styles.pressed]}>
        <View style={styles.moduleIndex}><Text style={styles.moduleIndexText}>04</Text></View>
        <View style={styles.moduleIcon}><Ionicons name="book-outline" size={20} color={colors.green}/></View>
        <View style={styles.moduleCopy}><Text style={styles.moduleTitle}>Recipe setup</Text><Text style={styles.moduleDescription}>Configure input products and finished-product combinations</Text></View>
        <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
      </Pressable>

      <View style={styles.note}>
        <View style={styles.noteRule}/>
        <Text style={styles.noteTitle}>One record from intake to finished product.</Text>
        <Text style={styles.noteText}>Production calculations, barcode verification and saved product profiles continue to use the existing verified data.</Text>
      </View>

      <View style={styles.versionLine}>
        <View style={styles.versionDot}/>
        <View style={styles.versionCopy}>
          <Text style={styles.versionTitle}>{releaseSource}</Text>
          <Text style={styles.versionHash}>COMMIT  {appCommit}</Text>
          <Text style={styles.versionHash}>RUNTIME  {Updates.runtimeVersion ?? "NONE"} · {Updates.channel ?? "NO CHANNEL"}</Text>
        </View>
        <Text style={styles.versionLabel}>ANDROID</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page:{flex:1,backgroundColor:colors.canvas},
  content:{paddingHorizontal:20,paddingTop:21,paddingBottom:30},
  topLine:{flexDirection:"row",alignItems:"center",gap:10},
  masthead:{flex:1,flexDirection:"row",alignItems:"center",gap:12,paddingBottom:14},
  brandCopy:{flex:1},
  brandOverline:{color:colors.muted,fontSize:8,fontWeight:"900",letterSpacing:1.6},
  brandName:{color:colors.ink,fontFamily:type.display,fontSize:22,fontWeight:"700",marginTop:3},
  brandCaption:{color:colors.brand,fontSize:8,fontWeight:"900",letterSpacing:1.1,marginTop:3},
  settingsButton:{width:38,height:38,borderWidth:1,borderColor:colors.line,alignItems:"center",justifyContent:"center",marginBottom:12,backgroundColor:colors.surface},
  mastheadRule:{height:3,flexDirection:"row",marginBottom:25},
  ruleRed:{width:54,backgroundColor:colors.brand},
  ruleDark:{flex:1,backgroundColor:colors.ink},
  welcome:{marginBottom:20},
  dateLine:{color:colors.green,fontSize:8,fontWeight:"900",letterSpacing:1.4,marginBottom:8},
  headline:{color:colors.ink,fontFamily:type.display,fontSize:28,lineHeight:34,fontWeight:"700"},
  introText:{color:colors.muted,fontSize:12,lineHeight:18,marginTop:7,maxWidth:310},
  productionEntry:{flexDirection:"row",alignItems:"center",gap:12,backgroundColor:colors.brand,padding:15,marginBottom:26,borderLeftWidth:5,borderLeftColor:colors.ink,minHeight:112},
  entryNumber:{width:39,height:48,borderWidth:1,borderColor:"#D9B8A9",alignItems:"center",justifyContent:"center"},
  entryNumberText:{color:"#FFF8ED",fontFamily:type.display,fontSize:17,fontWeight:"700"},
  entryCopy:{flex:1},
  entryKicker:{color:"#F0D8C8",fontSize:7,fontWeight:"900",letterSpacing:1.1,marginBottom:4},
  entryTitle:{color:"#FFFFFF",fontFamily:type.display,fontSize:21,fontWeight:"700"},
  entryText:{color:"#F0E1D8",fontSize:10,lineHeight:15,marginTop:4},
  sectionHeading:{flexDirection:"row",alignItems:"baseline",justifyContent:"space-between",borderBottomWidth:1,borderBottomColor:colors.ink,paddingBottom:8,marginBottom:2},
  sectionTitle:{color:colors.ink,fontFamily:type.display,fontSize:18,fontWeight:"700"},
  sectionMeta:{color:colors.muted,fontSize:7,fontWeight:"900",letterSpacing:1.1},
  moduleRow:{flexDirection:"row",alignItems:"center",gap:10,minHeight:72,borderBottomWidth:1,borderBottomColor:colors.line,paddingVertical:10},
  moduleIndex:{width:22},
  moduleIndexText:{color:colors.brand,fontFamily:type.display,fontSize:15},
  moduleIcon:{width:31,height:34,borderWidth:1,borderColor:colors.line,backgroundColor:colors.surface,alignItems:"center",justifyContent:"center"},
  moduleCopy:{flex:1},
  moduleTitle:{color:colors.ink,fontSize:12,fontWeight:"900"},
  moduleDescription:{color:colors.muted,fontSize:9,lineHeight:14,marginTop:3},
  note:{marginTop:25,marginBottom:18},
  noteRule:{width:32,height:2,backgroundColor:colors.brand,marginBottom:9},
  noteTitle:{color:colors.ink,fontFamily:type.display,fontSize:16,fontWeight:"700"},
  noteText:{color:colors.muted,fontSize:10,lineHeight:16,marginTop:5},
  versionLine:{flexDirection:"row",alignItems:"center",borderTopWidth:1,borderTopColor:colors.line,paddingTop:11,gap:9},
  versionDot:{width:7,height:7,backgroundColor:colors.green},
  versionCopy:{flex:1},
  versionTitle:{color:colors.green,fontSize:8,fontWeight:"900",letterSpacing:1},
  versionHash:{color:colors.muted,fontSize:8,fontFamily:type.mono,marginTop:3},
  versionLabel:{color:colors.muted,fontSize:7,fontWeight:"900",letterSpacing:1},
  pressed:{opacity:0.65,backgroundColor:colors.greenSoft}
});
