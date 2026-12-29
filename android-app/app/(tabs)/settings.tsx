import {useSafeAreaInsets} from "react-native-safe-area-context";
import * as Updates from "expo-updates";
import Constants from "expo-constants";
import {useState} from "react";
import {router} from "expo-router";
import {Alert,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {useAuth} from "../../providers/auth-provider";
import {useAppearance,screenStyles} from "../../providers/appearance";
import {AlhelliSeal} from "../../components/AlhelliSeal";
export default function SettingsScreen(){
  const {mode,colors,pulse,choose,busy:themeBusy}=useAppearance();
  const styles=getStyles(mode);
const{configured,loading,user,signOut}=useAuth();const[signingOut,setSigningOut]=useState(false);
async function handleSignOut(){setSigningOut(true);const result=await signOut();setSigningOut(false);if(result.error)Alert.alert("Could not sign out",result.error);}
const insets=useSafeAreaInsets();
return <ScrollView style={[styles.page,{marginTop:insets.top}]} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
<View style={styles.masthead}><AlhelliSeal/><View style={styles.mastCopy}><Text style={styles.kicker}>ALHELLI  /  PREFERENCES</Text><Text style={styles.title}>Settings</Text></View></View>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Appearance</Text></View>
{(["shift","pulse","classic"] as const).map(id=>{
  const selected=id===mode;
  const modern=id!=="classic",shift=id==="shift";
  return <Pressable key={id} accessibilityRole="radio" accessibilityState={{checked:selected}}
    disabled={themeBusy} onPress={()=>choose(id)}
    style={[styles.themeSheet,{borderRadius:pulse?18:3,marginBottom:10,borderWidth:2,borderColor:selected?colors.brand:colors.line}]}>
    <View style={styles.themeHeader}>
      <View style={{width:63,height:69,backgroundColor:shift?"#131B35":modern?"#F3F7F5":"#F0EBDD",padding:6,gap:4,borderRadius:modern?10:0}}>
        <View style={{width:34,height:4,backgroundColor:shift?"#3544D7":modern?"#073B39":"#292820"}}/>
        <View style={{height:modern?24:14,backgroundColor:shift?"#3544D7":modern?"#073B39":"#974C38",borderRadius:modern?6:1}}/>
        {[1,2].map(i=><View key={i} style={{flex:1,flexDirection:"row",gap:3}}>
          <View style={{flex:1,borderRadius:modern?3:0,backgroundColor:modern?"#E0F2EE":"#FBF8F0"}}/>
          {modern&&<View style={{flex:1,borderRadius:3,backgroundColor:shift?"#D5FC73":"#68E5C3"}}/>}
        </View>)}
      </View>
      <View style={styles.themeCopy}><Text style={[styles.themeName,{fontSize:16}]}>{shift?"Shift":modern?"Pulse":"Classic"}</Text>
        <Text style={[styles.themeMeta,{fontSize:11}]}>{shift?"GUIDED WORKFLOW":modern?"SCAN FIRST":"BUTCHER’S LEDGER"}</Text></View>
      <Ionicons name={selected?"radio-button-on":"radio-button-off"} color={selected?colors.brand:colors.muted} size={23}/>
    </View>
  </Pressable>;
})}
<Pressable style={{minHeight:46,alignItems:"center",justifyContent:"center",borderRadius:pulse?14:2,backgroundColor:colors.brand}} onPress={()=>router.navigate("/(tabs)")}>
<Text style={{color:"white",fontWeight:"700"}}>Done</Text></Pressable>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Temporary workspace</Text><Text style={styles.sectionNo}>02</Text></View>
<View style={styles.infoSheet}><View style={styles.connectionHead}><Ionicons name="images-outline" size={20} color={colors.brand}/><View style={styles.themeCopy}><Text style={styles.themeName}>Temporary Files</Text><Text style={styles.themeMeta}>PHOTOS, VIDEOS & DOCUMENTS FOR CHATGPT</Text></View></View><Text style={styles.themeDescription}>A separate temporary space for screenshots, videos, PDFs, ZIP archives and other files. Media is not attached to production papers or saved production records.</Text><Pressable style={styles.signOut} onPress={()=>router.push("/temporary-media")}><Ionicons name="cloud-upload-outline" size={17} color={colors.brand}/><Text style={[styles.signOutText,{color:colors.brand}]}>Open Temporary Files</Text></Pressable></View>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Connection</Text><Text style={styles.sectionNo}>03</Text></View>
<View style={styles.infoSheet}><View style={styles.connectionHead}><Ionicons name="cloud-outline" size={20} color={colors.green}/><View style={styles.themeCopy}><Text style={styles.themeName}>Cloud workspace</Text><Text style={styles.themeMeta}>SUPABASE CONNECTION</Text></View><View style={[styles.connectionState,!configured&&styles.connectionOff]}><View style={[styles.dot,!configured&&styles.dotOff]}/><Text style={[styles.connectionText,!configured&&styles.connectionTextOff]}>{configured?"Configured":"Not configured"}</Text></View></View>
<Text style={styles.themeDescription}>{configured?"Cloud access is configured on this device.":"The Supabase URL and publishable key are not configured in this app build."}</Text></View>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Account</Text><Text style={styles.sectionNo}>04</Text></View>
<View style={styles.infoSheet}>{loading?<Text style={styles.themeDescription}>Checking saved session…</Text>:user?<><Text style={styles.themeMeta}>SIGNED IN AS</Text><Text style={styles.account}>{user.email??"Signed-in account"}</Text>
<Pressable style={({pressed})=>[styles.signOut,pressed&&styles.pressed]} onPress={handleSignOut} disabled={signingOut}><Ionicons name="log-out-outline" size={17} color={colors.danger}/><Text style={styles.signOutText}>{signingOut?"Signing out…":"Sign out"}</Text></Pressable></>:<Text style={styles.themeDescription}>{configured?"No account is signed in on this device.":"Sign-in will be available when the workspace connection is configured."}</Text>}</View>
<Text style={styles.footer}>Alhelli Meat Production · {Constants.expoConfig?.version} · {Updates.isEnabled && !Updates.isEmbeddedLaunch?"OTA":"APK"} · {process.env.EXPO_PUBLIC_GIT_COMMIT?.slice(0,7)??"Local"}</Text>
</ScrollView>;
}
const getStyles=screenStyles(({colors,spacing,radius,type,pulse})=>StyleSheet.create({page:{flex:1,backgroundColor:colors.canvas},content:{paddingHorizontal:spacing.lg,paddingTop:22,paddingBottom:36},
masthead:{flexDirection:"row",alignItems:"center",gap:12,paddingBottom:17,borderBottomWidth:2,borderBottomColor:colors.ink, ...(pulse ? {borderBottomWidth:0,paddingBottom:16} as const : {}) },mastCopy:{flex:1},
kicker:{color:colors.brand,fontSize:11,fontWeight:"900",letterSpacing:1.2, ...(pulse ? {fontSize:11,letterSpacing:1.6} as const : {}) },title:{color:colors.ink,fontFamily:type.display,fontSize:27,fontWeight:"700",marginTop:3, ...(pulse ? {fontWeight:'800',letterSpacing:-0.7,fontSize:25,lineHeight:31} as const : {}) },
description:{color:colors.muted,fontSize:12,lineHeight:19,marginTop:13,marginBottom:25},
sectionHead:{flexDirection:"row",alignItems:"baseline",justifyContent:"space-between",borderBottomWidth:1,borderBottomColor:colors.line,paddingBottom:8,marginBottom:10,marginTop:19},
sectionTitle:{color:colors.ink,fontFamily:type.display,fontSize:17,fontWeight:"700"},sectionNo:{color:colors.brand,fontFamily:type.mono,fontSize:11},
themeSheet:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,padding:15},themeHeader:{flexDirection:"row",alignItems:"center",gap:10},
swatches:{flexDirection:"row",gap:3},swatch:{width:10,height:30,borderRadius:3,borderWidth:1,borderColor:colors.line},themeCopy:{flex:1},
themeName:{color:colors.ink,fontSize:13,fontWeight:"800"},themeMeta:{color:colors.muted,fontSize:11,fontWeight:"800",letterSpacing:1,marginTop:4},
active:{color:colors.green,fontSize:11,fontWeight:"900",letterSpacing:0.8},themeDescription:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:12},
savedRow:{flexDirection:"row",alignItems:"center",gap:7,borderTopWidth:1,borderTopColor:colors.line,marginTop:13,paddingTop:11},savedText:{color:colors.brand,fontSize:11,fontWeight:"700"},
infoSheet:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,padding:15, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },connectionHead:{flexDirection:"row",alignItems:"center",gap:10},
connectionState:{flexDirection:"row",alignItems:"center",gap:5,paddingHorizontal:8,paddingVertical:5,backgroundColor:colors.greenSoft, ...(pulse ? {borderRadius:12} as const : {}) },connectionOff:{backgroundColor:colors.amberSoft},
dot:{width:8,height:8,borderRadius:4,backgroundColor:colors.green},dotOff:{backgroundColor:colors.amber},connectionText:{color:colors.green,fontSize:11,fontWeight:"800"},connectionTextOff:{color:colors.amber},
account:{color:colors.ink,fontSize:13,fontWeight:"700",marginTop:7},signOut:{flexDirection:"row",alignItems:"center",gap:8,alignSelf:"flex-start",paddingVertical:10,paddingHorizontal:12,borderWidth:1,borderColor:colors.danger,marginTop:14},
signOutText:{color:colors.danger,fontSize:11,fontWeight:"800"},footer:{color:colors.muted,fontSize:11,fontWeight:"800",letterSpacing:1,marginTop:27,textAlign:"center"},pressed:{opacity:0.65}
}));
