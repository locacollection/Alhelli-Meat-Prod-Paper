import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { useAuth } from "../providers/auth-provider";
import { colors, radius, spacing } from "../theme";

type Profile = { id: string; item_code: string; product_name: string; unit_price_fils: number; review_status: string; sample_count: number; archived_at: string | null };
type Recipe = { id: string; name: string; issue_profile_id: string; output_profile_ids: string[]; updated_at?: string };
const price = (fils: number) => (Number(fils || 0) / 1000).toFixed(3) + " BD";

export default function RecipeManagerScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [name, setName] = useState("");
  const [issueId, setIssueId] = useState("");
  const [outputIds, setOutputIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !session?.user) { setProfiles([]); setRecipes([]); setLoading(false); return; }
    setLoading(true); setMessage("");
    try {
      const [p, r] = await Promise.all([
        supabase.from("barcode_learning_profiles").select("id,item_code,product_name,unit_price_fils,review_status,sample_count,archived_at").eq("owner_id", session.user.id).order("item_code"),
        supabase.from("meat_production_recipes").select("id,name,issue_profile_id,output_profile_ids,updated_at").order("updated_at", { ascending: false })
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      setProfiles((p.data ?? []) as Profile[]);
      setRecipes((r.data ?? []) as Recipe[]);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not load recipes and profiles."); }
    finally { setLoading(false); }
  }, [session?.user?.id]);

  useEffect(() => { void load(); }, [load]);

  const issue = profiles.find(p => p.id === issueId);
  const eligibleOutputs = profiles.filter(p => !issue || String(p.item_code) !== String(issue.item_code));
  function startNew() { setActiveId(""); setName(""); setIssueId(""); setOutputIds([]); setMessage(""); }
  function chooseRecipe(recipe: Recipe) {
    setActiveId(recipe.id); setName(recipe.name); setIssueId(recipe.issue_profile_id);
    setOutputIds(recipe.output_profile_ids ?? []); setMessage("");
  }
  function toggleOutput(id: string) {
    setOutputIds(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id]);
  }
  async function save() {
    if (!supabase || !session?.user || saving) return;
    const recipeName = name.trim();
    if (!recipeName) { setMessage("Enter a recipe name."); return; }
    if (!issueId) { setMessage("Choose the Recipe Issue input product."); return; }
    if (!outputIds.length) { setMessage("Select at least one Recipe GRN output product."); return; }
    if (outputIds.includes(issueId) || outputIds.some(id => profiles.find(p => p.id === id)?.item_code === issue?.item_code)) {
      setMessage("A price variant of the Recipe Issue PLU cannot also be a GRN output."); return;
    }
    setSaving(true); setMessage("");
    const payload = { name: recipeName, issue_profile_id: issueId, output_profile_ids: outputIds, owner_id: session.user.id, updated_at: new Date().toISOString() };
    try {
      const result = activeId
        ? await supabase.from("meat_production_recipes").update(payload).eq("id", activeId).select("id").single()
        : await supabase.from("meat_production_recipes").insert(payload).select("id").single();
      if (result.error) throw result.error;
      await load();
      setActiveId(result.data.id);
      setMessage("Recipe saved. It is now available in Production Paper.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not save recipe."); }
    finally { setSaving(false); }
  }
  function remove() {
    const db = supabase;
    if (!db || !activeId) return;
    Alert.alert("Delete recipe?", "This removes the recipe configuration. Saved production papers are not deleted.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        const { error } = await db.from("meat_production_recipes").delete().eq("id", activeId);
        if (error) { setMessage(error.message); return; }
        await load(); startNew(); setMessage("Recipe deleted.");
      }}
    ]);
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={20} color={colors.green} /></Pressable>
        <View style={{ flex: 1 }}><Text style={styles.eyebrow}>ALHELLI • MEAT PRODUCTION</Text><Text style={styles.title}>Recipe Manager</Text></View>
        <Pressable onPress={() => void load()}><Ionicons name="refresh" size={21} color={colors.green} /></Pressable>
      </View>
      <Text style={styles.description}>Create and manage production recipes using your saved barcode learning profiles, just like the website.</Text>
      {!session?.user ? <View style={styles.panel}><Text style={styles.panelTitle}>Sign in required</Text><Text style={styles.body}>Sign in from the Learning tab with the same account used on the website.</Text></View> : loading ? <ActivityIndicator color={colors.green} /> : (
        <>
          <View style={styles.panel}>
            <View style={styles.panelHead}><Text style={styles.panelTitle}>Saved recipes</Text><Pressable onPress={startNew}><Text style={styles.link}>+ New recipe</Text></Pressable></View>
            {recipes.length === 0 ? <Text style={styles.body}>No recipes saved yet.</Text> : recipes.map(recipe => (
              <Pressable key={recipe.id} onPress={() => chooseRecipe(recipe)} style={[styles.recipeRow, activeId === recipe.id && styles.selectedRow]}>
                <View style={{ flex: 1 }}><Text style={styles.recipeName}>{recipe.name}</Text><Text style={styles.small}>{profiles.find(p => p.id === recipe.issue_profile_id)?.product_name ?? "Input profile"} · {(recipe.output_profile_ids ?? []).length} outputs</Text></View>
                <Ionicons name="chevron-forward" size={17} color={colors.muted} />
              </Pressable>
            ))}
          </View>
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>{activeId ? "Edit recipe" : "Create new recipe"}</Text>
            <Text style={styles.fieldLabel}>Recipe name</Text>
            <TextInput value={name} onChangeText={setName} placeholder="e.g. Arabic Beef Production" placeholderTextColor={colors.muted} style={styles.input} maxLength={120} />
            <Text style={styles.fieldLabel}>Recipe Issue (input product)</Text>
            {profiles.map(profile => (
              <Pressable key={profile.id} onPress={() => { setIssueId(profile.id); setOutputIds(ids => ids.filter(id => profiles.find(p => p.id === id)?.item_code !== profile.item_code)); }} style={[styles.option, issueId === profile.id && styles.optionSelected]}>
                <View style={{ flex: 1 }}><Text style={styles.optionName}>{profile.product_name}</Text><Text style={styles.small}>PLU {profile.item_code} · {price(profile.unit_price_fils)}/kg</Text></View>
                {issueId === profile.id && <Ionicons name="checkmark-circle" size={20} color={colors.green} />}
              </Pressable>
            ))}
            <Text style={styles.fieldLabel}>Recipe GRN (output products)</Text>
            <Text style={styles.body}>Select all finished products made from this input. Price variants of the input PLU are excluded.</Text>
            {eligibleOutputs.map(profile => {
              const checked = outputIds.includes(profile.id);
              return <Pressable key={profile.id} onPress={() => toggleOutput(profile.id)} style={styles.option}>
                <Ionicons name={checked ? "checkbox" : "square-outline"} size={21} color={checked ? colors.green : colors.muted} />
                <View style={{ flex: 1 }}><Text style={styles.optionName}>{profile.product_name}</Text><Text style={styles.small}>PLU {profile.item_code} · {price(profile.unit_price_fils)}/kg · {profile.review_status}</Text></View>
              </Pressable>;
            })}
            {!profiles.length && <Text style={styles.body}>Create learning profiles first, then return here to build recipes.</Text>}
            <Pressable onPress={() => void save()} disabled={saving} style={[styles.save, saving && { opacity: 0.6 }]}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>{activeId ? "Update recipe" : "Save recipe"}</Text>}
            </Pressable>
            {activeId ? <Pressable onPress={remove} style={styles.delete}><Text style={styles.deleteText}>Delete recipe</Text></Pressable> : null}
            {!!message && <Text style={styles.message}>{message}</Text>}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 54, paddingBottom: 40 },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  back: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  eyebrow: { color: colors.green, fontSize: 9, fontWeight: "800", letterSpacing: 1.2 },
  title: { color: colors.ink, fontSize: 25, fontWeight: "800", marginTop: 3 },
  description: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 14, marginBottom: 18 },
  panel: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: 15, marginBottom: 13 },
  panelHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  panelTitle: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  body: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 6, marginBottom: 8 },
  link: { color: colors.green, fontSize: 12, fontWeight: "800" },
  recipeRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.line },
  selectedRow: { backgroundColor: colors.greenSoft, marginHorizontal: -7, paddingHorizontal: 7, borderRadius: 9 },
  recipeName: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  small: { color: colors.muted, fontSize: 10, marginTop: 3 },
  fieldLabel: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 15, marginBottom: 7 },
  input: { minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 12, color: colors.ink, fontSize: 13, backgroundColor: "#fff" },
  option: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.line },
  optionSelected: { backgroundColor: colors.greenSoft, marginHorizontal: -6, paddingHorizontal: 6, borderRadius: 9 },
  optionName: { color: colors.ink, fontSize: 12, fontWeight: "700" },
  save: { minHeight: 48, borderRadius: radius.md, backgroundColor: colors.green, alignItems: "center", justifyContent: "center", marginTop: 18 },
  saveText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  delete: { alignItems: "center", padding: 12, marginTop: 6 },
  deleteText: { color: colors.danger, fontSize: 12, fontWeight: "700" },
  message: { color: colors.green, fontSize: 11, lineHeight: 17, marginTop: 10 }
});
