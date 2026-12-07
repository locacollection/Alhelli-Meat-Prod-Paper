import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, type } from "../../theme";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const items = [
  { name: "index", title: "Desk", icon: "grid-outline", active: "grid" },
  { name: "production", title: "Production", icon: "scale-outline", active: "scale" },
  { name: "learning", title: "Products", icon: "pricetag-outline", active: "pricetag" },
  { name: "tools", title: "Records", icon: "library-outline", active: "library" }
] as const;

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brand,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          height: 68 + insets.bottom,
          paddingTop: 9,
          paddingBottom: Math.max(insets.bottom, 8),
          backgroundColor: colors.surface,
          borderTopColor: colors.ink,
          borderTopWidth: 1,
          elevation: 0,
          shadowOpacity: 0
        },
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { fontFamily: type.body, fontSize: 10, fontWeight: "800", marginTop: 3, letterSpacing: 0.2 },
        tabBarIconStyle: { marginTop: 0 }
      }}
    >
      {items.map(item => (
        <Tabs.Screen
          key={item.name}
          name={item.name}
          options={{
            title: item.title,
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons name={(focused ? item.active : item.icon) as any} size={focused ? 21 : size - 1} color={color} />
            )
          }}
        />
      ))}
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}
