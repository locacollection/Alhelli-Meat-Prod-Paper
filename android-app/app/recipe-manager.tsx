import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../lib/supabase";
import { useAuth } from "../providers/auth-provider";
import { colors, radius, spacing, type } from "../theme";
import { AlhelliSeal } from "../components/AlhelliSeal";
import { cleanRecipeProductName as cleanProductName, preferredRecipeProfiles, resolveRecipeProfiles, type RecipeProfile } from "../lib/recipe-profiles";

type Profile = RecipeProfile;
type Recipe = { id: string; name: string; issue_profile_id: string; output_profile_ids: string[]; updated_at?: string };
const price = (fils: number) => (Number(fils || 0) / 1000).toFixed(3) + " BD";

export default function RecipeManagerScreen() {
  const insets = useSafeAreaInsets();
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
  const [screen, setScreen] = useState<"list" | "editor">("list");
  const [step, setStep] = useState<"details" | "input" | "outputs">("details");

  const load = useCallback(async () => {
    if (!supabase || !session?.user) { setProfiles([]); setRecipes([]); setLoading(false); return; }
    setLoading(true); setMessage("");
    try {
      const [p, r] = await Promise.all([
        supabase.from("barcode_learning_profiles").select("id,item_code,product_name,unit_price_fils,weight_step_grams,rounding_fils,barcode_prefix,pattern_mode,review_status,archived_at,price_version,created_at").eq("owner_id", session.user.id).order("created_at", { ascending: true }),
        supabase.from("meat_production_recipes").select("id,name,issue_profile_id,output_profile_ids,updated_at").eq("owner_id", session.user.id).order("updated_at", { ascending: false })
      ]);
      if (p.error) throw p.error;
      if (r.error) throw r.error;
      setProfiles((p.data ?? []) as Profile[]);
      setRecipes((r.data ?? []) as Recipe[]);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not load recipes and profiles."); }
    finally { setLoading(false); }
  }, [session?.user?.id]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const productProfiles = useMemo(() => preferredRecipeProfiles(profiles), [profiles]);
  const issue = profiles.find(p => p.id === issueId);
  const eligibleOutputs = productProfiles.filter(p => !issue || String(p.item_code) !== String(issue.item_code));
  const trainingOnlyCount = new Set(profiles.filter(profile =>
    !productProfiles.some(ready => String(ready.item_code) === String(profile.item_code))
  ).map(profile => String(profile.item_code))).size;
  const unavailableOutputs = outputIds.filter(id => {
    const saved = profiles.find(profile => profile.id === id);
    return !saved || !eligibleOutputs.some(profile => String(profile.item_code) === String(saved.item_code));
  });
  const selectedOutputCodes = new Set(outputIds.map(id => profiles.find(profile => profile.id === id)?.item_code));
  function startNew() { setActiveId(""); setName(""); setIssueId(""); setOutputIds([]); setMessage(""); setStep("details"); setScreen("editor"); }
  function chooseRecipe(recipe: Recipe) {
    const resolveLatest = (id: string) => {
      const saved = profiles.find(profile => profile.id === id);
      if (!saved) return id;
      return productProfiles.find(profile => String(profile.item_code) === String(saved.item_code))?.id ?? id;
    };
    setActiveId(recipe.id); setName(recipe.name); setIssueId(resolveLatest(recipe.issue_profile_id));
    setOutputIds([...new Set((recipe.output_profile_ids ?? []).map(resolveLatest))]); setMessage(resolveRecipeProfiles(recipe, profiles).errors.join(" ")); setStep("details"); setScreen("editor");
  }
  function toggleOutput(id: string) {
    const code = profiles.find(profile => profile.id === id)?.item_code;
    setOutputIds(current => {
      const matches = (saved: string) => saved === id || (code !== undefined && profiles.find(profile => profile.id === saved)?.item_code === code);
      return current.some(matches) ? current.filter(saved => !matches(saved)) : [...current, id];
    });
  }
  async function save() {
    if (!supabase || !session?.user || saving) return;
    const recipeName = name.trim();
    if (!recipeName) { setMessage("Enter a recipe name."); return; }
    if (!issueId) { setMessage("Choose the Recipe Issue input product."); return; }
    if (!outputIds.length) { setMessage("Select at least one Recipe GRN output product."); return; }
    const resolved = resolveRecipeProfiles({ issue_profile_id: issueId, output_profile_ids: outputIds }, profiles);
    if (resolved.errors.length || !resolved.issue) {
      setMessage(resolved.errors.join(" ") || "Choose a verified input product.");
      return;
    }
    setSaving(true); setMessage("");
    const payload = { name: recipeName, issue_profile_id: resolved.issue.id, output_profile_ids: resolved.outputs.map(output => output.id), owner_id: session.user.id, updated_at: new Date().toISOString() };
    try {
      const result = activeId
        ? await supabase.from("meat_production_recipes").update(payload).eq("id", activeId).eq("owner_id", session.user.id).select("id").single()
        : await supabase.from("meat_production_recipes").insert(payload).select("id").single();
      if (result.error) throw result.error;
      await load();
      setActiveId(result.data.id);
      setMessage("Recipe saved. It is now available in Production Paper.");
      setScreen("list");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not save recipe."); }
    finally { setSaving(false); }
  }
  function remove() {
    const db = supabase;
    if (!db || !activeId || !session?.user?.id) return;
    const ownerId = session.user.id;
    Alert.alert("Delete recipe?", "This removes the recipe configuration. Saved production papers are not deleted.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        const { error } = await db.from("meat_production_recipes").delete().eq("id", activeId).eq("owner_id", ownerId);
        if (error) { setMessage(error.message); return; }
        await load(); setActiveId(""); setScreen("list"); setMessage("Recipe deleted.");
      }}
    ]);
  }

  return (
    <ScrollView style={[styles.page, { marginTop: insets.top }]} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.top}>
        <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="arrow-back" size={18} color={colors.brand}/></Pressable>
        <AlhelliSeal/>
        <View style={{flex:1}}><Text style={styles.eyebrow}>ALHELLI  /  RECIPE REGISTER</Text><Text style={styles.title}>Recipe book</Text></View>
        <Pressable onPress={() => void load()}><Ionicons name="refresh" size={19} color={colors.brand}/></Pressable>
      </View>
      <Text style={styles.description}>Choose products with active verified barcode prices. Archived prices stay in Barcode Learning and are excluded from production.</Text>
      {!session?.user ? <View style={styles.panel}><Text style={styles.panelTitle}>Sign in required</Text><Text style={styles.body}>Sign in from the Learning tab with the same account used on the website.</Text></View> : loading ? <ActivityIndicator color={colors.green} /> : (
        <>
          {screen === "list" ? (
            <View style={styles.panel}>
              <View style={styles.panelHead}>
                <View><Text style={styles.panelTitle}>Your saved recipes</Text><Text style={styles.body}>Open a recipe to review or edit it.</Text></View>
                <Pressable onPress={() => void load()} hitSlop={10}><Ionicons name="refresh" size={20} color={colors.green} /></Pressable>
              </View>
              {recipes.length === 0 ? (
                <View style={styles.emptyState}><Ionicons name="book-outline" size={34} color={colors.muted} /><Text style={styles.recipeName}>No recipes yet</Text><Text style={styles.body}>Create your first recipe to use it in Production Paper.</Text></View>
              ) : recipes.map(recipe => {
                const ready = resolveRecipeProfiles(recipe, profiles);
                return <Pressable key={recipe.id} onPress={() => chooseRecipe(recipe)} style={styles.recipeRow}>
                  <View style={styles.recipeIcon}><Ionicons name="restaurant-outline" size={18} color={colors.green} /></View>
                  <View style={{ flex: 1 }}><Text style={styles.recipeName}>{recipe.name}</Text><Text style={styles.small}>{ready.issue ? cleanProductName(ready.issue.product_name) : "Input needs review"} · {ready.outputs.length} verified output product{ready.outputs.length === 1 ? "" : "s"}</Text><Text style={[styles.small, { color: ready.errors.length ? colors.muted : colors.green }]}>{ready.errors.length ? "Needs review · " + ready.errors[0] : "Ready for production"}</Text></View>
                  <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                </Pressable>;
              })}
              <Pressable onPress={startNew} style={styles.newRecipeButton}><Ionicons name="add-circle" size={20} color="#fff" /><Text style={styles.saveText}>New recipe</Text></Pressable>
              {!!message && <Text style={styles.message}>{message}</Text>}
            </View>
          ) : (
            <View style={styles.panel}>
              <View style={styles.panelHead}>
                <Pressable onPress={() => { setScreen("list"); setMessage(""); }} style={styles.backStep}><Ionicons name="arrow-back" size={18} color={colors.green} /><Text style={styles.link}>Saved recipes</Text></Pressable>
                {activeId ? <Pressable onPress={remove}><Text style={styles.deleteText}>Delete</Text></Pressable> : null}
              </View>
              <Text style={styles.panelTitle}>{activeId ? "Edit recipe" : "Create a recipe"}</Text>
              <Text style={styles.stepIndicator}>{step === "details" ? "STEP 1 OF 3 · RECIPE DETAILS" : step === "input" ? "STEP 2 OF 3 · INPUT PRODUCT" : "STEP 3 OF 3 · OUTPUT PRODUCTS"}</Text>
              {step === "details" ? <>
                <Text style={styles.fieldLabel}>Recipe name</Text>
                <TextInput value={name} onChangeText={setName} placeholder="e.g. Arabic Beef Production" placeholderTextColor={colors.muted} style={styles.input} maxLength={120} />
                <Text style={styles.body}>Give this production recipe a clear name.</Text>
                <Pressable onPress={() => name.trim() ? setStep("input") : setMessage("Enter a recipe name first.")} style={styles.save}><Text style={styles.saveText}>Continue to input product</Text></Pressable>
              </> : null}
              {step === "input" ? <>
                <Text style={styles.body}>Choose a verified raw product to issue into production.</Text>
                {trainingOnlyCount > 0 && <Text style={styles.small}>{trainingOnlyCount} product{trainingOnlyCount === 1 ? "" : "s"} need an active verified price. Train or restore one in Barcode Learning.</Text>}
                {!productProfiles.length && <Text style={styles.message}>Train or restore an active verified price in Barcode Learning, then return here.</Text>}
                {!!issueId && !productProfiles.some(profile => String(profile.item_code) === String(issue?.item_code)) && <Text style={styles.message}>The saved input is no longer ready. Select a verified replacement.</Text>}
                {productProfiles.map(profile => (
                  <Pressable key={profile.id} onPress={() => { setIssueId(profile.id); setOutputIds(ids => ids.filter(id => profiles.find(p => p.id === id)?.item_code !== profile.item_code)); }} style={[styles.option, String(issue?.item_code) === String(profile.item_code) && styles.optionSelected]}>
                    <View style={{ flex: 1 }}><Text style={styles.optionName}>{cleanProductName(profile.product_name)}</Text><Text style={styles.small}>PLU {profile.item_code} · {price(profile.unit_price_fils)}/kg · Active verified price</Text></View>
                    {String(issue?.item_code) === String(profile.item_code) && <Ionicons name="checkmark-circle" size={20} color={colors.green} />}
                  </Pressable>
                ))}
                <View style={styles.stepActions}><Pressable onPress={() => setStep("details")} style={styles.secondaryStep}><Text style={styles.secondaryText}>Back</Text></Pressable><Pressable onPress={() => productProfiles.some(profile => String(profile.item_code) === String(issue?.item_code)) ? setStep("outputs") : setMessage("Select a verified input product.")} style={styles.nextStep}><Text style={styles.saveText}>Choose outputs</Text></Pressable></View>
              </> : null}
              {step === "outputs" ? <>
                <Text style={styles.body}>Select the finished products made from {issue ? cleanProductName(issue.product_name) : "the input product"}. Price variants of the input PLU are excluded.</Text>
                {unavailableOutputs.map(id => (
                  <View key={id} style={styles.option}>
                    <View style={{ flex: 1 }}><Text style={styles.optionName}>{profiles.find(profile => profile.id === id)?.product_name ?? "Missing output profile"}</Text><Text style={styles.small}>Restore or train an active verified price for this output, or remove it from this recipe.</Text></View>
                    <Pressable onPress={() => setOutputIds(ids => ids.filter(saved => saved !== id))}><Text style={styles.deleteText}>Remove</Text></Pressable>
                  </View>
                ))}
                {!eligibleOutputs.length && <Text style={styles.message}>No verified outputs are available for this recipe.</Text>}
                {eligibleOutputs.map(profile => {
                  const checked = selectedOutputCodes.has(profile.item_code);
                  return <Pressable key={profile.id} onPress={() => toggleOutput(profile.id)} style={styles.option}><Ionicons name={checked ? "checkbox" : "square-outline"} size={21} color={checked ? colors.green : colors.muted} /><View style={{ flex: 1 }}><Text style={styles.optionName}>{cleanProductName(profile.product_name)}</Text><Text style={styles.small}>PLU {profile.item_code} · {price(profile.unit_price_fils)}/kg · Active verified price</Text></View></Pressable>;
                })}
                <View style={styles.stepActions}><Pressable onPress={() => setStep("input")} style={styles.secondaryStep}><Text style={styles.secondaryText}>Back</Text></Pressable><Pressable onPress={() => void save()} disabled={saving} style={[styles.nextStep, saving && { opacity: 0.6 }]}>{saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>{activeId ? "Update recipe" : "Save recipe"}</Text>}</Pressable></View>
              </> : null}
              {!!message && <Text style={styles.message}>{message}</Text>}
            </View>
          )}        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 20, paddingBottom: 40 },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  back: { width: 30, height: 30, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  eyebrow: { color: colors.brand, fontSize: 8, fontWeight: "900", letterSpacing: 1.1 },
  title: { color: colors.ink, fontFamily: type.display, fontSize: 24, fontWeight: "700", marginTop: 3 },
  description: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 14, marginBottom: 18 },
  panel: { backgroundColor: colors.surface, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderColor: colors.line, borderRadius: 0, padding: 14, marginBottom: 13 },
  panelHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  emptyState: { alignItems: "center", paddingVertical: 26 },
  recipeIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center", marginRight: 11 },
  newRecipeButton: { minHeight: 50, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8, marginTop: 16 },
  stepIndicator: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1, marginTop: 14 },
  backStep: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepActions: { flexDirection: "row", gap: 9, marginTop: 18 },
  secondaryStep: { flex: 1, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  secondaryText: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  nextStep: { flex: 1.5, minHeight: 48, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  panelTitle: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  body: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 6, marginBottom: 8 },
  link: { color: colors.green, fontSize: 12, fontWeight: "800" },
  recipeRow: { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.line },
  selectedRow: { backgroundColor: colors.greenSoft, marginHorizontal: -7, paddingHorizontal: 7, borderRadius: 9 },
  recipeName: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  small: { color: colors.muted, fontSize: 10, marginTop: 3 },
  fieldLabel: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 15, marginBottom: 7 },
  input: { minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: 0, paddingHorizontal: 12, color: colors.ink, fontSize: 13, backgroundColor: "#FFFDF7" },
  option: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.line },
  optionSelected: { backgroundColor: colors.greenSoft, marginHorizontal: -6, paddingHorizontal: 6, borderRadius: 9 },
  optionName: { color: colors.ink, fontSize: 12, fontWeight: "700" },
  save: { minHeight: 48, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginTop: 18 },
  saveText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  delete: { alignItems: "center", padding: 12, marginTop: 6 },
  deleteText: { color: colors.danger, fontSize: 12, fontWeight: "700" },
  message: { color: colors.green, fontSize: 11, lineHeight: 17, marginTop: 10 }
});
