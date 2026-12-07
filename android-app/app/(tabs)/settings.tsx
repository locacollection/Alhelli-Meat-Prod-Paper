import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../providers/auth-provider";
import { colors, radius, spacing } from "../../theme";

export default function SettingsScreen() {
  const { configured, loading, user, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  async function handleSignOut() {
    setSigningOut(true);
    const result = await signOut();
    setSigningOut(false);
    if (result.error) Alert.alert("Could not sign out", result.error);
  }
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text style={styles.eyebrow}>PREFERENCES</Text>
      <Text style={styles.title}>Settings</Text>
      <Text style={styles.description}>Account and connection information for this device.</Text>
      <View style={styles.themePanel}>\n        <View style={styles.themePanelTop}>\n          <View style={styles.themeSwatch}><View style={styles.swatchDeep} /><View style={styles.swatchSage} /><View style={styles.swatchWarm} /></View>\n          <View style={styles.panelCopy}><Text style={styles.panelTitle}>Midnight Forest</Text><Text style={styles.panelSub}>Current app theme · Dark premium</Text></View>\n          <View style={styles.activePill}><Text style={styles.activePillText}>ACTIVE</Text></View>\n        </View>\n        <Text style={styles.panelText}>The original Alhelli light theme is preserved in the app as “Classic Light” for a future theme switcher. Your records and production workflows are unchanged.</Text>\n        <View style={styles.savedThemeRow}><Ionicons name="bookmark" size={15} color={colors.amber} /><Text style={styles.savedThemeText}>Classic Light · Saved</Text></View>\n      </View>\n      <View style={styles.panel}>
        <View style={styles.panelHead}>
          <View style={styles.panelIcon}><Ionicons name="cloud-outline" size={19} color={colors.green} /></View>
          <View style={styles.panelCopy}><Text style={styles.panelTitle}>Cloud connection</Text><Text style={styles.panelSub}>Supabase workspace status</Text></View>
          <View style={[styles.connectionPill, !configured && styles.connectionPillOff]}><View style={[styles.statusDot, !configured && styles.statusDotOff]} /><Text style={[styles.connectionText, !configured && styles.connectionTextOff]}>{configured ? "Connected" : "Not configured"}</Text></View>
        </View>
        <Text style={styles.panelText}>{configured ? "The app is configured to use your existing secure workspace." : "Connection details are missing. Configure the Supabase URL and publishable key in the app environment."}</Text>
        <View style={styles.divider} />
        <Text style={styles.metaLabel}>ACCOUNT</Text>
        {loading ? <Text style={styles.panelText}>Checking saved session…</Text> : user ? (
          <>
            <Text style={styles.accountValue}>{user.email ?? "Signed-in account"}</Text>
            <Pressable style={({ pressed }) => [styles.signOutButton, pressed && styles.pressed]} onPress={handleSignOut} disabled={signingOut}>
              <Ionicons name="log-out-outline" size={17} color={colors.danger} /><Text style={styles.signOutText}>{signingOut ? "Signing out…" : "Sign out"}</Text>
            </Pressable>
          </>
        ) : <Text style={styles.panelText}>{configured ? "No account is signed in on this device." : "Account sign-in will be available after connection setup."}</Text>}
      </View>
      <View style={styles.info}><Ionicons name="shield-checkmark-outline" size={18} color={colors.green} /><Text style={styles.infoText}>Your existing production papers, barcode profiles and recipes are not changed by this visual redesign.</Text></View>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 24, paddingBottom: 30 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1.2, marginBottom: 7 },
  title: { color: colors.ink, fontSize: 27, lineHeight: 33, fontWeight: "800", letterSpacing: -0.5 },
  description: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 7, marginBottom: 22 },
  themePanel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 15, marginBottom: 14 },\n  themePanelTop: { flexDirection: "row", alignItems: "center", gap: 11 },\n  themeSwatch: { width: 44, height: 44, borderRadius: 13, overflow: "hidden", flexDirection: "row", padding: 5, gap: 3, backgroundColor: colors.canvas },\n  swatchDeep: { flex: 1, borderRadius: 6, backgroundColor: "#101715" },\n  swatchSage: { flex: 1, borderRadius: 6, backgroundColor: "#86B39A" },\n  swatchWarm: { flex: 1, borderRadius: 6, backgroundColor: "#E1AD69" },\n  activePill: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: colors.greenSoft },\n  activePillText: { color: colors.green, fontSize: 8, fontWeight: "900", letterSpacing: 0.8 },\n  savedThemeRow: { flexDirection: "row", alignItems: "center", gap: 7, borderTopWidth: 1, borderTopColor: colors.line, marginTop: 13, paddingTop: 11 },\n  savedThemeText: { color: colors.amber, fontSize: 10, fontWeight: "800" },\n  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.md, padding: 15 },
  panelHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  panelIcon: { width: 40, height: 40, borderRadius: 11, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  panelCopy: { flex: 1 },
  panelTitle: { color: colors.ink, fontSize: 14, fontWeight: "800" },
  panelSub: { color: colors.muted, fontSize: 10, marginTop: 3 },
  connectionPill: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.greenSoft },
  connectionPillOff: { backgroundColor: colors.amberSoft },
  connectionText: { color: colors.green, fontSize: 9, fontWeight: "800" },
  connectionTextOff: { color: colors.amber },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.green },
  statusDotOff: { backgroundColor: colors.amber },
  panelText: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 13 },
  divider: { height: 1, backgroundColor: colors.line, marginVertical: 16 },
  metaLabel: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 1, marginBottom: 8 },
  accountValue: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  signOutButton: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 8, marginTop: 15, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.canvas },
  signOutText: { color: colors.danger, fontSize: 12, fontWeight: "700" },
  info: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.greenSoft, borderRadius: radius.md, padding: 13, marginTop: 15 },
  infoText: { flex: 1, color: colors.green, fontSize: 10, lineHeight: 15 },
  pressed: { opacity: 0.8 }
});