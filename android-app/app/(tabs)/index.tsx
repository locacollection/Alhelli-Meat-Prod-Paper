import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";

const otaCommit = process.env.EXPO_PUBLIC_GIT_COMMIT?.slice(0, 7) ?? "LOCAL BUILD";

export default function HomeScreen() {
  const router = useRouter();
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.topline}>
        <View style={styles.brand}>
          <View style={styles.brandMark}><Ionicons name="leaf" size={19} color="#FFFFFF" /></View>
          <View><Text style={styles.eyebrow}>ALHELLI SUPERMARKET</Text><Text style={styles.brandTitle}>Meat Operations</Text></View>
        </View>
        <View style={styles.status}><View style={styles.statusDot} /><Text style={styles.statusText}>Ready</Text></View>
      </View>
      <View style={styles.welcome}>
        <Text style={styles.welcomeTitle}>Welcome back</Text>
        <Text style={styles.welcomeText}>Your production workspace is ready.</Text>
      </View>
      <Pressable onPress={() => router.push("/(tabs)/production" as any)} style={({ pressed }) => [styles.hero, pressed && styles.pressed]}>
        <View style={styles.heroCopy}>
          <Text style={styles.heroEyebrow}>START HERE</Text>
          <Text style={styles.heroTitle}>Create a production paper</Text>
          <Text style={styles.heroText}>Scan input and output labels, review totals and save your batch.</Text>
          <View style={styles.heroAction}><Text style={styles.heroActionText}>New production paper</Text><Ionicons name="arrow-forward" size={17} color="#FFFFFF" /></View>
        </View>
        <View style={styles.heroIcon}><Ionicons name="clipboard-outline" size={34} color="#FFFFFF" /></View>
      </Pressable>
      <Text style={styles.sectionTitle}>Workspace</Text>
      <View style={styles.actionList}>
        <Pressable onPress={() => router.push("/(tabs)/learning" as any)} style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
          <View style={styles.actionIcon}><Ionicons name="barcode-outline" size={21} color={colors.green} /></View>
          <View style={styles.actionCopy}><Text style={styles.tag}>PRODUCT DATA</Text><Text style={styles.actionTitle}>Barcode Profiles</Text><Text style={styles.actionSub}>Manage learned products and saved price versions.</Text></View>
          <Ionicons name="chevron-forward" size={19} color={colors.muted} />
        </Pressable>
        <Pressable onPress={() => router.push("/(tabs)/tools" as any)} style={({ pressed }) => [styles.actionCard, pressed && styles.pressed]}>
          <View style={styles.actionIcon}><Ionicons name="grid-outline" size={21} color={colors.green} /></View>
          <View style={styles.actionCopy}><Text style={styles.tag}>MORE</Text><Text style={styles.actionTitle}>Tools & Records</Text><Text style={styles.actionSub}>History, barcode checks, catalog and recipes.</Text></View>
          <Ionicons name="chevron-forward" size={19} color={colors.muted} />
        </Pressable>
      </View>
      <View style={styles.footer}>
        <View style={styles.footerIcon}><Ionicons name="shield-checkmark-outline" size={17} color={colors.green} /></View>
        <View style={styles.footerCopy}><Text style={styles.footerTitle}>Connected workspace</Text><Text style={styles.footerText}>Your existing production and barcode records remain in place.</Text></View>
      </View>
      <View style={styles.otaLiveCard}>
        <View style={styles.otaLiveIcon}><Ionicons name="cloud-done" size={18} color="#FFFFFF" /></View>
        <View style={styles.otaLiveCopy}>
          <View style={styles.otaLiveHeading}><View style={styles.otaLiveDot} /><Text style={styles.otaLiveTitle}>{otaCommit === "LOCAL BUILD" ? "LOCAL BUILD" : "OTA LIVE"}</Text></View>
          <Text style={styles.otaLiveCommit}>COMMIT · {otaCommit}</Text>
          <Text style={styles.otaLiveHint}>{otaCommit === "LOCAL BUILD" ? "This app was not launched from a published OTA bundle." : "Published production update · Android"}</Text>
        </View>
      </View>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 22, paddingBottom: 28 },
  topline: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 34 },
  brand: { flexDirection: "row", alignItems: "center", gap: 11 },
  brandMark: { width: 42, height: 42, borderRadius: 13, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  eyebrow: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1.2 },
  brandTitle: { color: colors.ink, fontSize: 15, fontWeight: "800", marginTop: 3 },
  status: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: colors.greenSoft },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.brand },
  statusText: { color: colors.green, fontSize: 10, fontWeight: "700" },
  welcome: { marginBottom: 19 },
  welcomeTitle: { color: colors.ink, fontSize: 27, lineHeight: 33, fontWeight: "800", letterSpacing: -0.6 },
  welcomeText: { color: colors.muted, fontSize: 13, marginTop: 5 },
  hero: { flexDirection: "row", alignItems: "center", backgroundColor: colors.brand, borderRadius: radius.lg, padding: 19, marginBottom: 29, overflow: "hidden" },
  heroCopy: { flex: 1 },
  heroEyebrow: { color: "#C8DCCF", fontSize: 9, fontWeight: "800", letterSpacing: 1.2, marginBottom: 9 },
  heroTitle: { color: "#FFFFFF", fontSize: 19, lineHeight: 24, fontWeight: "800", maxWidth: 235 },
  heroText: { color: "#DCE9E1", fontSize: 11, lineHeight: 17, marginTop: 7, maxWidth: 250 },
  heroAction: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", marginTop: 16, paddingVertical: 9, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: "rgba(255,255,255,0.14)" },
  heroActionText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  heroIcon: { width: 54, height: 54, borderRadius: 17, backgroundColor: "rgba(255,255,255,0.12)", alignItems: "center", justifyContent: "center", marginLeft: 8 },
  sectionTitle: { color: colors.ink, fontSize: 17, fontWeight: "800", marginBottom: 12 },
  actionList: { gap: 10 },
  actionCard: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: 13 },
  actionIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  actionCopy: { flex: 1 },
  tag: { color: colors.muted, fontSize: 8, fontWeight: "800", letterSpacing: 1, marginBottom: 4 },
  actionTitle: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  actionSub: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  footer: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.greenSoft, borderRadius: radius.md, padding: 13, marginTop: 22 },
  footerIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  footerCopy: { flex: 1 },
  footerTitle: { color: colors.green, fontSize: 11, fontWeight: "800" },
  footerText: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  otaLiveCard: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18, padding: 13, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: "#263B31" },
  otaLiveIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  otaLiveCopy: { flex: 1, gap: 3 },
  otaLiveHeading: { flexDirection: "row", alignItems: "center", gap: 7 },
  otaLiveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.green },
  otaLiveTitle: { color: colors.green, fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  otaLiveCommit: { color: colors.ink, fontSize: 12, fontWeight: "800", letterSpacing: 0.5 },
  otaLiveHint: { color: colors.muted, fontSize: 9, lineHeight: 13 },
  pressed: { opacity: 0.84, transform: [{ scale: 0.99 }] }
});