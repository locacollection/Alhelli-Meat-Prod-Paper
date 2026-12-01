import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Animated, Image, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import BarcodeScanning from "@react-native-ml-kit/barcode-scanning";

import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../providers/auth-provider";
import {
  calculateProduction, decodeBarcode, formatKg, formatMoney, inferOutputValues, verifyProductionLabel,
  type LabelEntry, type ProductionRecipe, type RecipeProduct
} from "../../lib/production-core";
import { colors, radius, spacing } from "../../theme";
import { buildProductionPaperHtml, buildProductionPaperPayload, type ProductionPaperDetails } from "../../lib/production-paper";

type ProfileRow = {
  id: string; item_code: string; product_name: string; unit_price_fils: number;
};
type RecipeRow = {
  id: string; name: string; issue_profile_id: string; output_profile_ids: string[];
};


const field = (value: string) => value.trim();
const todayDate = () => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
};

async function scanSheetBarcodes(uri: string, imageWidth: number, imageHeight: number): Promise<string[]> {
  const collect = (items: Array<{ format: number; rawValue?: string; displayValue?: string; value?: string }>) => {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (item.format !== 32) continue;
      const code = String(item.rawValue || item.displayValue || item.value || "").replace(/\s/g, "");
      if (/^\d{13}$/.test(code)) counts.set(code, (counts.get(code) || 0) + 1);
    }
    return counts;
  };
  const passes: Map<string, number>[] = [];
  passes.push(collect(await BarcodeScanning.scan(uri)));
  if (imageWidth > 0 && imageHeight > 0) {
    for (const grid of [2, 3]) {
      const counts = new Map<string, number>();
      for (let row = 0; row < grid; row++) {
        for (let column = 0; column < grid; column++) {
          const originX = Math.floor(column * imageWidth / grid);
          const originY = Math.floor(row * imageHeight / grid);
          const width = Math.max(1, Math.ceil((column + 1) * imageWidth / grid) - originX);
          const height = Math.max(1, Math.ceil((row + 1) * imageHeight / grid) - originY);
          try {
            const crop = await ImageManipulator.manipulateAsync(uri, [{
              crop: { originX, originY, width, height }
            }], { compress: 1, format: ImageManipulator.SaveFormat.JPEG });
            const found = collect(await BarcodeScanning.scan(crop.uri));
            for (const [code, count] of found) counts.set(code, (counts.get(code) || 0) + count);
          } catch {
            // Continue scanning the remaining tiles if one crop cannot be read.
          }
        }
      }
      passes.push(counts);
    }
  }
  // The same physical sticker can be seen in the full image and tile passes.
  // Use the largest occurrence count from any one pass to avoid counting it
  // multiple times, while preserving repeated identical stickers in a sheet.
  const maximum = new Map<string, number>();
  for (const pass of passes) {
    for (const [code, count] of pass) maximum.set(code, Math.max(maximum.get(code) || 0, count));
  }
  return [...maximum.entries()].flatMap(([code, count]) => Array.from({ length: count }, () => code));
}

