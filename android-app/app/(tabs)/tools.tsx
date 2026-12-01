import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";

export default function Screen() {
  const router = useRouter();
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>ALHELLI • MEAT PRODUCTION</Text>
      <View style={styles.icon}><Ionicons name="construct-outline" size={25} color={colors.green} /></View>
      <Text style={styles.title}>Department Tools</Text>
      <Text style={styles.description}>Barcode Manager, Barcode Tester, Barcode Predictor, Catalog and Weight & Price Checker.</Text>
      <Pressable style={styles.historyCard} onPress={() => router.push("/production-history")}>
        <View style={styles.historyIcon}><Ionicons name="time-outline" size={21} color={colors.green} /></View>
        <View style={styles.historyText}>
          <Text style={styles.historyTitle}>Production history</Text>
          <Text style={styles.historySubtitle}>Review saved papers, weights, wastage, value and scanned labels.</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable style={styles.historyCard} onPress={() => router.push("/barcode-tester" as any)}>
        <View style={styles.historyIcon}><Ionicons name="scan-outline" size={21} color={colors.green} /></View>
        <View style={styles.historyText}>
          <Text style={styles.historyTitle}>Barcode Tester</Text>
          <Text style={styles.historySubtitle}>Scan or enter any EAN-13 and check saved examples and learned patterns.</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable style={styles.historyCard} onPress={() => router.push("/barcode-catalog" as any)}>
        <View style={styles.historyIcon}><Ionicons name="barcode-outline" size={21} color={colors.green} /></View>
        <View style={styles.historyText}>
          <Text style={styles.historyTitle}>Barcode Catalog</Text>
          <Text style={styles.historySubtitle}>Find a saved EAN-13 barcode using a product and exact weight.</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable style={styles.historyCard} onPress={() => router.push("/recipe-manager" as any)}>
        <View style={styles.historyIcon}><Ionicons name="restaurant-outline" size={21} color={colors.green} /></View>
        <View style={styles.historyText}>
          <Text style={styles.historyTitle}>Recipe Manager</Text>
          <Text style={styles.historySubtitle}>Create, edit and delete production recipes from your saved learning profiles.</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <View style={styles.panel}>
        <Text style={styles.panelTitle}>Native app workspace</Text>
        <Text style={styles.panelText}>This section is being rebuilt as a native Android experience. The existing website and database remain unchanged while each workflow is carefully migrated and tested.</Text>
      </View>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 58 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1.4, marginBottom: 26 },
  icon: { width: 54, height: 54, borderRadius: 17, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center", marginBottom: 20 },
  title: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  description: { color: colors.muted, fontSize: 14, lineHeight: 22, marginTop: 10, marginBottom: 26 },
  historyCard: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 15, marginBottom: 14 },
  historyIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  historyText: { flex: 1 },
  historyTitle: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  historySubtitle: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 4 },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 18 },
  panelTitle: { color: colors.ink, fontSize: 15, fontWeight: "700", marginBottom: 8 },
  panelText: { color: colors.muted, fontSize: 12, lineHeight: 19 }
});