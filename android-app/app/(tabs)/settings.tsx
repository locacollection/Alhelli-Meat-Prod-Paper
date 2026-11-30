import { useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../providers/auth-provider";
import { colors, radius, spacing } from "../../theme";

export default function Screen() {
  const { configured, loading, user, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    const result = await signOut();
    setSigningOut(false);
    if (result.error) Alert.alert("Could not sign out", result.error);
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>ALHELLI • MEAT PRODUCTION</Text>
      <View style={styles.icon}><Ionicons name="settings-outline" size={25} color={colors.green} /></View>
      <Text style={styles.title}>App Settings</Text>
      <Text style={styles.description}>Account access and connection details for this device.</Text>

      <View style={styles.panel}>
        <View style={styles.panelHeading}>
          <Text style={styles.panelTitle}>Cloud connection</Text>
          <View style={[styles.statusDot, { backgroundColor: configured ? colors.green : colors.warning }]} />
        </View>
        <Text style={styles.panelText}>
          {configured ? "Supabase credentials are configured for this app." : "Supabase is not configured yet. Add the project URL and publishable key to the local environment file."}
        </Text>
        <View style={styles.separator} />
        <Text style={styles.metaLabel}>ACCOUNT</Text>
        {loading ? (
          <Text style={styles.panelText}>Checking saved session…</Text>
        ) : user ? (
          <>
            <Text style={styles.accountValue}>{user.email ?? "Signed-in account"}</Text>
            <Pressable style={styles.signOutButton} onPress={handleSignOut} disabled={signingOut}>
              <Ionicons name="log-out-outline" size={17} color={colors.danger} />
              <Text style={styles.signOutText}>{signingOut ? "Signing out…" : "Sign out"}</Text>
            </Pressable>
          </>
        ) : (
          <Text style={styles.panelText}>{configured ? "No account is signed in on this device." : "Account sign-in will be available after connection setup."}</Text>
        )}
      </View>

      <View style={styles.panel}>
        <Text style={styles.panelTitle}>Native app workspace</Text>
        <Text style={styles.panelText}>Production, barcode learning and utility workflows are being migrated in stages. The existing website and its data remain separate and unchanged during development.</Text>
      </View>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 58, paddingBottom: 34 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1.4, marginBottom: 26 },
  icon: { width: 54, height: 54, borderRadius: 17, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center", marginBottom: 20 },
  title: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  description: { color: colors.muted, fontSize: 14, lineHeight: 22, marginTop: 10, marginBottom: 26 },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 18, marginBottom: 14 },
  panelHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  panelTitle: { color: colors.ink, fontSize: 15, fontWeight: "700", marginBottom: 8 },
  panelText: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  statusDot: { width: 8, height: 8, borderRadius: 4, marginBottom: 8 },
  separator: { height: 1, backgroundColor: colors.line, marginVertical: 16 },
  metaLabel: { color: colors.muted, fontSize: 10, fontWeight: "800", letterSpacing: 1.1, marginBottom: 8 },
  accountValue: { color: colors.ink, fontSize: 14, fontWeight: "600" },
  signOutButton: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 8, marginTop: 16, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.canvas },
  signOutText: { color: colors.danger, fontSize: 13, fontWeight: "700" }
});