export default function ProductionScreen() {
  const { configured, session } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [loading, setLoading] = useState(false);
  const [recipes, setRecipes] = useState<ProductionRecipe[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const scanLineY = useRef(new Animated.Value(0)).current;
  const sheetScanAnim = useRef(new Animated.Value(0)).current;
  const [scanned, setScanned] = useState(false);
  const [sheetScanning, setSheetScanning] = useState(false);
  const [sheetScanProgress, setSheetScanProgress] = useState({ current: 0, total: 0 });
  const [barcode, setBarcode] = useState("");
  const [weight, setWeight] = useState("");
  const [unit, setUnit] = useState("");
  const [printed, setPrinted] = useState("");
  const [entryKind, setEntryKind] = useState<"normal" | "input">("normal");
  const [batchId, setBatchId] = useState("Input batch 1");
  const [entries, setEntries] = useState<LabelEntry[]>([]);
  const [nextId, setNextId] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [paperDate, setPaperDate] = useState(todayDate());
  const [paperPlant, setPaperPlant] = useState("Seef Arad / Meat");
  const [paperStaff, setPaperStaff] = useState("");
  const [paperReference, setPaperReference] = useState("");
  const [savingPaper, setSavingPaper] = useState(false);
  const [savedPaperId, setSavedPaperId] = useState<string | null>(null);

  const selectedRecipe = recipes.find(r => r.id === selectedId) ?? null;
  const totals = useMemo(
    () => selectedRecipe ? calculateProduction(entries, selectedRecipe) : null,
    [entries, selectedRecipe]
  );

  useEffect(() => {
    if (!sheetScanning) { sheetScanAnim.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(sheetScanAnim, { toValue: 1, duration: 1100, useNativeDriver: true }),
      Animated.timing(sheetScanAnim, { toValue: 0, duration: 1100, useNativeDriver: true })
    ]));
    loop.start(); return () => loop.stop();
  }, [sheetScanning, sheetScanAnim]);

  const loadRecipes = useCallback(async () => {
    if (!supabase || !session?.user) {
      setRecipes([]);
      setSelectedId("");
      setLoading(false);
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const [profileResult, recipeResult] = await Promise.all([
        supabase.from("barcode_learning_profiles")
          .select("id,item_code,product_name,unit_price_fils")
          .eq("owner_id", session.user.id)
          .order("product_name"),
        supabase.from("meat_production_recipes")
          .select("id,name,issue_profile_id,output_profile_ids")
          .order("updated_at", { ascending: false })
      ]);
      if (profileResult.error) throw profileResult.error;
      if (recipeResult.error) throw recipeResult.error;
      const profiles = (profileResult.data ?? []) as ProfileRow[];
      const profileById = new Map(profiles.map(p => [p.id, p]));
      const built: ProductionRecipe[] = ((recipeResult.data ?? []) as RecipeRow[])
        .map(row => {
          const issueProfile = profileById.get(row.issue_profile_id);
          const outputProfiles = (row.output_profile_ids ?? [])
            .map(id => profileById.get(id)).filter((p): p is ProfileRow => Boolean(p));
          if (!issueProfile || outputProfiles.length === 0) return null;
          const products: RecipeProduct[] = [issueProfile, ...outputProfiles].map(p => ({
            code: String(p.item_code), name: p.product_name, rate: Number(p.unit_price_fils)
          }));
          const rates: Record<string, number[]> = {};
          for (const p of products) {
            rates[p.code] = [...new Set(profiles
              .filter(item => String(item.item_code) === p.code)
              .map(item => Number(item.unit_price_fils))
              .filter(n => Number.isInteger(n) && n > 0))];
          }
          return {
            id: row.id, name: row.name,
            issue: products[0], outputs: products.slice(1), rates
          };
        }).filter((r): r is ProductionRecipe => Boolean(r));
      setRecipes(built);
      setSelectedId(current => built.some(r => r.id === current) ? current : built[0]?.id ?? "");
      if (!built.length) setMessage("No usable recipes found. Sign in and create a recipe in Barcode Learning on the existing system.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load production recipes.");
    } finally {
      setLoading(false);
    }
  }, [session?.user?.id]);

  useEffect(() => { void loadRecipes(); }, [loadRecipes]);

  useEffect(() => {
    if (!cameraOpen) { scanLineY.stopAnimation(); scanLineY.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(scanLineY, { toValue: 154, duration: 1450, useNativeDriver: true }),
      Animated.timing(scanLineY, { toValue: 0, duration: 1450, useNativeDriver: true })
    ]));
    loop.start();
    return () => loop.stop();
  }, [cameraOpen, scanLineY]);

  async function handleSignIn() {
    if (!supabase) return;
    setSigningIn(true);
    setMessage("");
    const { error } = await supabase.auth.signInWithPassword({ email: field(email), password });
    setSigningIn(false);
    if (error) setMessage(error.message);
    else setPassword("");
  }

  async function openCamera() {
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        Alert.alert("Camera permission needed", "Allow camera access to scan product barcodes.");
        return;
      }
    }
    setScanned(false);
    setCameraOpen(true);
  }

  function handleBarcodeRead(result: { data: string }) {
    if (scanned) return;
    setScanned(true);
    setBarcode(result.data.replace(/\s/g, ""));
    setCameraOpen(false);
  }

  async function scanSheetPhoto(source: "camera" | "library") {
    if (!selectedRecipe || sheetScanning) return;
    if (entryKind === "input") {
      Alert.alert("Input batch photo scanning", "For input-to-output batches, scan each sticker individually for now. The photo scanner does not yet preserve the physical order of labels.");
      return;
    }
    if (editingId) {
      Alert.alert("Finish label correction", "Save or cancel the current label correction before scanning a sheet.");
      return;
    }
    setSheetScanning(true);
    setSheetScanProgress({ current: 0, total: 0 });
    setMessage("Opening image selection…");
    try {
      let result: ImagePicker.ImagePickerResult;
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          Alert.alert("Camera permission needed", "Allow camera access to photograph a production sheet.");
          return;
        }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1, allowsEditing: true, exif: false });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsEditing: false, exif: false, allowsMultipleSelection: true, selectionLimit: 20 });
      }
      if (result.canceled || !result.assets?.length) { setMessage(""); return; }
      const assets = result.assets;
      setSheetScanProgress({ current: 0, total: assets.length });
      let id = nextId;
      const additions: LabelEntry[] = [];
      let imageBarcodeCount = 0;
      for (let index = 0; index < assets.length; index++) {
        const asset = assets[index];
        setSheetScanProgress({ current: index + 1, total: assets.length });
        setMessage("Scanning photo " + (index + 1) + " of " + assets.length + " for barcodes…");
        const detected = await scanSheetBarcodes(asset.uri, asset.width, asset.height);
        const decoded = detected.map(value => ({ value, result: decodeBarcode(value, selectedRecipe) }));
        imageBarcodeCount += detected.length;
        if (decoded.some(item => !("error" in item.result) && item.result.code === selectedRecipe.issue.code)) continue;
        const valid = decoded.filter(item => !("error" in item.result));
        for (const item of valid) {
          additions.push({
            id: String(id++),
            barcode: item.value,
            ...inferOutputValues(item.value, selectedRecipe),
            kind: "normal",
            sheetId: "",
            confirmed: false,
            photoUri: asset.uri
          });
        }
      }
      if (!additions.length) {
        setMessage(imageBarcodeCount
          ? "No valid recipe output labels were found across the selected photos. Input barcodes are skipped."
          : "No EAN-13 barcodes were detected in the selected photos.");
        return;
      }
      setEntries(current => [...current, ...additions]);
      setNextId(id);
      setSavedPaperId(null);
      const needsEditing = additions.filter(item => !item.weight || !item.unit || !item.printed).length;
      setMessage(additions.length + " label(s) detected across " + assets.length + " photo(s)." +
        (needsEditing ? " " + needsEditing + " have ambiguous barcode-to-weight matches and need manual review." : " Weight and price were derived from barcode data and saved rate history. Review each label before finalizing."));
    } catch (error) {
      setMessage(error instanceof Error ? "Photo scan failed: " + error.message : "Photo scan failed. Use the individual barcode scanner instead.");
    } finally {
      setSheetScanning(false);
      setSheetScanProgress({ current: 0, total: 0 });
    }
  }

  async function attachLabelReference(entry: LabelEntry, source: "camera" | "library") {
    try {
      const result = source === "camera"
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1, allowsEditing: true, exif: false })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1, allowsEditing: true, exif: false });
      if (result.canceled || !result.assets?.[0]?.uri) return;
      const photoUri = result.assets[0].uri;
      setEntries(current => current.map(item => item.id === entry.id ? { ...item, photoUri } : item));
      setSavedPaperId(null);
      setMessage("Label reference attached. Review the cropped sticker image against its barcode and printed values.");
    } catch (error) {
      setMessage(error instanceof Error ? "Could not attach label reference: " + error.message : "Could not attach label reference.");
    }
  }

  function resetLabelFields() {
    setBarcode("");
    setWeight("");
    setUnit("");
    setPrinted("");
    setEditingId(null);
  }

  function addLabel() {
    if (!selectedRecipe) return;
    const decoded = decodeBarcode(barcode, selectedRecipe);
    if ("error" in decoded) { setMessage(decoded.error); return; }
    const kind = decoded.code === selectedRecipe.issue.code ? "input" : entryKind;
    const entry: LabelEntry = {
      id: editingId ?? String(nextId),
      barcode: decoded.barcode,
      weight: field(weight),
      unit: field(unit),
      printed: field(printed),
      kind,
      sheetId: kind === "input" ? batchId.trim() || "Input batch 1" : "",
      confirmed: false
    };
    const validation = verifyProductionLabel(entry, selectedRecipe);
    if (!validation.ok) { setMessage(validation.reason); return; }
    setSavedPaperId(null);
    if (editingId) {
      setEntries(current => current.map(item => item.id === editingId ? entry : item));
      setMessage("Corrections saved. Review the sticker and confirm it before using the totals.");
    } else {
      setEntries(current => [...current, entry]);
      setNextId(n => n + 1);
      setMessage("Label added. Check its printed values, then confirm it below.");
    }
    resetLabelFields();
  }

  function editLabel(entry: LabelEntry) {
    setSavedPaperId(null);
    setBarcode(entry.barcode);
    setWeight(entry.weight);
    setUnit(entry.unit);
    setPrinted(entry.printed);
    setEntryKind(entry.kind);
    setBatchId(entry.sheetId || "Input batch 1");
    setEditingId(entry.id);
    setMessage("Edit the values against the physical sticker, then save corrections.");
  }

  function confirmLabel(entry: LabelEntry) {
    if (!selectedRecipe) return;
    const validation = verifyProductionLabel(entry, selectedRecipe);
    if (!validation.ok) { setMessage(validation.reason); return; }
    setEntries(current => current.map(item => item.id === entry.id ? { ...item, confirmed: true } : item));
    setSavedPaperId(null);
    setMessage("Label confirmed and included in the production totals.");
  }

  function clearPaper() {
    Alert.alert("Start a new production paper?", "All labels entered in this unsaved paper will be cleared.", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear", style: "destructive", onPress: () => {
        setEntries([]); setMessage(""); setNextId(1); setSavedPaperId(null);
      }}
    ]);
  }

  const paperDetails: ProductionPaperDetails = {
    productionDate: paperDate,
    plant: paperPlant,
    staffName: paperStaff,
    reference: paperReference
  };
  const canFinalize = Boolean(
    selectedRecipe && totals && entries.length > 0 &&
    totals.pending === 0 && totals.errors.length === 0 &&
    totals.issueGrams > 0 && totals.finishedGrams > 0
  );

  async function saveProductionPaper() {
    if (!selectedRecipe || !totals || !session?.user || !supabase || savingPaper || savedPaperId) return;
    setSavingPaper(true);
    setMessage("Saving production paper to your staff account…");
    try {
      const payload = buildProductionPaperPayload(entries, selectedRecipe, totals, paperDetails, session.user.id);
      const { data, error } = await supabase
        .from("meat_production_papers")
        .insert(payload)
        .select("id")
        .single();
      if (error) throw error;
      setSavedPaperId(data.id);
      setMessage("Production paper saved successfully to your account.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the production paper.");
    } finally {
      setSavingPaper(false);
    }
  }

  async function exportProductionPdf() {
    if (!selectedRecipe || !totals || !session?.user || !canFinalize) return;
    try {
      buildProductionPaperPayload(entries, selectedRecipe, totals, paperDetails, session.user.id);
      const html = buildProductionPaperHtml(selectedRecipe, totals, paperDetails);
      const file = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, {
          mimeType: "application/pdf",
          dialogTitle: "Share production paper"
        });
        setMessage("Production paper PDF is ready to share.");
      } else {
        setMessage("PDF created at " + file.uri);
      }
    } catch (error) {
      setMessage(error instanceof Error ? "PDF export failed: " + error.message : "PDF export failed.");
    }
  }

  const issueName = selectedRecipe?.issue.name ?? "Recipe input";
  const finishedText = selectedRecipe
    ? selectedRecipe.outputs.map(p => p.name + ": " + formatKg(totals?.outputGrams[p.code] ?? 0) + " kg").join("\n")
    : "";

  return (
    <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>ALHELLI • MEAT PRODUCTION</Text>
        <View style={styles.headingRow}>
          <View style={styles.icon}><Ionicons name="scale-outline" size={24} color={colors.green} /></View>
          <View style={styles.headingCopy}>
            <Text style={styles.title}>Production Paper</Text>
            <Text style={styles.description}>Scan labels, verify printed values and calculate finished weights.</Text>
          </View>
        </View>

        {!configured ? (
          <View style={styles.notice}>
            <Text style={styles.noticeTitle}>Cloud connection not configured</Text>
            <Text style={styles.body}>Add the Supabase project URL and publishable key to the Android app environment before using recipes.</Text>
          </View>
        ) : !session ? (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>Staff sign-in</Text>
            <Text style={styles.body}>Sign in with your existing Meat Production account to load saved recipes.</Text>
            <TextInput style={styles.input} placeholder="Email address" placeholderTextColor={colors.muted} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
            <TextInput style={styles.input} placeholder="Password" placeholderTextColor={colors.muted} secureTextEntry value={password} onChangeText={setPassword} />
            <Pressable style={styles.primaryButton} onPress={handleSignIn} disabled={signingIn}>
              {signingIn ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Sign in</Text>}
            </Pressable>
          </View>
        ) : null}

        {session && (
          <>
            <View style={styles.panel}>
              <View style={styles.panelHeader}>
                <Text style={styles.sectionTitle}>Choose Recipe</Text>
                <Pressable onPress={() => void loadRecipes()} hitSlop={10}><Ionicons name="refresh" size={19} color={colors.green} /></Pressable>
              </View>
              {loading ? <ActivityIndicator color={colors.green} /> : recipes.length ? (
                <View style={styles.recipeList}>
                  {recipes.map(recipe => (
                    <Pressable key={recipe.id} onPress={() => { setSelectedId(recipe.id); setEntries([]); setMessage(""); setSavedPaperId(null); }}
                      style={[styles.recipeOption, selectedId === recipe.id && styles.recipeSelected]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.recipeName, selectedId === recipe.id && styles.selectedText]}>{recipe.name}</Text>
                        <Text style={[styles.recipeMeta, selectedId === recipe.id && styles.selectedMeta]}>{recipe.issue.code} · {recipe.outputs.map(p => p.code).join(" / ")}</Text>
                      </View>
                      {selectedId === recipe.id && <Ionicons name="checkmark-circle" size={20} color="#fff" />}
                    </Pressable>
                  ))}
                </View>
              ) : <Text style={styles.body}>No recipes available for this account.</Text>}
            </View>

            {selectedRecipe && (
              <>
                <View style={styles.panel}>
                  <Text style={styles.sectionTitle}>Production paper details</Text>
                  <TextInput style={styles.input} value={paperDate} onChangeText={value => { setPaperDate(value); setSavedPaperId(null); }} placeholder="Production date (YYYY-MM-DD)" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperPlant} onChangeText={value => { setPaperPlant(value); setSavedPaperId(null); }} placeholder="Plant / location" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperStaff} onChangeText={value => { setPaperStaff(value); setSavedPaperId(null); }} placeholder="Staff name" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperReference} onChangeText={value => { setPaperReference(value); setSavedPaperId(null); }} placeholder="Document reference (optional)" placeholderTextColor={colors.muted} />
                </View>

                <View style={styles.panel}>
                  <Text style={styles.sectionTitle}>Add production label</Text>
                  <Text style={styles.body}>Input: {issueName}. Finished labels must match one of the selected recipe outputs.</Text>
                  <View style={styles.sourceRow}>
                    <Pressable onPress={() => setEntryKind("normal")} style={[styles.sourceButton, entryKind === "normal" && styles.sourceActive]}>
                      <Text style={[styles.sourceText, entryKind === "normal" && styles.sourceTextActive]}>Normal output</Text>
                    </Pressable>
                    <Pressable onPress={() => setEntryKind("input")} style={[styles.sourceButton, entryKind === "input" && styles.sourceActive]}>
                      <Text style={[styles.sourceText, entryKind === "input" && styles.sourceTextActive]}>Input batch</Text>
                    </Pressable>
                  </View>
                  {entryKind === "input" && (
                    <TextInput style={styles.input} value={batchId} onChangeText={setBatchId} placeholder="Input batch reference" placeholderTextColor={colors.muted} />
                  )}
                  <View style={styles.barcodeRow}>
                    <TextInput style={[styles.input, styles.barcodeInput]} value={barcode} onChangeText={setBarcode} keyboardType="number-pad" maxLength={13} placeholder="13-digit barcode" placeholderTextColor={colors.muted} />
                    <Pressable style={styles.cameraButton} onPress={() => void openCamera()}>
                      <Ionicons name="barcode-outline" size={20} color="#fff" />
                      <Text style={styles.cameraText}>Scan</Text>
                    </Pressable>
                  </View>
                  <View style={styles.photoRow}>
                    <Pressable style={[styles.photoButton, sheetScanning && styles.photoButtonDisabled]} onPress={() => void scanSheetPhoto("camera")} disabled={sheetScanning}>
                      {sheetScanning ? <ActivityIndicator color={colors.green} size="small" /> : <Ionicons name="camera-outline" size={18} color={colors.green} />}
                      <Text style={styles.photoButtonText}>{sheetScanning ? "Scanning photo…" : "Take sheet photo"}</Text>
                    </Pressable>
                    <Pressable style={[styles.photoButton, sheetScanning && styles.photoButtonDisabled]} onPress={() => void scanSheetPhoto("library")} disabled={sheetScanning}>
                      <Ionicons name="images-outline" size={18} color={colors.green} />
                      <Text style={styles.photoButtonText}>Choose photo</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.helper}>Select multiple label photos at once. Barcode detection runs across each photo and its image tiles. Weight and price are derived from barcode data and saved rate history.</Text><View style={{ marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: colors.greenSoft, overflow: "hidden" }}><View style={{ height: 5, backgroundColor: colors.line, borderRadius: 5 }}><Animated.View style={{ height: 5, width: "45%", backgroundColor: colors.green, borderRadius: 5, transform: [{ translateX: sheetScanAnim.interpolate({ inputRange: [0,1], outputRange: [-12, 160] }) }] }} /></View><Text style={{ color: colors.green, fontWeight: "700", marginTop: 8 }}>{sheetScanning ? (sheetScanProgress.total ? `Processing photo ${sheetScanProgress.current} of ${sheetScanProgress.total}` : "Preparing scan…") : "Barcode-first sheet scanning"}</Text></View>
                  <TextInput style={styles.input} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="Printed weight (kg), e.g. 5.995" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={unit} onChangeText={setUnit} keyboardType="decimal-pad" placeholder="Unit price (BD/kg), outputs only" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={printed} onChangeText={setPrinted} keyboardType="decimal-pad" placeholder="Total price (BD), outputs only" placeholderTextColor={colors.muted} />
                  <Pressable style={styles.primaryButton} onPress={addLabel}>
                    <Ionicons name="add" size={18} color="#fff" />
                    <Text style={styles.primaryText}>{editingId ? "Save label corrections" : "Add label for review"}</Text>
                  </Pressable>
                  <Text style={styles.helper}>The recipe input is weight-only. Its printed price does not affect production calculations.</Text>
                </View>

                <View style={styles.panel}>
                  <View style={styles.panelHeader}>
                    <Text style={styles.sectionTitle}>Production summary</Text>
                    <Text style={styles.count}>{entries.length} labels</Text>
                  </View>
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>Recipe input / source weight</Text><Text style={styles.totalValue}>{formatKg(totals?.issueGrams ?? 0)} kg</Text></View>
                  {selectedRecipe.outputs.map(output => (
                    <View style={styles.totalRow} key={output.code}>
                      <Text style={styles.totalLabel}>{output.name}</Text>
                      <Text style={styles.totalValue}>{formatKg(totals?.outputGrams[output.code] ?? 0)} kg</Text>
                    </View>
                  ))}
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>Wastage</Text><Text style={styles.totalValue}>{formatKg(totals?.wastageGrams ?? 0)} kg</Text></View>
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>Finished product total</Text><Text style={styles.totalValue}>{formatKg(totals?.finishedGrams ?? 0)} kg</Text></View>
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>Finished product value</Text><Text style={styles.totalValue}>{formatMoney(totals?.finishedValueFils ?? 0)} BD</Text></View>
                  {totals?.errors.map((error, index) => <Text style={styles.errorText} key={index}>{error}</Text>)}
                  <View style={styles.paperActions}>
                    <Pressable style={[styles.paperActionPrimary, (!canFinalize || savingPaper || !!savedPaperId) && styles.actionDisabled]} onPress={() => void saveProductionPaper()} disabled={!canFinalize || savingPaper || !!savedPaperId}>
                      {savingPaper ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="cloud-upload-outline" size={17} color="#fff" />}
                      <Text style={styles.paperActionPrimaryText}>{savedPaperId ? "Saved to cloud" : "Save paper"}</Text>
                    </Pressable>
                    <Pressable style={[styles.paperActionSecondary, !canFinalize && styles.actionDisabled]} onPress={() => void exportProductionPdf()} disabled={!canFinalize}>
                      <Ionicons name="document-text-outline" size={17} color={colors.green} />
                      <Text style={styles.paperActionSecondaryText}>Export PDF</Text>
                    </Pressable>
                  </View>
                  {!canFinalize && <Text style={styles.helper}>Confirm every label and resolve all pairing errors before saving or exporting.</Text>}
                </View>

                <View style={styles.panel}>
                  <View style={styles.panelHeader}>
                    <Text style={styles.sectionTitle}>Scanned labels</Text>
                    <Pressable onPress={clearPaper}><Text style={styles.clearText}>New paper</Text></Pressable>
                  </View>
                  {entries.length === 0 ? <Text style={styles.emptyText}>No labels added yet. Scan or enter a barcode to begin.</Text> :
                    entries.map((entry, index) => {
                      const check = verifyProductionLabel(entry, selectedRecipe);
                      const code = decodeBarcode(entry.barcode, selectedRecipe);
                      const product = !("error" in code)
                        ? [selectedRecipe.issue, ...selectedRecipe.outputs].find(p => p.code === code.code)
                        : null;
                      return (
                        <View style={styles.labelRow} key={entry.id}>
                          <View style={styles.labelNumber}><Text style={styles.labelNumberText}>{index + 1}</Text></View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.labelProduct}>{product?.name ?? "Unrecognized label"}</Text>
                            <Text style={styles.labelMeta}>{entry.barcode} · {entry.weight} kg · {entry.kind === "input" ? "Input batch" : "Normal"}</Text>
                            <Text style={[styles.labelStatus, entry.confirmed ? styles.labelConfirmed : styles.labelPending]}>
                              {entry.confirmed ? "Confirmed for production" : "Review required"}
                            </Text>
                            {!check.ok && <Text style={styles.errorText}>{check.reason}</Text>}
                            {check.ok && !entry.confirmed && <Text style={styles.helper}>Compare the barcode and printed values with the physical sticker before confirming.</Text>}
                            {entry.photoUri ? <Image source={{ uri: entry.photoUri }} style={styles.labelReferenceImage} resizeMode="contain" /> : null}
                            <View style={styles.labelActions}>
                              {!entry.confirmed && <Pressable onPress={() => confirmLabel(entry)}><Text style={styles.confirmText}>Confirm label</Text></Pressable>}
                              <Pressable onPress={() => editLabel(entry)}><Text style={styles.editText}>Edit</Text></Pressable>
                              <Pressable onPress={() => void attachLabelReference(entry, "camera")}><Text style={styles.editText}>{entry.photoUri ? "Retake crop" : "Photo reference"}</Text></Pressable>
                              <Pressable onPress={() => void attachLabelReference(entry, "library")}><Text style={styles.editText}>Crop from gallery</Text></Pressable>
                            </View>
                          </View>
                          <Pressable onPress={() => { setEntries(current => current.filter(item => item.id !== entry.id)); setSavedPaperId(null); }} hitSlop={10}>
                            <Ionicons name="trash-outline" size={18} color={colors.danger} />
                          </Pressable>
                        </View>
                      );
                    })}
                </View>
              </>
            )}
          </>
        )}
        {!!message && <Text style={styles.message}>{message}</Text>}
      </ScrollView>

      <Modal visible={cameraOpen} animationType="slide" onRequestClose={() => setCameraOpen(false)}>
        <View style={styles.cameraScreen}>
          <View style={styles.cameraHeader}>
            <Text style={styles.cameraHeading}>Scan product barcode</Text>
            <Pressable onPress={() => setCameraOpen(false)}><Ionicons name="close" size={28} color="#fff" /></Pressable>
          </View>
          <View style={styles.cameraStage}>
            <CameraView style={styles.cameraPreview} facing="back" onBarcodeScanned={scanned ? undefined : handleBarcodeRead}
              barcodeScannerSettings={{ barcodeTypes: ["ean13"] }} />
            <View pointerEvents="none" style={styles.scanFrame}>
              <View style={styles.scanCornerTopLeft} /><View style={styles.scanCornerTopRight} />
              <View style={styles.scanCornerBottomLeft} /><View style={styles.scanCornerBottomRight} />
              <Animated.View style={[styles.scanLaser, { transform: [{ translateY: scanLineY }] }]} />
            </View>
          </View>
          <View style={styles.cameraFooter}>
            <Text style={styles.cameraInstruction}>Hold one EAN-13 product label inside the camera view.</Text>
            <Pressable style={styles.cancelCamera} onPress={() => setCameraOpen(false)}><Text style={styles.cancelText}>Cancel scanning</Text></Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 48, paddingBottom: 44 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1.4, marginBottom: 22 },
  headingRow: { flexDirection: "row", alignItems: "center", marginBottom: 22, gap: 14 },
  headingCopy: { flex: 1 },
  icon: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  title: { color: colors.ink, fontSize: 25, lineHeight: 31, fontWeight: "700" },
  description: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 17, marginBottom: 14 },
  panelHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 13 },
  sectionTitle: { color: colors.ink, fontSize: 16, fontWeight: "700" },
  body: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 7, marginBottom: 12 },
  notice: { backgroundColor: colors.amberSoft, padding: 16, borderRadius: radius.lg },
  noticeTitle: { color: colors.ink, fontWeight: "700", fontSize: 14 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 13, color: colors.ink, fontSize: 14, marginTop: 9, backgroundColor: "#fff" },
  primaryButton: { minHeight: 48, borderRadius: radius.md, backgroundColor: colors.green, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, marginTop: 12 },
  primaryText: { color: "#fff", fontWeight: "700", fontSize: 14 },
  recipeList: { gap: 8 },
  recipeOption: { flexDirection: "row", alignItems: "center", padding: 13, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas },
  recipeSelected: { backgroundColor: colors.green, borderColor: colors.green },
  recipeName: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  recipeMeta: { color: colors.muted, fontSize: 11, marginTop: 4 },
  selectedText: { color: "#fff" },
  selectedMeta: { color: "#DCE8E0" },
  sourceRow: { flexDirection: "row", gap: 8, marginTop: 6 },
  sourceButton: { flex: 1, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, padding: 11, alignItems: "center" },
  sourceActive: { borderColor: colors.green, backgroundColor: colors.greenSoft },
  sourceText: { color: colors.muted, fontSize: 12, fontWeight: "600" },
  sourceTextActive: { color: colors.green },
  barcodeRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  barcodeInput: { flex: 1 },
  photoRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  photoButton: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 8 },
  photoButtonDisabled: { opacity: 0.6 },
  photoButtonText: { color: colors.green, fontSize: 11, fontWeight: "700" },
  cameraButton: { marginTop: 9, backgroundColor: colors.green, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, flexDirection: "row", alignItems: "center", gap: 6 },
  cameraText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  helper: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 10 },
  count: { color: colors.muted, fontSize: 11, fontWeight: "600" },
  paperActions: { flexDirection: "row", gap: 8, marginTop: 15 },
  paperActionPrimary: { flex: 1, minHeight: 46, borderRadius: radius.md, backgroundColor: colors.green, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 10 },
  paperActionPrimaryText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  paperActionSecondary: { flex: 1, minHeight: 46, borderRadius: radius.md, backgroundColor: colors.greenSoft, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 10 },
  paperActionSecondaryText: { color: colors.green, fontSize: 12, fontWeight: "700" },
  actionDisabled: { opacity: 0.45 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  totalLabel: { color: colors.muted, fontSize: 12, flex: 1 },
  totalValue: { color: colors.ink, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  errorText: { color: colors.danger, fontSize: 11, lineHeight: 16, marginTop: 5 },
  emptyText: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  clearText: { color: colors.danger, fontSize: 12, fontWeight: "700" },
  labelRow: { flexDirection: "row", gap: 10, alignItems: "center", paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.line },
  labelNumber: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  labelNumberText: { color: colors.green, fontSize: 11, fontWeight: "700" },
  labelProduct: { color: colors.ink, fontSize: 12, fontWeight: "700" },
  labelMeta: { color: colors.muted, fontSize: 10, marginTop: 3 },
  labelStatus: { fontSize: 10, fontWeight: "700", marginTop: 5 },
  labelConfirmed: { color: colors.green },
  labelPending: { color: colors.amber },
  labelActions: { flexDirection: "row", gap: 18, marginTop: 8 },
  labelReferenceImage: { width: 180, height: 110, marginTop: 9, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas },
  confirmText: { color: colors.green, fontSize: 11, fontWeight: "800" },
  editText: { color: colors.ink, fontSize: 11, fontWeight: "700" },
  message: { color: colors.green, fontSize: 12, lineHeight: 18, paddingHorizontal: 3, marginBottom: 12 },
  cameraScreen: { flex: 1, backgroundColor: "#101713", paddingTop: Platform.OS === "android" ? 38 : 54 },
  cameraHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 20, paddingBottom: 18 },
  cameraHeading: { color: "#fff", fontSize: 18, fontWeight: "700" },
  cameraStage: { flex: 1, position: "relative", alignItems: "center", justifyContent: "center" },
  cameraPreview: { ...StyleSheet.absoluteFillObject },
  scanFrame: { width: "82%", height: 170, borderWidth: 1, borderColor: "rgba(255,255,255,0.28)", borderRadius: 12, overflow: "hidden" },
  scanLaser: { position: "absolute", left: 0, right: 0, top: 0, height: 2, backgroundColor: "#65F2A1", shadowColor: "#65F2A1", shadowOpacity: 0.9, shadowRadius: 8, elevation: 4 },
  scanCornerTopLeft: { position: "absolute", top: -1, left: -1, width: 22, height: 22, borderTopWidth: 4, borderLeftWidth: 4, borderColor: "#65F2A1", zIndex: 2 },
  scanCornerTopRight: { position: "absolute", top: -1, right: -1, width: 22, height: 22, borderTopWidth: 4, borderRightWidth: 4, borderColor: "#65F2A1", zIndex: 2 },
  scanCornerBottomLeft: { position: "absolute", bottom: -1, left: -1, width: 22, height: 22, borderBottomWidth: 4, borderLeftWidth: 4, borderColor: "#65F2A1", zIndex: 2 },
  scanCornerBottomRight: { position: "absolute", bottom: -1, right: -1, width: 22, height: 22, borderBottomWidth: 4, borderRightWidth: 4, borderColor: "#65F2A1", zIndex: 2 },
  cameraFooter: { padding: 22, alignItems: "center" },
  cameraInstruction: { color: "#E8EEE9", fontSize: 13, textAlign: "center", lineHeight: 20 },
  cancelCamera: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14, backgroundColor: "#263C31", marginTop: 16 },
  cancelText: { color: "#fff", fontWeight: "700" },
});
