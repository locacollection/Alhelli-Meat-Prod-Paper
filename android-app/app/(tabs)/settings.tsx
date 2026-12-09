import {useState} from "react";
import {router} from "expo-router";
import {Alert,Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {useAuth} from "../../providers/auth-provider";
import {colors,spacing,type} from "../../theme";
import {AlhelliSeal} from "../../components/AlhelliSeal";
export default function SettingsScreen(){
const{configured,loading,user,signOut}=useAuth();const[signingOut,setSigningOut]=useState(false);
async function handleSignOut(){setSigningOut(true);const result=await signOut();setSigningOut(false);if(result.error)Alert.alert("Could not sign out",result.error);}
return <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
<View style={styles.masthead}><AlhelliSeal/><View style={styles.mastCopy}><Text style={styles.kicker}>ALHELLI  /  PREFERENCES</Text><Text style={styles.title}>The back office</Text></View></View>
<Text style={styles.description}>Account, connection and appearance information for this device.</Text>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Appearance</Text><Text style={styles.sectionNo}>01</Text></View>
<View style={styles.themeSheet}><View style={styles.themeHeader}><View style={styles.swatches}><View style={[styles.swatch,{backgroundColor:"#F0EBDD"}]}/><View style={[styles.swatch,{backgroundColor:"#292820"}]}/><View style={[styles.swatch,{backgroundColor:"#974C38"}]}/><View style={[styles.swatch,{backgroundColor:"#626A4D"}]}/></View>
<View style={styles.themeCopy}><Text style={styles.themeName}>Butcher's Ledger</Text><Text style={styles.themeMeta}>CURRENT DESIGN  /  PAPER & INK</Text></View><Text style={styles.active}>IN USE</Text></View>
<Text style={styles.themeDescription}>A practical shop-floor interface inspired by printed stock books, old labels and handwritten records.</Text>
<View style={styles.savedRow}><Ionicons name="bookmark-outline" size={15} color={colors.brand}/><Text style={styles.savedText}>Classic Light palette preserved separately</Text></View></View>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Temporary workspace</Text><Text style={styles.sectionNo}>02</Text></View>
<View style={styles.infoSheet}><View style={styles.connectionHead}><Ionicons name="images-outline" size={20} color={colors.brand}/><View style={styles.themeCopy}><Text style={styles.themeName}>Temporary Files</Text><Text style={styles.themeMeta}>PHOTOS, VIDEOS & DOCUMENTS FOR CHATGPT</Text></View></View><Text style={styles.themeDescription}>A separate temporary space for screenshots, videos, PDFs, ZIP archives and other files. Media is not attached to production papers or saved production records.</Text><Pressable style={styles.signOut} onPress={()=>router.push("/temporary-media")}><Ionicons name="cloud-upload-outline" size={17} color={colors.brand}/><Text style={[styles.signOutText,{color:colors.brand}]}>Open Temporary Files</Text></Pressable></View>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Connection</Text><Text style={styles.sectionNo}>03</Text></View>
<View style={styles.infoSheet}><View style={styles.connectionHead}><Ionicons name="cloud-outline" size={20} color={colors.green}/><View style={styles.themeCopy}><Text style={styles.themeName}>Cloud workspace</Text><Text style={styles.themeMeta}>SUPABASE CONNECTION</Text></View><View style={[styles.connectionState,!configured&&styles.connectionOff]}><View style={[styles.dot,!configured&&styles.dotOff]}/><Text style={[styles.connectionText,!configured&&styles.connectionTextOff]}>{configured?"Connected":"Not configured"}</Text></View></View>
<Text style={styles.themeDescription}>{configured?"This device is connected to the existing secure workspace.":"The Supabase URL and publishable key are not configured in this app build."}</Text></View>
<View style={styles.sectionHead}><Text style={styles.sectionTitle}>Account</Text><Text style={styles.sectionNo}>04</Text></View>
<View style={styles.infoSheet}>{loading?<Text style={styles.themeDescription}>Checking saved session…</Text>:user?<><Text style={styles.themeMeta}>SIGNED IN AS</Text><Text style={styles.account}>{user.email??"Signed-in account"}</Text>
<Pressable style={({pressed})=>[styles.signOut,pressed&&styles.pressed]} onPress={handleSignOut} disabled={signingOut}><Ionicons name="log-out-outline" size={17} color={colors.danger}/><Text style={styles.signOutText}>{signingOut?"Signing out…":"Sign out"}</Text></Pressable></>:<Text style={styles.themeDescription}>{configured?"No account is signed in on this device.":"Sign-in will be available when the workspace connection is configured."}</Text>}</View>
<Text style={styles.footer}>ALHELLI MEAT OPERATIONS  ·  EDITION 01</Text>
</ScrollView>;
}
const styles=StyleSheet.create({page:{flex:1,backgroundColor:colors.canvas},content:{paddingHorizontal:spacing.lg,paddingTop:22,paddingBottom:36},
masthead:{flexDirection:"row",alignItems:"center",gap:12,paddingBottom:17,borderBottomWidth:2,borderBottomColor:colors.ink},mastCopy:{flex:1},
kicker:{color:colors.brand,fontSize:8,fontWeight:"900",letterSpacing:1.2},title:{color:colors.ink,fontFamily:type.display,fontSize:27,fontWeight:"700",marginTop:3},
description:{color:colors.muted,fontSize:12,lineHeight:19,marginTop:13,marginBottom:25},
sectionHead:{flexDirection:"row",alignItems:"baseline",justifyContent:"space-between",borderBottomWidth:1,borderBottomColor:colors.line,paddingBottom:8,marginBottom:10,marginTop:19},
sectionTitle:{color:colors.ink,fontFamily:type.display,fontSize:17,fontWeight:"700"},sectionNo:{color:colors.brand,fontFamily:type.mono,fontSize:10},
themeSheet:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,padding:15},themeHeader:{flexDirection:"row",alignItems:"center",gap:10},
swatches:{flexDirection:"row",gap:3},swatch:{width:12,height:35,borderWidth:1,borderColor:colors.line},themeCopy:{flex:1},
themeName:{color:colors.ink,fontSize:13,fontWeight:"800"},themeMeta:{color:colors.muted,fontSize:8,fontWeight:"800",letterSpacing:1,marginTop:4},
active:{color:colors.green,fontSize:8,fontWeight:"900",letterSpacing:0.8},themeDescription:{color:colors.muted,fontSize:11,lineHeight:17,marginTop:12},
savedRow:{flexDirection:"row",alignItems:"center",gap:7,borderTopWidth:1,borderTopColor:colors.line,marginTop:13,paddingTop:11},savedText:{color:colors.brand,fontSize:10,fontWeight:"700"},
infoSheet:{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,padding:15},connectionHead:{flexDirection:"row",alignItems:"center",gap:10},
connectionState:{flexDirection:"row",alignItems:"center",gap:5,paddingHorizontal:8,paddingVertical:5,backgroundColor:colors.greenSoft},connectionOff:{backgroundColor:colors.amberSoft},
dot:{width:6,height:6,backgroundColor:colors.green},dotOff:{backgroundColor:colors.amber},connectionText:{color:colors.green,fontSize:9,fontWeight:"800"},connectionTextOff:{color:colors.amber},
account:{color:colors.ink,fontSize:13,fontWeight:"700",marginTop:7},signOut:{flexDirection:"row",alignItems:"center",gap:8,alignSelf:"flex-start",paddingVertical:10,paddingHorizontal:12,borderWidth:1,borderColor:colors.danger,marginTop:14},
signOutText:{color:colors.danger,fontSize:11,fontWeight:"800"},footer:{color:colors.muted,fontSize:8,fontWeight:"800",letterSpacing:1,marginTop:27,textAlign:"center"},pressed:{opacity:0.65}
});