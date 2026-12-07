import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";
const items=[
{name:"index",title:"Home",icon:"home-outline",active:"home"},
{name:"production",title:"Make",icon:"clipboard-outline",active:"clipboard"},
{name:"learning",title:"Learn",icon:"barcode-outline",active:"barcode"},
{name:"tools",title:"Records",icon:"book-outline",active:"book"},
{name:"settings",title:"More",icon:"ellipsis-horizontal-outline",active:"ellipsis-horizontal"}
] as const;
export default function TabLayout(){
const insets=useSafeAreaInsets();
return <Tabs screenOptions={{
headerShown:false,tabBarActiveTintColor:colors.brand,tabBarInactiveTintColor:colors.muted,
tabBarStyle:{height:61+insets.bottom,paddingTop:7,paddingBottom:Math.max(insets.bottom,6),backgroundColor:colors.surface,borderTopColor:colors.ink,borderTopWidth:1,elevation:0,shadowOpacity:0},
tabBarHideOnKeyboard:true,tabBarLabelStyle:{fontSize:9,fontWeight:"700",marginTop:2,letterSpacing:0.5},tabBarIconStyle:{marginTop:0}
}}>{items.map(item=><Tabs.Screen key={item.name} name={item.name} options={{title:item.title,tabBarIcon:({color,size,focused})=><Ionicons name={(focused?item.active:item.icon) as any} size={focused?20:size-1} color={color}/>}}/>)}</Tabs>;
}