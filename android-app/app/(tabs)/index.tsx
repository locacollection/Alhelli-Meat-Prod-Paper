import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";

const otaCommit = process.env.EXPO_PUBLIC_GIT_COMMIT?.slice(0, 7) ?? "LOCAL BUILD";

const actions = [
  { title: "Production Paper", subtitle: "Create and process a production batch", icon: "document-text-outline", route: "production", tag: "DAILY WORK" },
  { title: "Barcode Learning", subtitle: "Train and verify product label patterns", icon: "barcode-outline", route: "learning", tag: "TRAINING" },
  { title: "Tools & Checks", subtitle: "Barcode, weight and price utilities", icon: "construct-outline", route: "tools", tag: "UTILITIES" }
] as const;
export default function HomeScreen() {
  const router = useRouter();
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.otaTest}><Ionicons name="cloud-download-outline" size={17} color="#FFFFFF" /><Text style={styles.otaText}>OTA LIVE · COMMIT {otaCommit}</Text></View>
      <View style={styles.topline}>
        <View>
          <Text style={styles.eyebrow}>ALHELLI • OPERATIONS</Text>
          <Text style={styles.heading}>Good work starts{"\n"}with a clear record.</Text>
        </View>
        <View style={styles.brandMark}><Ionicons name="leaf-outline" size={23} color={colors.surface} /></View>
      </View>
      <View style={styles.dateCard}>
        <View style={styles.dateIcon}><Ionicons name="today-outline" size={20} color={colors.green} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.dateLabel}>WORKSPACE</Text><Text style={styles.dateTitle}>Meat Department</Text>
        </View>
        <View style={styles.online}><View style={styles.dot} /><Text style={styles.onlineText}>Ready</Text></View>
      </View>
      <Text style={styles.sectionTitle}>Your workspace</Text><Text style={styles.sectionSub}>Choose where you want to continue.</Text>
      {actions.map((item, index) => (
        <Pressable key={item.route} onPress={() => router.push(("/(tabs)/" + item.route) as any)} style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
          <View style={styles.actionTop}><View style={[styles.actionIcon, index === 0 ? styles.primaryIcon : null]}><Ionicons name={item.icon as any} size={22} color={index === 0 ? colors.surface : colors.green} /></View><Text style={styles.tag}>{item.tag}</Text><Ionicons name="chevron-forward" size={19} color={colors.muted} /></View>
          <Text style={styles.actionTitle}>{item.title}</Text><Text style={styles.actionSub}>{item.subtitle}</Text>
        </Pressable>
      ))}
      <View style={styles.note}><Ionicons name="shield-checkmark-outline" size={19} color={colors.green} /><Text style={styles.noteText}>Your production and learning records remain connected to the existing secure workspace.</Text></View>
      <Text style={styles.footer}>ALHELLI MEAT PRODUCTION • VERSION 1.0</Text>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas }, content: { padding: spacing.lg, paddingTop: 58, paddingBottom: 34 },
  otaTest: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "#246B4A", paddingVertical: 11, paddingHorizontal: 14, borderRadius: radius.md, marginBottom: 22 },
  otaText: { color: "#FFFFFF", fontSize: 11, fontWeight: "900", letterSpacing: 1.1 },
  topline: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 28 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1.5, marginBottom: 12 },
  heading: { color: colors.ink, fontSize: 29, lineHeight: 35, fontWeight: "700", letterSpacing: -0.7 },
  brandMark: { width: 46, height: 46, borderRadius: 15, backgroundColor: colors.green, alignItems: "center", justifyContent: "center" },
  dateCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 15, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, marginBottom: 30 },
  dateIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  dateLabel: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.2 }, dateTitle: { color: colors.ink, fontSize: 14, fontWeight: "700", marginTop: 3 },
  online: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.greenSoft, paddingHorizontal: 9, paddingVertical: 6, borderRadius: radius.pill },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green }, onlineText: { color: colors.green, fontSize: 10, fontWeight: "700" },
  sectionTitle: { color: colors.ink, fontSize: 20, fontWeight: "700" }, sectionSub: { color: colors.muted, fontSize: 13, marginTop: 5, marginBottom: 15 },
  actionCard: { padding: 17, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, marginBottom: 12 }, pressed: { opacity: 0.82, transform: [{ scale: 0.99 }] },
  actionTop: { flexDirection: "row", alignItems: "center", marginBottom: 16 }, actionIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" }, primaryIcon: { backgroundColor: colors.green },
  tag: { flex: 1, marginLeft: 12, color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1 }, actionTitle: { color: colors.ink, fontSize: 17, fontWeight: "700" }, actionSub: { color: colors.muted, fontSize: 12, marginTop: 5, lineHeight: 18 },
  note: { flexDirection: "row", gap: 10, alignItems: "center", padding: 14, backgroundColor: colors.greenSoft, borderRadius: radius.md, marginTop: 12 }, noteText: { flex: 1, color: colors.green, fontSize: 11, lineHeight: 16 },
  footer: { color: colors.muted, fontSize: 9, fontWeight: "700", letterSpacing: 1, textAlign: "center", marginTop: 28 }
});