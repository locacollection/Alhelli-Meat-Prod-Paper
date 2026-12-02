import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { scanAndCropSheetLabels } from "../../lib/barcode-sheet";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../providers/auth-provider";
import { colors, radius, spacing } from "../../theme";
import { analyzeLearning, checkLearningSample, type LearningSample } from "../../lib/barcode-learning-core";

type Profile = {
  id: string;
  item_code: string;
  product_name: string;
  weight_step_grams: number;
  unit_price_fils: number;
  rounding_fils: number;
  barcode_prefix: string;
  pattern_mode: string;
  review_status: string;
  sample_count: number;
  archived_at: string | null;
  updated_at: string;
};
type Example = {
  id: string;
  profile_id: string;
  barcode: string;
  weight_grams: number;
  total_price_fils: number;
  created_at: string;
  verified_from_label?: boolean;
};

const money = (fils: number) => "BD " + (Number(fils || 0) / 1000).toFixed(3);
const weight = (grams: number) => (Number(grams || 0) / 1000).toFixed(3) + " kg";
const statusNames: Record<string, string> = {
  validated: "Validated",
  proposed: "Proposed",
  ambiguous: "Needs review",
  collecting: "Collecting"
};
const statusLabel = (status: string) => statusNames[status] ?? status;

export default function LearningScreen() {
  const { session } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [examples, setExamples] = useState<Example[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newRate, setNewRate] = useState("");
  const [newStep, setNewStep] = useState(5);
  const [newRounding, setNewRounding] = useState(5);
  const [sampleBarcode, setSampleBarcode] = useState("");
  const [sampleWeight, setSampleWeight] = useState("");
  const [sampleTotal, setSampleTotal] = useState("");
  const [savingSample, setSavingSample] = useState(false);
  const [sampleMessage, setSampleMessage] = useState("");
  const [trainingPhotos, setTrainingPhotos] = useState<string[]>([]);
  const [trainingCodes, setTrainingCodes] = useState<Array<{ barcode: string; photoUri: string }>>([]);
  const [trainingScanBusy, setTrainingScanBusy] = useState(false);

  const loadProfiles = useCallback(async (manual = false) => {
    if (!supabase || !session?.user?.id) {
      setProfiles([]);
      setExamples([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [profileResult, exampleResult] = await Promise.all([
        supabase.from("barcode_learning_profiles")
          .select("id,item_code,product_name,weight_step_grams,unit_price_fils,rounding_fils,barcode_prefix,pattern_mode,review_status,sample_count,archived_at,updated_at")
          .eq("owner_id", session.user.id)
          .order("archived_at", { ascending: true, nullsFirst: true })
          .order("product_name", { ascending: true }),
        supabase.from("barcode_learning_examples")
          .select("id,profile_id,barcode,weight_grams,total_price_fils,created_at,verified_from_label")
          .eq("owner_id", session.user.id)
          .order("created_at", { ascending: false })
          .limit(200)
      ]);
      if (profileResult.error) throw profileResult.error;
      if (exampleResult.error) throw exampleResult.error;
      const nextProfiles = (profileResult.data ?? []) as Profile[];
      setProfiles(nextProfiles);
      setExamples((exampleResult.data ?? []) as Example[]);
      setSelectedId(current => nextProfiles.some(p => p.id === current)
        ? current
        : nextProfiles.find(p => !p.archived_at)?.id ?? nextProfiles[0]?.id ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load barcode learning profiles.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.user?.id]);

  useEffect(() => { void loadProfiles(); }, [loadProfiles]);

  const selected = profiles.find(profile => profile.id === selectedId) ?? null;
  const selectedExamples = useMemo(
    () => examples.filter(example => example.profile_id === selectedId),
    [examples, selectedId]
  );
  const activeCount = profiles.filter(profile => !profile.archived_at).length;

  async function createProfile() {
    if (!supabase || !session?.user || creating) return;
    const code = newCode.trim();
    const baseName = newName.trim().replace(/\s+\(\d+\.\d{3} BD\)$/, "");
    const unitPriceFils = Math.round(Number(newRate) * 1000);
    if (!/^[\w -]{1,32}$/.test(code)) { setError("Enter an item/PLU code (up to 32 characters)."); return; }
    if (!baseName || baseName.length > 120) { setError("Enter an item name (up to 120 characters)."); return; }
    if (![1, 2, 5, 10].includes(newStep)) { setError("Choose a valid weight increment."); return; }
    if (!Number.isInteger(unitPriceFils) || unitPriceFils < 1 || unitPriceFils > 999999) { setError("Enter a unit price between 0.001 and 999.999 BD/kg."); return; }
    if (![1, 5].includes(newRounding)) { setError("Choose 1 or 5 fils rounding."); return; }
    setCreating(true); setError("");
    const suffix = " (" + (unitPriceFils / 1000).toFixed(3) + " BD)";
    const productName = baseName.slice(0, Math.max(1, 120 - suffix.length)) + suffix;
    try {
      const { data, error: insertError } = await supabase.from("barcode_learning_profiles")
        .insert({ item_code: code, product_name: productName, weight_step_grams: newStep, unit_price_fils: unitPriceFils, rounding_fils: newRounding, owner_id: session.user.id })
        .select("id").single();
      if (insertError) throw insertError;
      await loadProfiles();
      setSelectedId(data.id); setShowCreate(false);
      setNewCode(""); setNewName(""); setNewRate("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create learning profile.");
    } finally { setCreating(false); }
  }

  function deleteProfile(profile: Profile) {
    if (!supabase || !session?.user) return;
    const db = supabase;
    const ownerId = session.user.id;
    Alert.alert("Delete learning profile?", "This permanently removes the profile, its saved label examples, and any recipes that use it. Saved production papers remain unchanged.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        try {
          const { data: recipeRows, error: recipeReadError } = await supabase
            .from("meat_production_recipes")
            .select("id,issue_profile_id,output_profile_ids")
            .eq("owner_id", ownerId);
          if (recipeReadError) throw recipeReadError;
          const affected = (recipeRows ?? []).filter((recipe: { id: string; issue_profile_id: string; output_profile_ids: string[] | null }) =>
            recipe.issue_profile_id === profile.id || (recipe.output_profile_ids ?? []).includes(profile.id)
          );
          for (const recipe of affected) {
            const { error } = await db.from("meat_production_recipes")
              .delete().eq("id", recipe.id).eq("owner_id", ownerId);
            if (error) throw error;
          }
          const { error: examplesError } = await db.from("barcode_learning_examples")
            .delete().eq("profile_id", profile.id).eq("owner_id", ownerId);
          if (examplesError) throw examplesError;
          const { error: profileError } = await db.from("barcode_learning_profiles")
            .delete().eq("id", profile.id).eq("owner_id", ownerId);
          if (profileError) throw profileError;
          setSampleMessage("Profile deleted.");
          setSelectedId(current => current === profile.id ? "" : current);
          await loadProfiles(true);
        } catch (e) {
          setError(e instanceof Error ? e.message : "Could not delete this profile.");
        }
      }}
    ]);
  }

  function parseMilliAmount(value: string): number | null {
    const raw = value.trim().replace(",", ".");
    if (!/^\d{1,3}(?:\.\d{1,3})?$/.test(raw)) return null;
    const [whole, fraction = ""] = raw.split(".");
    const result = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
    return Number.isSafeInteger(result) ? result : null;
  }

  async function scanTrainingPhotos() {
    if (trainingScanBusy) return;
    setTrainingScanBusy(true); setSampleMessage("Select label photographs…");
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsEditing: false, allowsMultipleSelection: true, selectionLimit: 20 });
      if (result.canceled || !result.assets?.length) { setSampleMessage(""); return; }
      setTrainingPhotos(result.assets.map(asset => asset.uri));
      const candidates: Array<{ barcode: string; photoUri: string }> = [];
      for (let i=0;i<result.assets.length;i++) {
        const asset=result.assets[i];
        setSampleMessage("Scanning training photo "+(i+1)+" of "+result.assets.length+"…");
        const detected = await scanAndCropSheetLabels(asset.uri, asset.width, asset.height);
        for (const item of detected) candidates.push({ barcode: item.barcode, photoUri: item.photoUri });
      }
      setTrainingCodes(candidates);
      setSampleBarcode(candidates[0]?.barcode ?? "");
      setSampleMessage(candidates.length ? candidates.length+" barcode(s) found. Select one, then enter its printed weight and total price to save a confirmed training sample." : "No EAN-13 barcodes found in those photos.");
    } catch(e) { setSampleMessage(e instanceof Error ? e.message : "Photo scan failed."); }
    finally { setTrainingScanBusy(false); }
  }

  async function saveTrainingExample() {
    if (!supabase || !session?.user || !selected || savingSample) return;
    if (selected.archived_at) { setSampleMessage("This is a previous price profile. Select the current profile to add new examples."); return; }
    const grams = parseMilliAmount(sampleWeight);
    const total = parseMilliAmount(sampleTotal);
    if (grams === null || total === null) { setSampleMessage("Enter the printed weight and total price using three decimal places."); return; }
    const candidate: LearningSample = { barcode: sampleBarcode.trim(), weight_grams: grams, total_price_fils: total };
    const checked = checkLearningSample(candidate, selected);
    if (!checked.ok) { setSampleMessage(checked.reason); return; }
    if (selectedExamples.some(item => item.barcode === checked.barcode &&
      item.weight_grams === checked.weight && item.total_price_fils === checked.price)) {
      setSampleMessage("This exact training label is already saved.");
      return;
    }
    setSavingSample(true); setSampleMessage("Saving confirmed label…");
    try {
      const record = {
        owner_id: session.user.id,
        profile_id: selected.id,
        barcode: checked.barcode,
        weight_grams: checked.weight,
        total_price_fils: checked.price,
        verified_from_label: true
      };
      const { error: insertError } = await supabase.from("barcode_learning_examples").insert(record);
      if (insertError) throw insertError;
      const allSamples: LearningSample[] = [
        ...selectedExamples.map(item => ({
          barcode: item.barcode,
          weight_grams: Number(item.weight_grams),
          total_price_fils: Number(item.total_price_fils)
        })),
        { barcode: checked.barcode, weight_grams: checked.weight, total_price_fils: checked.price }
      ];
      const analysis = analyzeLearning(allSamples, selected);
      const { error: updateError } = await supabase.from("barcode_learning_profiles")
        .update({
          barcode_prefix: analysis.barcode_prefix,
          pattern_mode: analysis.mode,
          review_status: analysis.status,
          sample_count: allSamples.length,
          updated_at: new Date().toISOString()
        })
        .eq("id", selected.id)
        .eq("owner_id", session.user.id);
      if (updateError) throw updateError;
      setSampleBarcode(""); setSampleWeight(""); setSampleTotal("");
      setSampleMessage("Label saved. " + (analysis.error || (analysis.status === "validated"
        ? "Pattern validated using " + analysis.holdout_count + " holdout sample(s)."
        : "Training status: " + statusLabel(analysis.status) + ".")));
      await loadProfiles(true);
    } catch (e) {
      setSampleMessage(e instanceof Error ? e.message : "Could not save the training label.");
    } finally { setSavingSample(false); }
  }

  async function handleSignIn() {
    if (!supabase) return;
    setSigningIn(true);
    setError("");
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password
    });
    setSigningIn(false);
    if (signInError) setError(signInError.message);
    else setPassword("");
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>ALHELLI • MEAT PRODUCTION</Text>
      <View style={styles.headingRow}>
        <View style={styles.icon}><Ionicons name="barcode-outline" size={25} color={colors.green} /></View>
        <Pressable onPress={() => void loadProfiles(true)} disabled={loading || refreshing} style={styles.refresh}>
          {refreshing ? <ActivityIndicator size="small" color={colors.green} /> : <Ionicons name="refresh" size={19} color={colors.green} />}
          <Text style={styles.refreshText}>Refresh</Text>
        </Pressable>
      </View>
      <Text style={styles.title}>Learning Profiles</Text>
      <Text style={styles.description}>Your saved barcode patterns and the real label samples used to train each profile.</Text>

      {!session?.user ? (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Sign in to view your profiles</Text>
          <Text style={styles.panelText}>Use the same Alhelli account that you use on the website. Your saved profiles will load from Supabase.</Text>
          <TextInput value={email} onChangeText={setEmail} placeholder="Email address" placeholderTextColor={colors.muted} autoCapitalize="none" keyboardType="email-address" style={styles.input} />
          <TextInput value={password} onChangeText={setPassword} placeholder="Password" placeholderTextColor={colors.muted} secureTextEntry style={styles.input} />
          <Pressable onPress={handleSignIn} disabled={signingIn || !email.trim() || !password} style={[styles.primaryButton, (signingIn || !email.trim() || !password) && styles.disabled]}>
            {signingIn ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Sign in</Text>}
          </Pressable>
          {!!error && <Text style={styles.error}>{error}</Text>}
        </View>
      ) : (
        <>
          <View style={styles.summary}>
            <View style={styles.summaryCell}>
              <Text style={styles.summaryNumber}>{activeCount}</Text>
              <Text style={styles.summaryLabel}>ACTIVE PROFILES</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryCell}>
              <Text style={styles.summaryNumber}>{examples.length}</Text>
              <Text style={styles.summaryLabel}>SAVED SAMPLES</Text>
            </View>
          </View>

          {loading ? (
            <View style={styles.loading}><ActivityIndicator color={colors.green} /><Text style={styles.panelText}>Loading your saved profiles…</Text></View>
          ) : error ? (
            <View style={styles.panel}><Text style={styles.error}>{error}</Text><Pressable onPress={() => void loadProfiles(true)}><Text style={styles.link}>Try again</Text></Pressable></View>
          ) : profiles.length === 0 ? (
            <View style={styles.panel}>
              <Text style={styles.panelTitle}>No profiles found</Text>
              <Text style={styles.panelText}>Create your first barcode learning profile to start training.</Text>
              <Pressable onPress={() => setShowCreate(v => !v)} style={styles.primaryButton}><Text style={styles.primaryButtonText}>{showCreate ? "Close" : "Create new profile +"}</Text></Pressable>
              {showCreate && (
                <>
                  <TextInput value={newCode} onChangeText={setNewCode} placeholder="Item code / PLU" placeholderTextColor={colors.muted} style={styles.input} maxLength={32} />
                  <TextInput value={newName} onChangeText={setNewName} placeholder="Product name" placeholderTextColor={colors.muted} style={styles.input} maxLength={120} />
                  <TextInput value={newRate} onChangeText={setNewRate} placeholder="Unit price (BD/kg), e.g. 4.500" placeholderTextColor={colors.muted} keyboardType="decimal-pad" style={styles.input} />
                  <Text style={styles.formLabel}>Weight increment</Text>
                  <View style={styles.choiceRow}>{[1, 2, 5, 10].map(step => <Pressable key={step} onPress={() => setNewStep(step)} style={[styles.choice, newStep === step && styles.choiceActive]}><Text style={[styles.choiceText, newStep === step && styles.choiceTextActive]}>{step} g</Text></Pressable>)}</View>
                  <Text style={styles.formLabel}>Price rounding</Text>
                  <View style={styles.choiceRow}>{[1, 5].map(rounding => <Pressable key={rounding} onPress={() => setNewRounding(rounding)} style={[styles.choice, newRounding === rounding && styles.choiceActive]}><Text style={[styles.choiceText, newRounding === rounding && styles.choiceTextActive]}>{rounding} fils</Text></Pressable>)}</View>
                  <Pressable onPress={() => void createProfile()} disabled={creating} style={styles.primaryButton}>{creating ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Create learning profile</Text>}</Pressable>
                  {!!error && <Text style={styles.error}>{error}</Text>}
                </>
              )}
            </View>
          ) : (
            <>
              <View style={styles.createHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionTitle}>Saved profiles</Text>
                  <Text style={styles.sectionSub}>Create a new item or open an existing profile.</Text>
                </View>
                <Pressable onPress={() => { setShowCreate(v => !v); setError(""); }} style={styles.addButton}>
                  <Ionicons name={showCreate ? "close" : "add"} size={18} color="#FFFFFF" />
                  <Text style={styles.addButtonText}>{showCreate ? "Close" : "Create"}</Text>
                </Pressable>
              </View>
              {showCreate && (
                <View style={styles.panel}>
                  <Text style={styles.panelTitle}>Create New Learning Profile</Text>
                  <Text style={styles.panelText}>Set the PLU, product name, weight increment and unit price. Training labels can be added after creation.</Text>
                  <TextInput value={newCode} onChangeText={setNewCode} placeholder="Item code / PLU" placeholderTextColor={colors.muted} style={styles.input} maxLength={32} />
                  <TextInput value={newName} onChangeText={setNewName} placeholder="Product name" placeholderTextColor={colors.muted} style={styles.input} maxLength={120} />
                  <TextInput value={newRate} onChangeText={setNewRate} placeholder="Unit price (BD/kg), e.g. 4.500" placeholderTextColor={colors.muted} keyboardType="decimal-pad" style={styles.input} />
                  <Text style={styles.formLabel}>Weight increment</Text>
                  <View style={styles.choiceRow}>
                    {[1, 2, 5, 10].map(step => <Pressable key={step} onPress={() => setNewStep(step)} style={[styles.choice, newStep === step && styles.choiceActive]}><Text style={[styles.choiceText, newStep === step && styles.choiceTextActive]}>{step} g</Text></Pressable>)}
                  </View>
                  <Text style={styles.formLabel}>Price rounding</Text>
                  <View style={styles.choiceRow}>
                    {[1, 5].map(rounding => <Pressable key={rounding} onPress={() => setNewRounding(rounding)} style={[styles.choice, newRounding === rounding && styles.choiceActive]}><Text style={[styles.choiceText, newRounding === rounding && styles.choiceTextActive]}>{rounding} fils</Text></Pressable>)}
                  </View>
                  <Pressable onPress={() => void createProfile()} disabled={creating} style={[styles.primaryButton, creating && styles.disabled]}>
                    {creating ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Create learning profile</Text>}
                  </Pressable>
                  {!!error && <Text style={styles.error}>{error}</Text>}
                </View>
              )}
              <Text style={styles.sectionSub}>Select a profile to inspect its saved label examples.</Text>
              {profiles.map(profile => {
                const count = examples.filter(example => example.profile_id === profile.id).length;
                const active = profile.id === selectedId;
                return (
                  <Pressable key={profile.id} onPress={() => setSelectedId(profile.id)} style={[styles.profileCard, active && styles.profileSelected, profile.archived_at && styles.archivedCard]}>
                    <View style={styles.profileTop}>
                      <View style={styles.productIcon}><Ionicons name="pricetag-outline" size={19} color={colors.green} /></View>
                      <View style={styles.profileNameWrap}>
                        <Text style={styles.productName}>{profile.product_name}</Text>
                        <Text style={styles.productCode}>Item code {profile.item_code} · {money(profile.unit_price_fils)}/kg</Text>
                      </View>
                      <Ionicons name={active ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                    </View>
                    <View style={styles.metaRow}>
                      <View style={[styles.statusPill, profile.review_status === "validated" ? styles.statusGood : styles.statusOther]}>
                        <Text style={[styles.statusText, profile.review_status === "validated" ? styles.statusGoodText : styles.statusOtherText]}>{statusLabel(profile.review_status)}</Text>
                      </View>
                      <Text style={styles.sampleCount}>{count} saved sample{count === 1 ? "" : "s"}</Text>
                      {profile.archived_at ? <Text style={styles.archivedText}>Archived</Text> : null}
                    </View>
                    {active && (
                      <View style={styles.expanded}>
                        <View style={styles.detailGrid}>
                          <View style={styles.detailCell}><Text style={styles.detailLabel}>WEIGHT STEP</Text><Text style={styles.detailValue}>{profile.weight_step_grams} g</Text></View>
                          <View style={styles.detailCell}><Text style={styles.detailLabel}>ROUNDING</Text><Text style={styles.detailValue}>{profile.rounding_fils} fils</Text></View>
                          <View style={styles.detailCell}><Text style={styles.detailLabel}>BARCODE PREFIX</Text><Text style={styles.detailValue}>{profile.barcode_prefix || "Not set"}</Text></View>
                          <View style={styles.detailCell}><Text style={styles.detailLabel}>PATTERN</Text><Text style={styles.detailValue}>{profile.pattern_mode.replace(/_/g, " ")}</Text></View>
                        </View>
                        <Text style={styles.examplesTitle}>Add a confirmed training label</Text>
                        <Text style={styles.panelText}>Read the barcode, weight and total from one physical sticker. The saved profile price is checked before the example is accepted.</Text>
                        <Pressable onPress={() => void scanTrainingPhotos()} disabled={trainingScanBusy} style={[styles.primaryButton, trainingScanBusy && styles.disabled]}>{trainingScanBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>Select & scan label photos</Text>}</Pressable>
                        {!!trainingPhotos.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 8 }}>{trainingPhotos.map((uri,index)=><Image key={uri+index} source={{uri}} style={{width:100,height:125,borderRadius:10,marginRight:8}} resizeMode="cover" />)}</ScrollView>}
                        {!!trainingCodes.length && (
                          <View style={styles.panel}>
                            <Text style={styles.panelTitle}>Detected barcode labels</Text>
                            {trainingCodes.map((item, index) => (
                              <Pressable
                                key={item.barcode + index}
                                onPress={() => {
                                  setSampleBarcode(item.barcode);
                                  setSampleMessage("Selected " + item.barcode + ". Enter the printed weight and total price below.");
                                }}
                                style={{ padding: 10, borderWidth: 1, borderColor: colors.line, borderRadius: 8, marginTop: 6, flexDirection: "row", alignItems: "center" }}
                              >
                                <Image source={{ uri: item.photoUri }} style={{ width: 58, height: 70, borderRadius: 6, marginRight: 10 }} resizeMode="cover" />
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.panelText}>Label {index + 1}</Text>
                                  <Text style={styles.panelTitle}>{item.barcode}</Text>
                                </View>
                                <Ionicons name={sampleBarcode === item.barcode ? "checkmark-circle" : "chevron-forward"} size={20} color={colors.green} />
                              </Pressable>
                            ))}
                          </View>
                        )}
                        <TextInput value={sampleBarcode} onChangeText={value => { setSampleBarcode(value.replace(/\D/g, "").slice(0, 13)); setSampleMessage(""); }} placeholder="13-digit EAN-13 barcode" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={13} style={styles.input} />
                        <TextInput value={sampleWeight} onChangeText={value => { setSampleWeight(value); setSampleMessage(""); }} placeholder="Printed weight (kg), e.g. 0.690" placeholderTextColor={colors.muted} keyboardType="decimal-pad" style={styles.input} />
                        <TextInput value={sampleTotal} onChangeText={value => { setSampleTotal(value); setSampleMessage(""); }} placeholder="Printed total (BD), e.g. 3.105" placeholderTextColor={colors.muted} keyboardType="decimal-pad" style={styles.input} />
                        <Pressable onPress={() => void saveTrainingExample()} disabled={savingSample || !!profile.archived_at} style={[styles.primaryButton, (savingSample || !!profile.archived_at) && styles.disabled]}>
                          {savingSample ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Confirm & save training label</Text>}
                        </Pressable>
                        {!!sampleMessage && <Text style={sampleMessage.startsWith("Label saved") ? styles.success : styles.error}>{sampleMessage}</Text>}
                        <Text style={styles.examplesTitle}>Saved label examples</Text>
                        {selectedExamples.length === 0 ? (
                          <Text style={styles.panelText}>No saved examples for this profile yet.</Text>
                        ) : selectedExamples.map(example => (
                          <View key={example.id} style={styles.exampleRow}>
                            <View style={styles.exampleIcon}><Ionicons name="barcode" size={17} color={colors.green} /></View>
                            <View style={styles.exampleMain}>
                              <Text style={styles.exampleBarcode}>{example.barcode}</Text>
                              <Text style={styles.exampleMeta}>{weight(example.weight_grams)} · {money(example.total_price_fils)}{example.verified_from_label ? " · Confirmed" : ""}</Text>
                            </View>
                          </View>
                        ))}
                        <Pressable onPress={() => deleteProfile(profile)} style={styles.deleteProfileButton}>
                          <Ionicons name="trash-outline" size={16} color={colors.danger} /><Text style={styles.deleteProfileText}>Delete profile</Text>
                        </Pressable>
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </>
          )}
        </>
      )}
      <Text style={styles.footer}>Manage saved barcode profiles and their confirmed training examples.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 58, paddingBottom: 36 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1.4, marginBottom: 22 },
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  icon: { width: 54, height: 54, borderRadius: 17, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center", marginBottom: 18 },
  refresh: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, marginBottom: 18 },
  refreshText: { color: colors.green, fontSize: 12, fontWeight: "700" },
  createHeader: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  addButton: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: colors.green, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10 },
  addButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  formLabel: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 14, marginBottom: 7 },
  choiceRow: { flexDirection: "row", gap: 8 },
  choice: { flex: 1, alignItems: "center", paddingVertical: 10, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, backgroundColor: colors.canvas },
  choiceActive: { backgroundColor: colors.greenSoft, borderColor: colors.green },
  choiceText: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  choiceTextActive: { color: colors.green },
  title: { color: colors.ink, fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5 },
  description: { color: colors.muted, fontSize: 14, lineHeight: 22, marginTop: 10, marginBottom: 22 },
  summary: { flexDirection: "row", alignItems: "center", padding: 17, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, marginBottom: 25 },
  summaryCell: { flex: 1, alignItems: "center" },
  summaryNumber: { color: colors.ink, fontSize: 25, fontWeight: "800" },
  summaryLabel: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 0.8, marginTop: 4 },
  summaryDivider: { width: 1, height: 38, backgroundColor: colors.line },
  sectionTitle: { color: colors.ink, fontSize: 19, fontWeight: "700" },
  sectionSub: { color: colors.muted, fontSize: 12, marginTop: 5, marginBottom: 13 },
  profileCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: 15, marginBottom: 11 },
  profileSelected: { borderColor: colors.green, borderWidth: 1.5 },
  archivedCard: { opacity: 0.7 },
  profileTop: { flexDirection: "row", alignItems: "center", gap: 11 },
  productIcon: { width: 39, height: 39, borderRadius: 12, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  profileNameWrap: { flex: 1 },
  productName: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  productCode: { color: colors.muted, fontSize: 11, marginTop: 4 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, flexWrap: "wrap" },
  statusPill: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.pill },
  statusGood: { backgroundColor: colors.greenSoft },
  statusOther: { backgroundColor: colors.canvas },
  statusText: { fontSize: 10, fontWeight: "700" },
  statusGoodText: { color: colors.green },
  statusOtherText: { color: colors.muted },
  sampleCount: { color: colors.muted, fontSize: 10 },
  archivedText: { color: colors.danger, fontSize: 10, fontWeight: "700" },
  expanded: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 14, paddingTop: 14 },
  deleteProfileButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderWidth: 1, borderColor: colors.danger, borderRadius: radius.md, minHeight: 44, marginTop: 18 },
  deleteProfileText: { color: colors.danger, fontSize: 12, fontWeight: "800" },
  detailGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 13 },
  detailCell: { width: "50%" },
  detailLabel: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 0.7 },
  detailValue: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 4, textTransform: "capitalize" },
  examplesTitle: { color: colors.ink, fontSize: 13, fontWeight: "700", marginTop: 18, marginBottom: 8 },
  exampleRow: { flexDirection: "row", alignItems: "center", paddingVertical: 9, borderTopWidth: 1, borderTopColor: colors.line, gap: 10 },
  exampleIcon: { width: 31, height: 31, borderRadius: 10, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  exampleMain: { flex: 1 },
  exampleBarcode: { color: colors.ink, fontSize: 12, fontWeight: "700", letterSpacing: 0.5 },
  exampleMeta: { color: colors.muted, fontSize: 10, marginTop: 3 },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 18 },
  panelTitle: { color: colors.ink, fontSize: 15, fontWeight: "700", marginBottom: 8 },
  panelText: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  input: { backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, color: colors.ink, fontSize: 14, paddingHorizontal: 13, paddingVertical: 12, marginTop: 12 },
  primaryButton: { backgroundColor: colors.green, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingVertical: 13, marginTop: 14, minHeight: 46 },
  primaryButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  disabled: { opacity: 0.5 },
  error: { color: colors.danger, fontSize: 12, lineHeight: 18, marginTop: 10 },
  success: { color: colors.green, fontSize: 12, lineHeight: 18, marginTop: 10 },
  link: { color: colors.green, fontSize: 12, fontWeight: "700", marginTop: 10 },
  loading: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 22 },
  footer: { color: colors.muted, fontSize: 9, fontWeight: "700", letterSpacing: 0.6, textAlign: "center", marginTop: 24 }
});
