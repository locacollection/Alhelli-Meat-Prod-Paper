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
  const {colors,type,pulse}=useAppearance();
  const insets = useSafeAreaInsets();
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
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
