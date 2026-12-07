import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const items = [
  { name: "index", title: "Home", icon: "home-outline", active: "home" },
  { name: "production", title: "Production", icon: "document-text-outline", active: "document-text" },
  { name: "learning", title: "Profiles", icon: "barcode-outline", active: "barcode" },
  { name: "tools", title: "Tools", icon: "grid-outline", active: "grid" },
  { name: "settings", title: "Settings", icon: "settings-outline", active: "settings" }
] as const;

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: colors.green,
      tabBarInactiveTintColor: colors.muted,
      tabBarStyle: {
        height: 66 + insets.bottom,
        paddingTop: 9,
        paddingBottom: Math.max(insets.bottom, 8),
        backgroundColor: colors.surface,
        borderTopColor: colors.line,
        borderTopWidth: 1,
        elevation: 18,
        shadowColor: "#000000",
        shadowOpacity: 0.22,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: -5 }
      },
      tabBarHideOnKeyboard: true,
      tabBarLabelStyle: { fontSize: 10, fontWeight: "700", marginTop: 3, letterSpacing: 0.2 },
      tabBarIconStyle: { marginTop: 1 }
    }}>
      {items.map((item) => (
        <Tabs.Screen key={item.name} name={item.name} options={{
          title: item.title,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={(focused ? item.active : item.icon) as any} size={focused ? 23 : size} color={color} />
          )
        }} />
      ))}
    </Tabs>
  );
}
