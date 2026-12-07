import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";

const groups = [
  { title: "Production records", items: [{ title: "Production history", subtitle: "Saved papers, yield, wastage and label details", icon: "time-outline", route: "/production-history" }] },
  { title: "Barcode utilities", items: [
    { title: "Barcode Tester", subtitle: "Scan or enter an EAN-13 and inspect matches", icon: "scan-outline", route: "/barcode-tester" },
    { title: "Barcode Catalog", subtitle: "Find a barcode for a product and weight", icon: "barcode-outline", route: "/barcode-catalog" }
  ] },
  { title: "Setup", items: [{ title: "Recipe Manager", subtitle: "Configure input products and output products", icon: "restaurant-outline", route: "/recipe-manager" }] }
] as const;

export default function ToolsScreen() {
  const router = useRouter();
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text style={styles.eyebrow}>WORKSPACE</Text>
      <Text style={styles.title}>Tools & records</Text>
      <Text style={styles.description}>Everything outside the daily production and barcode profile workflows.</Text>
      {groups.map((group) => (
        <View key={group.title} style={styles.group}>
          <Text style={styles.groupTitle}>{group.title}</Text>
          <View style={styles.groupCard}>
            {group.items.map((item, index) => (
              <Pressable key={item.route} onPress={() => router.push(item.route as any)} style={({ pressed }) => [styles.item, index > 0 && styles.itemBorder, pressed && styles.pressed]}>
                <View style={styles.icon}><Ionicons name={item.icon as any} size={20} color={colors.green} /></View>
                <View style={styles.copy}><Text style={styles.itemTitle}>{item.title}</Text><Text style={styles.itemSub}>{item.subtitle}</Text></View>
                <Ionicons name="chevron-forward" size={18} color={colors.muted} />
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 24, paddingBottom: 30 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1.2, marginBottom: 7 },
  title: { color: colors.ink, fontSize: 27, lineHeight: 33, fontWeight: "800", letterSpacing: -0.5 },
  description: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 7, marginBottom: 24 },
  group: { marginBottom: 21 },
  groupTitle: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 0.9, marginBottom: 9, textTransform: "uppercase" },
  groupCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, overflow: "hidden" },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 13, paddingVertical: 13 },
  itemBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  icon: { width: 39, height: 39, borderRadius: 11, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1 },
  itemTitle: { color: colors.ink, fontSize: 13, fontWeight: "800" },
  itemSub: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  pressed: { backgroundColor: colors.canvas }
});