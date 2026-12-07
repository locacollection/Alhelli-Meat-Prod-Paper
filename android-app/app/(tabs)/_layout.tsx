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
        height: 62 + insets.bottom,
        paddingTop: 7,
        paddingBottom: Math.max(insets.bottom, 7),
        backgroundColor: colors.surface,
        borderTopColor: colors.line,
        borderTopWidth: 1,
        elevation: 12,
        shadowColor: "#17251E",
        shadowOpacity: 0.06,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: -4 }
      },
      tabBarHideOnKeyboard: true,
      tabBarLabelStyle: { fontSize: 10, fontWeight: "600", marginTop: 1 },
      tabBarIconStyle: { marginTop: 1 }
    }}>
      {items.map((item) => (
        <Tabs.Screen key={item.name} name={item.name} options={{
          title: item.title,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={(focused ? item.active : item.icon) as any} size={focused ? 22 : size} color={color} />
          )
        }} />
      ))}
    </Tabs>
  );
}