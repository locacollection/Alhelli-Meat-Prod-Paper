import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAppearance } from "../../providers/appearance";
import {View} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const items = [
  { name: "index", title: "Desk", icon: "grid-outline", active: "grid" },
  { name: "production", title: "Production", icon: "scale-outline", active: "scale" },
  { name: "orders", title: "Orders", icon: "clipboard-outline", active: "clipboard" },
  { name: "learning", title: "Products", icon: "pricetag-outline", active: "pricetag" },
  { name: "tools", title: "Records", icon: "library-outline", active: "library" }
] as const;

export default function TabLayout() {
  const {colors,type,pulse,mode}=useAppearance();
  const insets = useSafeAreaInsets();
  if(mode==="shift"){
    const links=[
      ["index","Today","sunny-outline"],["orders","Orders","bag-handle-outline"],
      ["production","Batch","scan-outline"],["insights","Insights","pulse-outline"],["tools","Library","layers-outline"]
    ] as const;
    return <Tabs backBehavior="history" screenOptions={{headerShown:false,tabBarHideOnKeyboard:true,
      tabBarStyle:{height:68+insets.bottom,paddingTop:7,paddingBottom:insets.bottom+5,backgroundColor:"#131B35",borderTopWidth:0},
      tabBarActiveTintColor:"#D5FC73",tabBarInactiveTintColor:"#BAC3DF",tabBarLabelStyle:{fontSize:11,fontWeight:"700"}}}>
      {links.map(([name,title,icon])=><Tabs.Screen key={name} name={name} options={{title,
        tabBarIcon:({color,focused})=><View style={{borderRadius:12,width:48,height:32,alignItems:"center",justifyContent:"center",backgroundColor:focused?"#334064":"transparent"}}>
          <Ionicons name={icon} size={22} color={color}/>
        </View>}}/>)}
      <Tabs.Screen name="learning" options={{href:null}}/>
      <Tabs.Screen name="settings" options={{href:null}}/>
    </Tabs>;
  }
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          height: 64 + insets.bottom,
          paddingTop: 6,
          paddingBottom: Math.max(insets.bottom, 8),
          backgroundColor: colors.surface,
          borderTopColor: pulse ? colors.line : colors.ink,
          borderTopWidth: 1,
          elevation: 0,
          shadowOpacity: 0
        },
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { fontFamily: type.body, fontSize: 11, fontWeight: "800", marginTop: 3, letterSpacing: 0.2 },
        tabBarIconStyle: { marginTop: 0 }
      }}
    >
      {items.map(item => (
        <Tabs.Screen
          key={item.name}
          name={item.name}
          options={{
            title: pulse ? ({index:"Home",production:"Scan",orders:"Orders",learning:"Products",tools:"Tools"})[item.name] : item.title,
            tabBarIcon: ({ color, size, focused }) => pulse ? (
              <View style={{backgroundColor:focused ? colors.brand : "transparent",width:50,height:31,borderRadius:16,alignItems:"center",justifyContent:"center"}}>
                <Ionicons name={item.name==="production" ? "scan-outline" : focused ? item.active : item.icon} size={21} color={focused?"white":color}/>
              </View>
            ) : (
              <Ionicons name={(focused ? item.active : item.icon) as any} size={focused ? 21 : size - 1} color={color} />
            )
          }}
        />
      ))}
      <Tabs.Screen name="insights" options={{href:null}}/>
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
