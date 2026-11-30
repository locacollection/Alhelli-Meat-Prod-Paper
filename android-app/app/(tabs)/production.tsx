import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";

export default function Screen() {
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>ALHELLI • MEAT PRODUCTION</Text>
      <View style={styles.icon}><Ionicons name="scale-outline" size={25} color={colors.green} /></View>
      <Text style={styles.title}>Production Paper</Text>
      <Text style={styles.description}>Recipe selection, barcode-sheet scanning, label review, wastage calculation and printable production records will live here.</Text>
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
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 18 },
  panelTitle: { color: colors.ink, fontSize: 15, fontWeight: "700", marginBottom: 8 },
  panelText: { color: colors.muted, fontSize: 12, lineHeight: 19 }
});