import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "../../theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const items = [
  { name: "index", title: "Home", icon: "grid-outline", active: "grid" },
  { name: "production", title: "Production", icon: "scale-outline", active: "scale" },
  { name: "learning", title: "Learning", icon: "barcode-outline", active: "barcode" },
  { name: "tools", title: "Tools", icon: "construct-outline", active: "construct" },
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
        height: 58 + insets.bottom,
        paddingTop: 6,
        paddingBottom: Math.max(insets.bottom, 8),
        backgroundColor: colors.surface,
        borderTopColor: colors.line
      },
      tabBarHideOnKeyboard: true,
      tabBarLabelStyle: { fontSize: 10, fontWeight: "600" }
    }}>
      {items.map((item) => (
        <Tabs.Screen key={item.name} name={item.name} options={{
          title: item.title,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={(focused ? item.active : item.icon) as any} size={size} color={color} />
          )
        }} />
      ))}
    </Tabs>
  );
}