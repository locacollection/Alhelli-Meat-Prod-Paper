import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Animated, Image, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { scanAndCropSheetLabels, type SheetBarcodeBounds, type SheetScanProgress } from "../../lib/barcode-sheet";
import { useFocusEffect, useRouter } from "expo-router";

import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../providers/auth-provider";
import {
  decodeBarcode, formatKg, formatMoney, inferManualValues, inferOcrValues, inferOutputValues, verifyProductionLabel,
  type LabelEntry, type ProductionPriceVersion, type ProductionRecipe, type RecipeProduct
} from "../../lib/production-core";
import { colors, radius, spacing, type } from "../../theme";
import { AlhelliSeal } from "../../components/AlhelliSeal";
import { groupPapers, indexRecipes, routeLabel } from "../../lib/production-batch";
import { buildBatchHtml, buildProductionPaperPayload, type ProductionPaperDetails } from "../../lib/production-paper";
import { grnProfiles, grnBundling, preferredRecipeProfiles, cleanRecipeProductName, isProductionProfile, recipePriceVersions, resolveRecipeProfiles, type RecipeProfile } from "../../lib/recipe-profiles";

type ProfileRow = RecipeProfile;
type RecipeRow = {
  id: string; name: string; issue_profile_id: string; output_profile_ids: string[] | null;
};
type SheetScanStage = {
  uri: string;
  width: number;
  height: number;
  photoNumber: number;
  photoTotal: number;
  detections: Array<{ barcode: string; bounds: SheetBarcodeBounds }>;
  activeBounds: SheetBarcodeBounds | null;
  activeBarcode: string;
  current: number;
  total: number;
};


const field = (value: string) => value.trim();
const parseLabelAmount = (value: string) => {
  const normalized = String(value || "").trim().replace(",", ".");
  if (!/^\d{1,3}(?:\.\d{1,3})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  const amount = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
};
const todayDate = () => {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
};

// Individual sticker crops are produced by the shared geometry-aware scanner.

export default function ProductionScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { configured, session } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [loading, setLoading] = useState(false);
  const recipeLoadRequest = useRef(0);
  const [recipes, setRecipes] = useState<ProductionRecipe[]>([]);
  const [reviewNotes, setReviewNotes] = useState<string[]>([]);
  const [grnOpen, setGrnOpen] = useState(false);
  const [grnSearch, setGrnSearch] = useState("");
  const [grnCodes, setGrnCodes] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<ProfileRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const [selectedId, setSelectedId] = useState("");
  const [productionStep, setProductionStep] = useState<"home" | "recipe" | "work">("home");
  const [workStage, setWorkStage] = useState<"details" | "scan" | "review" | "summary">("details");
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const scanLineY = useRef(new Animated.Value(0)).current;
  const sheetMaskAnim = useRef(new Animated.Value(0.35)).current;
  const sheetLaserY = useRef(new Animated.Value(0)).current;
  const totalsPulse = useRef(new Animated.Value(1)).current;
  const [scanned, setScanned] = useState(false);
  const [sheetScanning, setSheetScanning] = useState(false);
  const [scanStage, setScanStage] = useState<SheetScanStage | null>(null);
  const [scanImageLayout, setScanImageLayout] = useState({ width: 0, height: 0 });
  const [photoEditorVisible, setPhotoEditorVisible] = useState(false);
  const [photoEditorAssets, setPhotoEditorAssets] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [photoEditorIndex, setPhotoEditorIndex] = useState(0);
  const [photoEditorLayout, setPhotoEditorLayout] = useState({ width: 0, height: 0 });
  const [photoCropSelection, setPhotoCropSelection] = useState<SheetBarcodeBounds | null>(null);
  const [photoCropStart, setPhotoCropStart] = useState<{ x: number; y: number } | null>(null);
  const [photoCropMode, setPhotoCropMode] = useState(false);
  const [photoEditorBusy, setPhotoEditorBusy] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [weight, setWeight] = useState("");
  const [unit, setUnit] = useState("");
  const [printed, setPrinted] = useState("");
  const [entryKind, setEntryKind] = useState<"normal" | "input">("normal");
  const [batchId, setBatchId] = useState("Input batch 1");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [allEntries, setEntries] = useState<LabelEntry[]>([]);
  const [labelView, setLabelView] = useState<"review" | "unconfirmed" | "confirmed">("review");
  const [nextId, setNextId] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [paperDate, setPaperDate] = useState(todayDate());
  const [paperPlant, setPaperPlant] = useState("Seef Arad / Meat");
  const [paperStaff, setPaperStaff] = useState("");
  const [paperReference, setPaperReference] = useState("");
  const [savingPaper, setSavingPaper] = useState(false);
  const [savedPaperId, setSavedPaperId] = useState<string | null>(null);
  const [editModalVisible, setEditModalVisible] = useState(false);

  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [productionStep, workStage]);
  const grnProducts = useMemo(() => preferredRecipeProfiles(grnProfiles(catalog)), [catalog]);
  const grn = useMemo(() => grnBundling(catalog, grnCodes), [catalog, grnCodes]);
  const selectedRecipes = useMemo(() => recipes.filter(r => selectedIds.includes(r.id)), [recipes, selectedIds]);
  const chosen = useMemo(() => grn ? [...selectedRecipes, grn] : selectedRecipes, [grn, selectedRecipes]);
  const { owners, conflicts } = useMemo(() => indexRecipes(chosen), [chosen]);
  const staleCodes = grnCodes.filter(code => !grnProducts.some(p => String(p.item_code) === code));
  const available = selectedRecipes.length === selectedIds.length && (!grnCodes.length || !!grn) && !conflicts.length;
  const query = grnSearch.trim().toLowerCase();
  const matches = useMemo(() => query ? grnProducts.filter(p => (p.item_code + " " + p.product_name).toLowerCase().includes(query)) : grnProducts, [grnProducts, query]);
  const groups = useMemo(() => groupPapers(chosen, allEntries), [chosen, allEntries]);
  const papers = groups.filter(group => group.entries.length);
  const active = available ? groups.find(group => group.recipe.id === selectedId) : undefined;
  const selectedRecipe = active?.recipe;
  const entries = active?.entries ?? [];
  const totals = active?.totals;
  const labelGroups = useMemo(() => {
    const confirmed = entries.filter(entry => entry.confirmed);
    const unconfirmed = entries.filter(entry => !entry.confirmed && !entry.reviewReason && !entry.weight && !entry.unit && !entry.printed);
    const review = entries.filter(entry => !entry.confirmed && Boolean(entry.reviewReason || entry.weight || entry.unit || entry.printed));
    return { confirmed, unconfirmed, review };
  }, [entries]);
  const visibleLabels = labelGroups[labelView];
  const editorPhoto = photoEditorAssets[photoEditorIndex] ?? null;

  useEffect(() => {
    if (!entries.length) return;
    Animated.sequence([
      Animated.timing(totalsPulse, { toValue: 0.975, duration: 110, useNativeDriver: true }),
      Animated.spring(totalsPulse, { toValue: 1, speed: 18, bounciness: 5, useNativeDriver: true })
    ]).start();
  }, [entries, totalsPulse]);


  useEffect(() => {
    if (!scanStage || scanImageLayout.height <= 0) {
      sheetLaserY.stopAnimation();
      sheetLaserY.setValue(0);
      return;
    }
    sheetLaserY.setValue(0);
    const sweep = Animated.loop(Animated.sequence([
      Animated.timing(sheetLaserY, {
        toValue: Math.max(0, Math.min(430, scanImageLayout.height - 3)),
        duration: 1200,
        isInteraction: false,
        useNativeDriver: true
      }),
      Animated.timing(sheetLaserY, { toValue: 0, duration: 0, isInteraction: false, useNativeDriver: true })
    ]));
    sweep.start();
    return () => sweep.stop();
  }, [scanStage?.photoNumber, scanStage?.uri, scanImageLayout.height, sheetLaserY]);

  useEffect(() => {
    if (!scanStage?.activeBounds) {
      sheetMaskAnim.setValue(0.35);
      return;
    }
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(sheetMaskAnim, { toValue: 1, duration: 300, isInteraction: false, useNativeDriver: true }),
      Animated.timing(sheetMaskAnim, { toValue: 0.42, duration: 300, isInteraction: false, useNativeDriver: true })
    ]));
    pulse.start();
    return () => pulse.stop();
  }, [scanStage?.activeBounds, sheetMaskAnim]);

  const loadRecipes = useCallback(async () => {
    const request = ++recipeLoadRequest.current;
    setLoaded(false); setReviewNotes([]);
    if (!supabase || !session?.user) {
      setRecipes([]); setCatalog([]);
      setEntries([]); setSavedPaperId(null); setSelectedId(""); setSelectedIds([]); setGrnCodes([]); setExcluded([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setMessage("");
    try {
      const [profileResult, recipeResult] = await Promise.all([
        supabase.from("barcode_learning_profiles")
          .select("id,item_code,product_name,unit_price_fils,weight_step_grams,rounding_fils,barcode_prefix,pattern_mode,review_status,archived_at,price_version,created_at,grn_only")
          .eq("owner_id", session.user.id)
          .order("product_name"),
        supabase.from("meat_production_recipes")
          .select("id,name,issue_profile_id,output_profile_ids")
          .eq("owner_id", session.user.id)
          .order("updated_at", { ascending: false })
      ]);
      if (request !== recipeLoadRequest.current) return;
      if (profileResult.error) throw profileResult.error;
      if (recipeResult.error) throw recipeResult.error;
      const profiles = (profileResult.data ?? []) as ProfileRow[];
      const unavailableRecipes: string[] = [];
      const built: ProductionRecipe[] = [];
      for (const row of (recipeResult.data ?? []) as RecipeRow[]) {
        const resolved = resolveRecipeProfiles(row, profiles);
        if (!resolved.issue || resolved.errors.length) {
          unavailableRecipes.push(row.name + " · " + (resolved.errors.join(" ") || "Check the input product."));
          continue;
        }
        const toProduct = (profile: ProfileRow): RecipeProduct => ({
          code: String(profile.item_code),
          name: cleanRecipeProductName(profile.product_name),
          rate: Number(profile.unit_price_fils)
        });
        const issue = toProduct(resolved.issue);
        const outputs = resolved.outputs.map(toProduct);
        const priceVersions: Record<string, ProductionPriceVersion[]> = {};
        for (const product of [issue, ...outputs]) {
          priceVersions[product.code] = recipePriceVersions(profiles, product.code);
        }
        built.push({ id: row.id, name: row.name, issue, outputs, priceVersions });
      }
      // Keep explicitly saved recipes as the source of truth. When a validated
      // input profile has verified output profiles with the same product family,
      // expose any missing input/output combination as a derived recipe option.
      // This is read-only: no profile or recipe rows are created or modified.
      const cleanProductName = (name: string) => String(name || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
      const productFamily = (name: string) => cleanProductName(name)
        .replace(/\s+(?:with|without)\s+bone$/i, "")
        .replace(/\s+minced$/i, "")
        .trim()
        .toLocaleLowerCase();
      const verifiedProfiles = profiles.filter(isProductionProfile);
      const outputProfilesByCode = new Map<string, ProfileRow[]>();
      for (const profile of verifiedProfiles) {
        if (!/(?:without\s+bone|minced)$/i.test(cleanProductName(profile.product_name))) continue;
        const group = outputProfilesByCode.get(String(profile.item_code)) ?? [];
        group.push(profile);
        outputProfilesByCode.set(String(profile.item_code), group);
      }
      const coveredPairs = new Set(built.flatMap(recipe =>
        recipe.outputs.map(output => recipe.issue?.code + ":" + output.code)
      ));
      const derived: ProductionRecipe[] = [];
      const inputProfilesByCode = new Map<string, ProfileRow[]>();
      for (const profile of verifiedProfiles) {
        if (!/\bwith\s+bone$/i.test(cleanProductName(profile.product_name))) continue;
        const group = inputProfilesByCode.get(String(profile.item_code)) ?? [];
        group.push(profile);
        inputProfilesByCode.set(String(profile.item_code), group);
      }
      for (const [issueCode, issueRows] of inputProfilesByCode) {
        const issueProfile = [...issueRows].sort((a, b) =>
          Number(b.price_version || 0) - Number(a.price_version || 0)
        )[0];
        const family = productFamily(issueProfile.product_name);
        for (const [outputCode, outputRows] of outputProfilesByCode) {
          if (outputCode === issueCode || coveredPairs.has(issueCode + ":" + outputCode)) continue;
          const outputProfile = [...outputRows]
            .filter(profile => productFamily(profile.product_name) === family)
            .sort((a, b) => Number(b.price_version || 0) - Number(a.price_version || 0))[0];
          if (!outputProfile) continue;
          const issue: RecipeProduct = {
            code: issueCode,
            name: cleanProductName(issueProfile.product_name),
            rate: Number(issueProfile.unit_price_fils)
          };
          const output: RecipeProduct = {
            code: outputCode,
            name: cleanProductName(outputProfile.product_name),
            rate: Number(outputProfile.unit_price_fils)
          };
          const priceVersions: Record<string, ProductionPriceVersion[]> = {};
          for (const code of [issueCode, outputCode]) {
            priceVersions[code] = recipePriceVersions(profiles, code);
          }
          derived.push({
            id: "profile-derived:" + issueCode + ":" + outputCode,
            name: cleanProductName(outputProfile.product_name),
            issue,
            outputs: [output],
            priceVersions
          });
        }
      }
      setCatalog(profiles);
      setRecipes([...built, ...derived]);
      setReviewNotes(unavailableRecipes);
      setLoaded(true);
      setMessage("");
    } catch (error) {
      if (request !== recipeLoadRequest.current) return;
      // A failed refresh must not leave an old price active in the scanner.
      setRecipes([]); setCatalog([]);
      setMessage(error instanceof Error ? error.message : "Could not refresh active production prices. Try again before scanning.");
    } finally {
      if (request === recipeLoadRequest.current) setLoading(false);
    }
  }, [session?.user?.id]);

  useFocusEffect(useCallback(() => {
    void loadRecipes();
    return () => { recipeLoadRequest.current++; };
  }, [loadRecipes]));

  // A price can be archived while the user is visiting Barcode Learning.
  // Keep all draft labels but move stale confirmations back to review.
  useEffect(() => {
    if (loading || !selectedRecipe || savedPaperId) return;
    const byId = new Map(chosen.map(recipe => [recipe.id, recipe]));
    setEntries(current => {
      let changed = false;
      const next = current.map(entry => {
        if (!entry.confirmed) return entry;
        const recipe = byId.get(entry.recipeId ?? "");
        if (!recipe) return entry;
        const verified = verifyProductionLabel(entry, recipe);
        const archivedMatch = Boolean(entry.matchedProfileId && verified.ok && entry.matchedProfileId !== verified.profileId);
        if (verified.ok && !archivedMatch) return entry;
        changed = true;
        return { ...entry, confirmed: false, autoConfirmed: false, reviewReason: "Active prices changed. Check the printed label and confirm it against the active price." };
      });
      return changed ? next : current;
    });
  }, [loading, selectedRecipe, chosen, savedPaperId]);

  useEffect(() => {
    if (!cameraOpen) { scanLineY.stopAnimation(); scanLineY.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(scanLineY, { toValue: 154, duration: 1050, isInteraction: false, useNativeDriver: true }),
      Animated.timing(scanLineY, { toValue: 0, duration: 1050, isInteraction: false, useNativeDriver: true })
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

  async function processSheetAssets(assets: ImagePicker.ImagePickerAsset[]) {
    if (!selectedRecipe || !assets.length) {
      setSheetScanning(false);
      return;
    }
    try {
      let id = nextId;
      const additions: LabelEntry[] = [];
      let imageBarcodeCount = 0;
      const rejected: string[] = [];
      const scanSessionId = String(Date.now());
      for (let index = 0; index < assets.length; index++) {
        const asset = assets[index];
        setScanImageLayout({ width: 0, height: 0 });
        setScanStage({
          uri: asset.uri, width: asset.width, height: asset.height,
          photoNumber: index + 1, photoTotal: assets.length,
          detections: [], activeBounds: null, activeBarcode: "", current: 0, total: 0
        });
        const detected = await scanAndCropSheetLabels(
          asset.uri, asset.width, asset.height,
          (progress: SheetScanProgress) => {
            setScanStage(current => {
              if (!current) return current;
              if (progress.phase === "detected") {
                return { ...current, detections: progress.detections, total: progress.detections.length, current: 0 };
              }
              return {
                ...current,
                activeBounds: progress.bounds,
                activeBarcode: progress.barcode,
                current: progress.current,
                total: progress.total
              };
            });
          },
          undefined,
          Number(asset.exif?.Orientation ?? 1)
        );
        const decoded = detected.map(item => ({ ...item, result: routeLabel(item.barcode, owners) }));
        imageBarcodeCount += detected.length;
        const sheetId = "Sheet " + scanSessionId + "-" + (index + 1);
        for (const item of decoded) {
          if ("error" in item.result) {
            rejected.push(item.barcode + " · " + item.result.error);
            continue;
          }
          const recipe = item.result.recipe;
          const isInput = item.result.code === recipe.issue?.code;
          const singleSavedVersion = (recipe.priceVersions[item.result.code] ?? []).length === 1;
          const detectedValues = inferOcrValues(item.barcode, recipe, item.ocrText || "");
          const matched = detectedValues.matched && Boolean(detectedValues.weight && detectedValues.unit && detectedValues.printed);
          const autoConfirmed = singleSavedVersion && matched && (recipe.issue !== null || !detectedValues.reason);
          const requiresReview = !matched || Boolean(detectedValues.reason);
          additions.push({
            id: String(id++), recipeId: recipe.id, fromPhoto: true,
            barcode: item.barcode,
            weight: detectedValues.weight,
            unit: detectedValues.unit,
            printed: detectedValues.printed,
            matchedProfileId: detectedValues.profileId || undefined,
            ocrText: item.ocrText,
            reviewReason: requiresReview ? (!recipe.issue && matched
              ? "Check the sticker against the calculated GRN quantity before confirming."
              : detectedValues.reason || "Please review the barcode-based calculation.") : undefined,
            autoConfirmed,
            kind: isInput ? "input" : "normal",
            sheetId,
            sheetColumn: item.column,
            sheetRow: item.row,
            sheetY: item.bounds.y + item.bounds.height / 2,
            sheetOrder: item.scanOrder,
            confirmed: matched && (autoConfirmed || !requiresReview),
            photoUri: item.photoUri
          });
        }
      }
      if (rejected.length) setExcluded(current => current.concat(rejected));
      if (!additions.length) {
        setMessage(imageBarcodeCount
          ? "Found " + imageBarcodeCount + " barcode(s), but none matched the selection. " + rejected.length + " label(s) were skipped because their PLUs are not in this recipe."
          : "No EAN-13 barcodes were detected in the selected photos. Try rotating or cropping the images, then scan again.");
        return;
      }
      setSelectedId(additions[0].recipeId ?? selectedId);
      setEntries(current => [...current, ...additions]);
      setLabelView("review");
      setNextId(id);
      setSavedPaperId(null);
      const needsEditing = additions.filter(item => !item.confirmed).length;
      const inputCount = additions.filter(item => item.kind === "input").length;
      setMessage(additions.length + " recipe label(s) detected across " + assets.length + " photo(s), scanned column-by-column from top to bottom." +
        (inputCount ? " " + inputCount + " input label(s) detected. Each input needs a matching output below it in the same column." : "") +
        (rejected.length ? " " + rejected.length + " barcode(s) need an exclusion check." : "") +
        (needsEditing ? " " + needsEditing + " label(s) moved to Under Review because label values did not verify against the barcode." : " All detected labels were verified and confirmed."));
    } catch (error) {
      setMessage(error instanceof Error ? "Photo scan failed: " + error.message : "Photo scan failed. Use the individual barcode scanner instead.");
    } finally {
      setSheetScanning(false);
      setScanStage(null);
      setScanImageLayout({ width: 0, height: 0 });
    }
  }

  async function scanSheetPhoto(source: "camera" | "library") {
    if (!selectedRecipe || sheetScanning) return;
    if (editingId) {
      Alert.alert("Finish label correction", "Save or cancel the current label correction before scanning a sheet.");
      return;
    }
    setSheetScanning(true);
    setMessage("");
    try {
      let result: ImagePicker.ImagePickerResult;
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setSheetScanning(false);
          Alert.alert("Camera permission needed", "Allow camera access to photograph a production sheet.");
          return;
        }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 1, allowsEditing: false, exif: true });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"], quality: 1, allowsEditing: false, exif: true,
          allowsMultipleSelection: true, selectionLimit: 20
        });
      }
      if (result.canceled || !result.assets?.length) {
        setSheetScanning(false);
        return;
      }
      setPhotoEditorAssets(result.assets);
      setPhotoEditorIndex(0);
      setPhotoEditorLayout({ width: 0, height: 0 });
      setPhotoCropSelection(null);
      setPhotoCropStart(null);
      setPhotoCropMode(false);
      setPhotoEditorVisible(true);
    } catch (error) {
      setSheetScanning(false);
      setMessage(error instanceof Error ? error.message : "Could not open the selected photos.");
    }
  }

  async function rotateEditorPhoto() {
    const asset = photoEditorAssets[photoEditorIndex];
    if (!asset || photoEditorBusy) return;
    setPhotoEditorBusy(true);
    try {
      const rotated = await ImageManipulator.manipulateAsync(
        asset.uri,
        [{ rotate: 90 }],
        { compress: 1, format: ImageManipulator.SaveFormat.JPEG }
      );
      setPhotoEditorAssets(current => current.map((item, index) =>
        index === photoEditorIndex ? { ...item, uri: rotated.uri, width: rotated.width, height: rotated.height, exif: undefined } : item
      ));
      setPhotoCropSelection(null);
      setPhotoEditorLayout({ width: 0, height: 0 });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not rotate this photo.");
    } finally {
      setPhotoEditorBusy(false);
    }
  }

  async function applyPhotoEditor() {
    const asset = photoEditorAssets[photoEditorIndex];
    if (!asset || photoEditorBusy) return;
    setPhotoEditorBusy(true);
    try {
      let prepared = asset;
      const crop = photoCropSelection;
      if (crop && crop.width >= 80 && crop.height >= 80) {
        const x = Math.max(0, Math.min(asset.width - 1, Math.round(crop.x)));
        const y = Math.max(0, Math.min(asset.height - 1, Math.round(crop.y)));
        const width = Math.max(1, Math.min(asset.width - x, Math.round(crop.width)));
        const height = Math.max(1, Math.min(asset.height - y, Math.round(crop.height)));
        const cropped = await ImageManipulator.manipulateAsync(
          asset.uri,
          [{ crop: { originX: x, originY: y, width, height } }],
          { compress: 1, format: ImageManipulator.SaveFormat.JPEG }
        );
        prepared = { ...asset, uri: cropped.uri, width: cropped.width, height: cropped.height, exif: undefined };
      }
      const updated = photoEditorAssets.map((item, index) => index === photoEditorIndex ? prepared : item);
      setPhotoEditorAssets(updated);
      setPhotoCropSelection(null);
      setPhotoCropStart(null);
      if (photoEditorIndex + 1 < updated.length) {
        setPhotoEditorIndex(index => index + 1);
        setPhotoEditorLayout({ width: 0, height: 0 });
        setPhotoCropMode(false);
      } else {
        setPhotoEditorVisible(false);
        setPhotoEditorAssets([]);
        setPhotoEditorIndex(0);
        setPhotoCropMode(false);
        void processSheetAssets(updated);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not prepare this photo for scanning.");
    } finally {
      setPhotoEditorBusy(false);
    }
  }

  function cancelPhotoEditing() {
    setPhotoEditorVisible(false);
    setPhotoEditorAssets([]);
    setPhotoEditorIndex(0);
    setPhotoCropSelection(null);
    setPhotoCropStart(null);
    setPhotoCropMode(false);
    setSheetScanning(false);
  }

  function resetLabelFields() {
    setBarcode("");
    setWeight("");
    setUnit("");
    setPrinted("");
    setEditingId(null);
  }

  function startProduction() {
    setEntries([]); setNextId(1); setExcluded([]); setSavedPaperId(null);
    setMessage(""); resetLabelFields(); setEntryKind("normal"); setWorkStage("details");
    setGrnOpen(loaded && recipes.length === 0); setGrnSearch(""); setGrnCodes([]);
    setSelectedId(""); setSelectedIds([]);
    setProductionStep("recipe");
    void loadRecipes();
  }

  function addLabel() {
    if (!selectedRecipe) return;
    const decoded = routeLabel(barcode, owners);
    if ("error" in decoded) { setMessage(decoded.error); return; }
    const recipe = decoded.recipe;
    setSelectedId(recipe.id);
    const isInput = decoded.code === recipe.issue?.code;
    const singleSavedVersion = (recipe.priceVersions[decoded.code] ?? []).length === 1;
    const inferred = inferOutputValues(decoded.barcode, recipe);
    const matched = Boolean(inferred.weight && inferred.unit && inferred.printed);
    const autoConfirmed = singleSavedVersion && matched;
    const entry: LabelEntry = {
      id: String(nextId), recipeId: recipe.id,
      barcode: decoded.barcode,
      ...inferred,
      kind: isInput ? "input" : "normal",
      sheetId: (batchId.trim() || "Manual entry") + "-" + (recipe.issue?.code ?? recipe.id),
      sheetColumn: 1,
      sheetRow: nextId,
      sheetY: nextId,
      sheetOrder: nextId,
      confirmed: matched,
      autoConfirmed,
      reviewReason: matched && autoConfirmed
        ? "Auto-confirmed using the only saved price profile. Please visually check the sticker when convenient."
        : matched ? undefined : "Barcode alone does not identify exactly one saved price version and weight. This individual scan remains under review."
    };
    setSavedPaperId(null);
    setEntries(current => [...current, entry]);
    setNextId(n => n + 1);
    setMessage(matched
      ? "Barcode verified. Weight, unit price and total were calculated, and the label was automatically confirmed."
      : "Barcode scanned. More than one saved price/weight combination is possible, so the label remains Under Review.");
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
    setMessage("");
    setEditModalVisible(true);
  }

  function cancelLabelEdit() {
    setEditModalVisible(false);
    setEditingId(null);
    resetLabelFields();
  }

  async function saveLabelEdit() {
    if (!selectedRecipe || !editingId) return;
    const existing = entries.find(item => item.id === editingId);
    if (!existing) return;
    const decoded = decodeBarcode(existing.barcode, selectedRecipe);
    if ("error" in decoded) { setMessage(decoded.error); return; }
    const grams = parseLabelAmount(weight);
    const unitFils = parseLabelAmount(unit);
    if (grams === null || grams > 100000) {
      setMessage("Enter the corrected printed weight in kg.");
      return;
    }
    if (unitFils === null) {
      setMessage("Enter the unit price printed on the label in BD per kg.");
      return;
    }
    const inferred = inferManualValues(existing.barcode, selectedRecipe, weight, unit, existing.ocrText || "");
    const updated: LabelEntry = {
      ...existing,
      weight: formatKg(grams),
      unit: formatMoney(unitFils),
      printed: inferred.matched ? inferred.printed : "",
      matchedProfileId: inferred.matched ? inferred.profileId : undefined,
      manualEvidence: true,
      confirmed: false,
      autoConfirmed: false,
      reviewReason: inferred.matched ? undefined : inferred.reason
    };
    setEntries(current => current.map(item => item.id === editingId ? updated : item));
    setSavedPaperId(null);
    setMessage(inferred.matched
      ? "Weight and unit price matched exactly one saved profile and the barcode total. Confirm the label to accept it."
      : inferred.reason);
    setEditModalVisible(false);
    setEditingId(null);
    resetLabelFields();
  }

  function confirmLabel(entry: LabelEntry) {
    if (!selectedRecipe) return;
    const validation = verifyProductionLabel(entry, selectedRecipe);
    if (!validation.ok) { setMessage(validation.reason); return; }
    // Persist the freshly decoded barcode values before confirming. This also
    // repairs stale values already present in an older in-progress paper.
    setEntries(current => current.map(item => item.id === entry.id
      ? { ...item, weight: formatKg(validation.grams), unit: formatMoney(validation.unit), printed: formatMoney(validation.printed), matchedProfileId: validation.profileId, kind: validation.code === selectedRecipe.issue?.code ? "input" : "normal", confirmed: true, autoConfirmed: false, reviewReason: undefined }
      : item));
    setSavedPaperId(null);
    setMessage("Weight, unit price and total were written automatically from the barcode's encoded total price. Label confirmed.");
  }

  function clearPaper() {
    Alert.alert("Clear this entire batch?", "This clears labels for every selected recipe. Saved papers stay in your account.", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear", style: "destructive", onPress: () => {
        setEntries([]); setExcluded([]); setMessage(""); setNextId(1); setSavedPaperId(null);
      }}
    ]);
  }

  const paperDetails: ProductionPaperDetails = {
    productionDate: paperDate,
    plant: paperPlant,
    staffName: paperStaff,
    reference: paperReference
  };
  const canFinalize = available && !excluded.length && papers.length > 0 &&
    papers.every(group => group.ready) &&
    papers.reduce((count, group) => count + group.entries.length, 0) === allEntries.length;

  function payloads(ownerId: string) {
    return papers.map(group => buildProductionPaperPayload(group.entries, group.recipe, group.totals, paperDetails, ownerId));
  }

  async function saveProductionPaper() {
    if (!canFinalize || !session?.user || !supabase || savingPaper || savedPaperId) return;
    setSavingPaper(true);
    setMessage("Saving production paper to your staff account…");
    try {
      const { data, error } = await supabase.from("meat_production_papers")
        .insert(payloads(session.user.id)).select("id");
      if (error) throw new Error(error.message);
      setSavedPaperId(data?.map(row => row.id).join(",") || "saved");
      setMessage(papers.length + " production paper(s) saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the production paper.");
    } finally {
      setSavingPaper(false);
    }
  }

  async function exportProductionPdf() {
    if (!selectedRecipe || !totals || !session?.user || !canFinalize) return;
    try {
      payloads(session.user.id);
      const html = buildBatchHtml(papers, paperDetails);
      const file = await Print.printToFileAsync({ html, width: 595, height: 842 });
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

  const editingEntry = entries.find(item => item.id === editingId) ?? null;
  const finishedText = selectedRecipe
    ? selectedRecipe.outputs.map(p => p.name + ": " + formatKg(totals?.outputGrams[p.code] ?? 0) + " kg").join("\n")
    : "";

  return (
    <View style={[styles.page, {paddingTop: insets.top}]}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.masthead}>
          <AlhelliSeal />
          <View style={styles.headingCopy}>
            <Text style={styles.eyebrow}>ALHELLI  /  PRODUCTION OFFICE</Text>
            <Text style={styles.title}>{productionStep === "recipe" ? "Select products" : productionStep === "work" ? "Production batch" : "Production book"}</Text>
          </View>
          {session && <Pressable accessibilityLabel="Refresh recipes" disabled={loading || sheetScanning || savingPaper} onPress={() => void loadRecipes()} style={styles.reloadButton}>
            {loading ? <ActivityIndicator color={colors.green}/> : <Ionicons name="refresh" size={20} color={colors.green}/>}
          </Pressable>}
        </View>
        <View style={styles.mastheadRule} />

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
            {productionStep === "home" && (
              <View style={styles.recipeList}>
                <Pressable accessibilityRole="button" onPress={startProduction} style={styles.launch}>
                  <Ionicons name="scan-outline" size={27} color="#fff"/>
                  <View style={styles.headingCopy}>
                    <Text style={styles.launchTitle}>Create production paper</Text>
                    <Text style={styles.launchNote}>Choose recipes or GRN products and scan your sheet</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={19} color="#fff"/>
                </Pressable>
                <Text style={styles.groupLabel}>RECORDS</Text>
                <Pressable style={styles.menuRow} onPress={() => router.push("/production-history" as any)}>
                  <Ionicons name="time-outline" size={21} color={colors.green}/><Text style={[styles.recipeName,styles.headingCopy]}>Saved papers</Text><Ionicons name="chevron-forward" size={17} color={colors.green}/>
                </Pressable>
                <Pressable style={styles.menuRow} onPress={() => router.push("/recipe-manager" as any)}>
                  <Ionicons name="book-outline" size={21} color={colors.green}/><Text style={[styles.recipeName,styles.headingCopy]}>Manage recipes</Text><Ionicons name="chevron-forward" size={17} color={colors.green}/>
                </Pressable>
              </View>
            )}
            {savingPaper && <ActivityIndicator color={colors.green} />}
            {productionStep === "recipe" && (
              <View>
                <View style={styles.navRow}>
                  <Pressable hitSlop={8} onPress={() => {
                    if (allEntries.length && !savedPaperId) Alert.alert("Discard draft?", "All unsaved labels will be cleared.", [
                      {text:"Cancel",style:"cancel"}, {text:"Discard",style:"destructive",onPress:() => { setEntries([]); setProductionStep("home"); }}
                    ]);
                    else setProductionStep("home");
                  }} style={styles.backStep}><Ionicons name="arrow-back" size={18} color={colors.green} /><Text style={styles.historyButtonText}>Back</Text></Pressable>
                  <Text style={styles.historyButtonText}>{chosen.length} {chosen.length === 1 ? "paper" : "papers"} selected</Text>
                </View>
                {loaded && <View style={styles.setupBox}>
                  <Pressable style={styles.navRow} onPress={() => setGrnOpen(open => !open)} accessibilityRole="button" accessibilityState={{expanded:grnOpen}}>
                    <Ionicons name="list-outline" size={20} color={colors.green}/>
                    <Text style={[styles.recipeName,styles.headingCopy]}>GRN products only</Text>
                    {!!grnCodes.length && <Text style={styles.historyButtonText}>{grnCodes.length}</Text>}
                    <Ionicons name={grnOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.green}/>
                  </Pressable>
                  <Text style={[styles.recipeMeta,{marginBottom:8}]}>{grn ? grn.outputs.map(p => p.name).join(", ") : "Select marked products for one paper without input or wastage."}</Text>
                  {grnOpen && <>
                    <TextInput value={grnSearch} onChangeText={setGrnSearch} style={styles.input} placeholder="Search by product name or PLU" placeholderTextColor={colors.muted}/>
                    <View style={styles.navRow}>
                      <Text style={styles.historyButtonText}>{grnCodes.length} selected</Text>
                      <Pressable hitSlop={8} onPress={() => { setGrnCodes([]); setGrnSearch(""); }}><Text style={styles.historyButtonText}>Clear GRN</Text></Pressable>
                    </View>
                    {matches.map(product => {
                      const code = String(product.item_code);
                      const checked = grnCodes.includes(code);
                      return <Pressable key={code} style={[styles.productLink,{gap:10,paddingVertical:8}]} accessibilityRole="checkbox" accessibilityState={{checked}}
                        onPress={() => setGrnCodes(current => current.includes(code) ? current.filter(c => c !== code) : [...current, code])}>
                        <Ionicons name={checked ? "checkbox" : "square-outline"} size={22} color={checked ? colors.green : colors.muted}/>
                        <Text style={[styles.recipeName, styles.headingCopy]}>{cleanRecipeProductName(product.product_name)}</Text>
                        <Text style={styles.historyButtonText}>{code}</Text>
                      </Pressable>;
                    })}
                    {!matches.length && <Text style={styles.body}>{query ? "No matching GRN products." : "Open a product in Products and tick GRN only product. It appears here once its price is verified."}</Text>}
                    <Pressable style={styles.historyButton} onPress={() => router.push({pathname:"/(tabs)/learning",params:{requestKey:String(Date.now()),fromGrn:"manage"}} as any)}>
                      <Ionicons name="pricetag-outline" size={19} color={colors.green}/><Text style={styles.historyButtonText}>Mark existing products</Text>
                    </Pressable>
                    <Pressable style={styles.historyButton} onPress={() => router.push({pathname:"/(tabs)/learning",params:{requestKey:String(Date.now()),fromGrn:"1"}} as any)}>
                      <Ionicons name="add-circle-outline" size={19} color={colors.green}/><Text style={styles.historyButtonText}>Create a product</Text>
                    </Pressable>
                    <Pressable style={styles.navRow} onPress={() => {setGrnSearch(""); setGrnOpen(false);}}><Text style={styles.historyButtonText}>Done</Text><Ionicons name="checkmark" size={20} color={colors.green}/></Pressable>
                  </>}
                </View>}
                {!!staleCodes.length && loaded && <Pressable onPress={() => setGrnCodes(codes => codes.filter(c => !staleCodes.includes(c)))}>
                  <Text style={styles.errorText}>Remove unavailable GRN products ({staleCodes.join(", ")})</Text>
                </Pressable>}
                {!!conflicts.length && <Text style={styles.errorText}>PLU {conflicts.join(", ")} is selected twice. Keep each PLU on one paper.</Text>}
                {loaded && selectedRecipes.length !== selectedIds.length && <Pressable onPress={() => setSelectedIds(selectedRecipes.map(r => r.id))}><Text style={styles.errorText}>Remove unavailable recipe selections</Text></Pressable>}
                {loaded && recipes.length > 0 && <Text style={[styles.groupLabel,{marginBottom:10}]}>RECIPES WITH INPUT</Text>}
                {loading ? <ActivityIndicator color={colors.green} /> : recipes.length ? (
                  <View style={styles.recipeList}>
                    {recipes.map(recipe => {
                      const checked = selectedIds.includes(recipe.id);
                      const products = recipe.outputs.map(product => product.code + " " + product.name);
                      return <Pressable key={recipe.id} accessibilityRole="checkbox" accessibilityState={{checked}}
                        onPress={() => setSelectedIds(ids => ids.includes(recipe.id) ? ids.filter(id => id !== recipe.id) : [...ids, recipe.id])}
                        style={[styles.menuRow, checked && styles.picked]}>
                        <Ionicons name={checked ? "checkbox" : "square-outline"} size={24} color={checked ? colors.green : colors.muted}/>
                        <View style={styles.headingCopy}>
                          <Text style={styles.recipeName}>{recipe.name}</Text>
                          <Text style={styles.recipeMeta}>{recipe.issue ? "Input " + recipe.issue.code + " · " + recipe.issue.name : "No input or wastage"}</Text>
                          <Text style={styles.recipeMeta}>{products.map(name => "Output " + name).join("\n")}</Text>
                        </View>
                      </Pressable>;
                    })}
                  </View>
                ) : (
                  <View style={styles.emptyRecipe}>
                    <Text style={styles.body}>{loaded ? "No input recipes available. You can use GRN products only." : "Could not load recipes. Tap refresh above."}</Text>
                    <Pressable style={styles.primaryButton} onPress={() => router.push("/recipe-manager" as any)}>
                      <Ionicons name="add" size={18} color="#fff" /><Text style={styles.primaryText}>Create a recipe</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}
            {loaded && productionStep !== "work" && reviewNotes.length > 0 && (
              <Pressable style={[styles.notice,{marginTop:14}]} onPress={() => router.push("/recipe-manager" as any)}>
                <View style={styles.navRow}><Text style={styles.noticeTitle}>Review recipes ({reviewNotes.length})</Text><Ionicons name="chevron-forward" size={18} color={colors.brand}/></View>
                {reviewNotes.map((note,i) => <Text key={i} style={styles.recipeMeta}>{note}</Text>)}
              </Pressable>
            )}
            {productionStep === "work" && loading && (
              <View style={styles.panel}>
                <ActivityIndicator color={colors.green} />
                <Text style={styles.body}>Refreshing active barcode prices…</Text>
              </View>
            )}
            {productionStep === "work" && !loading && !selectedRecipe && (
              <View style={styles.panel}>
                <Text style={styles.sectionTitle}>Active recipe prices unavailable</Text>
                <Text style={styles.body}>Restore or train an active verified price for each product in Barcode Learning, then refresh. Your current draft labels are kept.</Text>
                <Pressable onPress={() => void loadRecipes()} style={styles.primaryButton}><Ionicons name="refresh" size={18} color="#fff" /><Text style={styles.primaryText}>Refresh active prices</Text></Pressable>
                <Pressable onPress={() => setProductionStep("recipe")} style={styles.historyButton}><Text style={styles.historyButtonText}>Choose another recipe</Text></Pressable>
              </View>
            )}
            {productionStep === "work" && !loading && selectedRecipe && !savingPaper && (
              <>
                <View style={styles.panel}>
                  <View style={styles.panelHeader}>
                    <Text style={styles.sectionTitle}>Selected recipe</Text>
                    <Pressable onPress={() => { setProductionStep("recipe"); }} accessibilityRole="button" accessibilityLabel="Change selected recipe">
                      <Text style={styles.historyButtonText}>Change recipe</Text>
                    </Pressable>
                  </View>
                  {groups.length > 1 && groups.map(group => (
                    <Pressable key={group.recipe.id} style={styles.recipeOption} onPress={() => { setSelectedId(group.recipe.id); setLabelView("review"); }}>
                      <Ionicons name={group.recipe.id === selectedId ? "radio-button-on" : "radio-button-off"} size={18} color={colors.green}/>
                      <View style={{flex:1}}>
                        <Text style={styles.recipeName}>{group.recipe.name}</Text>
                        <Text style={styles.recipeMeta}>{group.entries.length} labels · {!group.entries.length ? "No paper" : group.ready ? "Ready" : "Check labels"}</Text>
                      </View>
                    </Pressable>
                  ))}
                  {!!excluded.length && <View>
                    <Text style={styles.errorText}>Unmatched labels excluded from totals</Text>
                    {excluded.map((value,i) => <Text style={styles.body} key={i}>{value}</Text>)}
                    <Pressable style={styles.historyButton} onPress={() => setExcluded([])}><Text style={styles.historyButtonText}>I checked these labels. Exclude them.</Text></Pressable>
                  </View>}
                  <Text style={styles.recipeName}>{selectedRecipe.name}</Text>
                  {!selectedRecipe.issue && <Text style={styles.body}>One GRN paper · totals by PLU · no input or wastage</Text>}
                  {selectedRecipe.issue && <Text style={styles.recipeMeta}>Input: {selectedRecipe.issue.name} · PLU {selectedRecipe.issue.code} · {(selectedRecipe.priceVersions[selectedRecipe.issue.code] ?? []).map(version => formatMoney(version.unitPriceFils) + " BD/kg").join(" / ")}</Text>}
                  {selectedRecipe.outputs.map(output => (
                    <Text key={output.code} style={styles.recipeMeta}>Output: {output.name} · PLU {output.code} · {(selectedRecipe.priceVersions[output.code] ?? []).map(version => formatMoney(version.unitPriceFils) + " BD/kg").join(" / ")}</Text>
                  ))}
                  <Text style={styles.body}>Only active verified prices are used. Check that the printed label uses an active price.</Text>
                  <Pressable accessibilityRole="button" onPress={() => void loadRecipes()} style={styles.historyButton}><Ionicons name="refresh" size={17} color={colors.green} /><Text style={styles.historyButtonText}>Refresh active prices</Text></Pressable>
                </View>
                <View style={styles.workflowRail}>
                  {([
                    { key: "details" as const, number: "01", label: "Batch" },
                    { key: "scan" as const, number: "02", label: "Labels" },
                    { key: "review" as const, number: "03", label: "Check" },
                    { key: "summary" as const, number: "04", label: "Finish" }
                  ]).map((step, index) => (
                    <Pressable key={step.key} disabled={!!savedPaperId && step.key !== "summary"} onPress={() => setWorkStage(step.key)} style={[styles.workflowStep, workStage === step.key && styles.workflowStepActive, index < 3 && styles.workflowStepDivider]}>
                      <Text style={[styles.workflowNumber, workStage === step.key && styles.workflowTextActive]}>{step.number}</Text>
                      <Text style={[styles.workflowLabel, workStage === step.key && styles.workflowTextActive]}>{step.label}</Text>
                    </Pressable>
                  ))}
                </View>

                {workStage === "details" && (
                <View style={styles.panel}>
                  <Text style={styles.sectionTitle}>Production paper details</Text>
                  <TextInput style={styles.input} value={paperDate} onChangeText={value => { setPaperDate(value); setSavedPaperId(null); }} placeholder="Production date (YYYY-MM-DD)" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperPlant} onChangeText={value => { setPaperPlant(value); setSavedPaperId(null); }} placeholder="Plant / Section" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperStaff} onChangeText={value => { setPaperStaff(value); setSavedPaperId(null); }} placeholder="Staff name" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperReference} onChangeText={value => { setPaperReference(value); setSavedPaperId(null); }} placeholder="Document reference (optional)" placeholderTextColor={colors.muted} />
                  <Pressable style={styles.stageContinue} onPress={() => setWorkStage("scan")}><Text style={styles.stageContinueText}>Continue to label intake</Text><Ionicons name="arrow-forward" size={17} color="#fff"/></Pressable>
                </View>
                )}

                {workStage === "scan" && (
                <View style={styles.panel}>
                  <Text style={styles.sectionTitle}>Scan sheets or add barcodes</Text>
                  {!selectedRecipe.issue ? <Text style={styles.body}>Photograph the stickers together or scan them individually. Each sticker counts once. Check the number per PLU before saving.</Text> :
                  <Text style={styles.body}>Scan a full sheet to detect and crop every recipe label, including the input product. Labels are read column-by-column from top to bottom. An input pairs only with the first recipe output label below it in the same column; empty gaps are allowed. Other output labels remain standalone.</Text>}
                  <Text style={styles.manualEntryTitle}>Add a barcode manually</Text>
                  {selectedRecipe.issue && <View style={styles.sourceRow}>
                    <Pressable onPress={() => setEntryKind("normal")} style={[styles.sourceButton, entryKind === "normal" && styles.sourceActive]}>
                      <Text style={[styles.sourceText, entryKind === "normal" && styles.sourceTextActive]}>Normal output</Text>
                    </Pressable>
                    <Pressable onPress={() => setEntryKind("input")} style={[styles.sourceButton, entryKind === "input" && styles.sourceActive]}>
                      <Text style={[styles.sourceText, entryKind === "input" && styles.sourceTextActive]}>Input batch</Text>
                    </Pressable>
                  </View>}
                  {selectedRecipe.issue && entryKind === "input" && (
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
                      <Text style={styles.photoButtonText}>Choose photos</Text>
                    </Pressable>
                  </View>
                  <Pressable style={styles.primaryButton} onPress={addLabel}>
                    <Ionicons name="add" size={18} color="#fff" />
                    <Text style={styles.primaryText}>Add label for review</Text>
                  </Pressable>
                  <Text style={styles.helper}>For both input and output labels, Production Paper calculates weight, unit price and total from the EAN-13 barcode and all saved price versions for that PLU. This is especially important when an input PLU has multiple saved prices. A label can be confirmed only when exactly one price version and weight match. You can edit a detected value to correct it, but confirmation is blocked unless it matches the barcode-derived result exactly.</Text>
                  <View style={styles.intakeFooter}><Text style={styles.intakeCount}>{allEntries.length} labels · {papers.length} papers</Text><Pressable style={styles.stageContinue} onPress={() => setWorkStage("review")}><Text style={styles.stageContinueText}>Review collected labels</Text><Ionicons name="arrow-forward" size={17} color="#fff"/></Pressable></View>
                </View>
                )}

                {workStage === "summary" && (
                <Animated.View style={[styles.panel, { transform: [{ scale: totalsPulse }] }]}>
                  <View style={styles.panelHeader}>
                    <Text style={styles.sectionTitle}>Batch summary</Text>
                    <Text style={styles.count}>{papers.length} papers</Text>
                  </View>
                  {papers.map(({recipe: selectedRecipe, totals, counts}) => <View key={selectedRecipe.id}>
                  <Text style={styles.recipeName}>{selectedRecipe.name}</Text>
                  {!selectedRecipe.issue && <Text style={styles.body}>One GRN paper · totals by PLU · no input or wastage</Text>}
                  {selectedRecipe.issue && !totals.batches && chosen.filter(r => r.issue).length > 1 && <Text style={styles.errorText}>Add the matching input and output pair.</Text>}
                  {selectedRecipe.issue && <View style={styles.totalRow}><Text style={styles.totalLabel}>Paired recipe input / source weight</Text><Text style={styles.totalValue}>{formatKg(totals?.issueGrams ?? 0)} kg</Text></View>}
                  {selectedRecipe.outputs.filter(output => selectedRecipe.issue || counts[output.code]).map(output => (
                    <View style={styles.totalRow} key={output.code}>
                      <Text style={styles.totalLabel}>{output.name} · PLU {output.code} · {counts[output.code] ?? 0} labels</Text>
                      <Text style={styles.totalValue}>{formatKg(totals?.outputGrams[output.code] ?? 0)} kg</Text>
                    </View>
                  ))}
                  {selectedRecipe.issue && <View style={styles.totalRow}><Text style={styles.totalLabel}>Wastage</Text><Text style={styles.totalValue}>{formatKg(totals?.wastageGrams ?? 0)} kg</Text></View>}
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>Output products total</Text><Text style={styles.totalValue}>{formatKg(totals?.finishedGrams ?? 0)} kg</Text></View>
                  {selectedRecipe.issue && <View style={styles.totalRow}><Text style={styles.totalLabel}>Total Production Output (including wastage)</Text><Text style={styles.totalValue}>{formatKg((totals?.finishedGrams ?? 0) + (totals?.wastageGrams ?? 0))} kg</Text></View>}
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>Finished product value</Text><Text style={styles.totalValue}>{formatMoney(totals?.finishedValueFils ?? 0)} BD</Text></View>
                  {totals?.errors.map((error, index) => <Text style={styles.errorText} key={index}>{error}</Text>)}
                  </View>)}
                  <View style={styles.paperActions}>
                    <Pressable style={[styles.paperActionPrimary, (!canFinalize || savingPaper || !!savedPaperId) && styles.actionDisabled]} onPress={() => void saveProductionPaper()} disabled={!canFinalize || savingPaper || !!savedPaperId}>
                      {savingPaper ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="cloud-upload-outline" size={17} color="#fff" />}
                      <Text style={styles.paperActionPrimaryText}>{savedPaperId ? "Saved to cloud" : "Save " + papers.length + " paper(s)"}</Text>
                    </Pressable>
                    <Pressable style={[styles.paperActionSecondary, !canFinalize && styles.actionDisabled]} onPress={() => void exportProductionPdf()} disabled={!canFinalize}>
                      <Ionicons name="document-text-outline" size={17} color={colors.green} />
                      <Text style={styles.paperActionSecondaryText}>Export PDF</Text>
                    </Pressable>
                  </View>
                  {!canFinalize && <Text style={styles.helper}>Check excluded barcodes and confirm all labels. Only recipes with inputs need pairs.</Text>}
                  {savedPaperId ? <Pressable style={styles.stageBack} onPress={() => setProductionStep("home")}><Text style={styles.stageBackText}>Start a new batch</Text></Pressable> :
                  <Pressable style={styles.stageBack} onPress={() => setWorkStage("review")}><Ionicons name="arrow-back" size={16} color={colors.brand}/><Text style={styles.stageBackText}>Return to label check</Text></Pressable>}
                </Animated.View>
                )}

                {workStage === "review" && (
                <View style={styles.panel}>
                  <View style={styles.panelHeader}>
                    <Text style={styles.sectionTitle}>Label verification</Text>
                    <Pressable onPress={clearPaper}><Text style={styles.clearText}>Clear batch</Text></Pressable>
                  </View>
                  <View style={styles.labelQueueTabs}>
                    {([
                      { key: "review" as const, title: "Review needed", count: labelGroups.review.length },
                      { key: "unconfirmed" as const, title: "Unconfirmed", count: labelGroups.unconfirmed.length },
                      { key: "confirmed" as const, title: "Confirmed", count: labelGroups.confirmed.length }
                    ]).map(tab => (
                      <Pressable key={tab.key} onPress={() => setLabelView(tab.key)}
                        style={[styles.labelQueueTab, labelView === tab.key && styles.labelQueueTabActive]}>
                        <Text style={[styles.labelQueueTabText, labelView === tab.key && styles.labelQueueTabTextActive]}>{tab.title} ({tab.count})</Text>
                      </Pressable>
                    ))}
                  </View>
                  {entries.length === 0 ? <Text style={styles.emptyText}>No labels added yet. Scan or enter a barcode to begin.</Text> :
                    visibleLabels.length === 0 ? <Text style={styles.emptyText}>No {labelView === "review" ? "review-needed" : labelView} labels. Confirming a label moves it to Confirmed and advances the queue.</Text> :
                    visibleLabels.map((entry, index) => {
                      const check = verifyProductionLabel(entry, selectedRecipe);
                      const code = decodeBarcode(entry.barcode, selectedRecipe);
                      const product = !("error" in code)
                        ? selectedRecipe.issue?.code === code.code ? selectedRecipe.issue : selectedRecipe.outputs.find(p => p.code === code.code)
                        : null;
                      return (
                        <View style={styles.labelRow} key={entry.id}>
                          <View style={styles.labelNumber}><Text style={styles.labelNumberText}>{index + 1}</Text></View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.labelProduct}>{product?.name ?? "Unrecognized label"}</Text>
                            <Text style={styles.labelMeta}>{entry.barcode} · {entry.kind === "input" ? "Input product" : "Output product"}{entry.sheetColumn ? " · Column " + entry.sheetColumn + ", row " + (entry.sheetRow ?? "—") : ""}</Text>
                            <View style={styles.labelWeightPill}>
                              <Text style={styles.labelWeightCaption}>BARCODE-CALCULATED VALUES</Text>
                              <Text style={styles.labelWeightValue}>Weight: {entry.weight || "Not uniquely determined"} kg</Text>
                              <Text style={styles.labelWeightValue}>Unit price: {entry.unit || "Not matched"} BD/kg</Text>
                              <Text style={styles.labelWeightValue}>Total: {entry.printed || "Not matched"} BD</Text>
                              {entry.matchedProfileId ? <Text style={styles.labelMeta}>Matched price profile: {entry.matchedProfileId}</Text> : null}
                            </View>
                            <Text style={[styles.labelStatus, entry.confirmed ? styles.labelConfirmed : styles.labelPending]}>
                              {entry.confirmed
                                ? entry.autoConfirmed
                                  ? "Auto-confirmed · Single saved price profile"
                                  : "Confirmed for production"
                                : !check.ok
                                  ? "Under Review · Verification failed"
                                  : entry.reviewReason
                                    ? "Calculated · Visual confirmation needed"
                                    : (entry.weight || entry.unit || entry.printed)
                                      ? "Predicted values · Review required"
                                      : "Unconfirmed · Values not detected"}
                            </Text>
                            {!check.ok && <Text style={styles.errorText}>{check.reason}</Text>}
                            {entry.autoConfirmed && Boolean(entry.reviewReason) && <Text style={styles.helper}>
                              One saved price profile and the encoded barcode total produced a unique calculated result, so this label was confirmed automatically. OCR could not fully verify the print; please check the sticker visually.
                            </Text>}
                            {!entry.confirmed && <Text style={styles.helper}>
                              {check.ok && entry.reviewReason
                                ? "The barcode and saved recipe produced one valid result. Check the printed label once, then confirm."
                                : "Weight, unit price and total are checked against the encoded barcode price and saved recipe. Any unresolved mismatch stays Under Review."}
                            </Text>}
                            {entry.photoUri ? <Image source={{ uri: entry.photoUri }} style={styles.labelReferenceImage} resizeMode="contain" /> : null}
                            <View style={styles.labelActions}>
                              {!entry.confirmed && (
                                <Pressable
                                  style={styles.confirmButton}
                                  onPress={() => confirmLabel(entry)}
                                  hitSlop={12}
                                  accessibilityRole="button"
                                  accessibilityLabel="Confirm label"
                                  android_ripple={{ color: colors.greenSoft }}
                                >
                                  <Ionicons name="checkmark-circle-outline" size={16} color={colors.green} />
                                  <Text style={styles.confirmButtonText}>Confirm label</Text>
                                </Pressable>
                              )}
                              <Pressable onPress={() => editLabel(entry)} hitSlop={10} accessibilityRole="button" accessibilityLabel="View or edit label">
                                <Text style={styles.editText}>View / Edit</Text>
                              </Pressable>
                            </View>
                          </View>
                          <Pressable onPress={() => { setEntries(current => current.filter(item => item.id !== entry.id)); setSavedPaperId(null); }} hitSlop={10}>
                            <Ionicons name="trash-outline" size={18} color={colors.danger} />
                          </Pressable>
                        </View>
                      );
                    })}
                  <Pressable style={styles.stageContinue} onPress={() => setWorkStage("summary")}><Text style={styles.stageContinueText}>View production totals</Text><Ionicons name="arrow-forward" size={17} color="#fff"/></Pressable>
                </View>
                )}
              </>
            )}
          </>
        )}
        {!!message && <Text style={styles.message}>{message}</Text>}
      </ScrollView>
      {session && productionStep === "recipe" && loaded && (
        <View style={styles.actionDock}>
          {!!conflicts.length && <Text style={styles.errorText}>Duplicate PLU {conflicts.join(", ")}</Text>}
                    <Pressable disabled={!available || !chosen.length} style={[styles.primaryButton, styles.continueButton, (!available || !chosen.length) && {backgroundColor:"#615F58"}]} onPress={() => {
                      const start = () => {
                        setSelectedId(chosen[0].id); setEntries([]); setExcluded([]); setNextId(1); resetLabelFields();
                        setMessage(""); setSavedPaperId(null); setWorkStage("details"); setProductionStep("work");
                      };
                      if (allEntries.length && !savedPaperId) Alert.alert("Replace draft?", "This clears all labels in this batch.", [
                        {text:"Cancel",style:"cancel"}, {text:"Replace",style:"destructive",onPress:start}
                      ]);
                      else start();
                    }}><Text style={styles.primaryText}>{chosen.length ? "Continue (" + chosen.length + ")" : "Select products or recipes"}</Text></Pressable>
        </View>
      )}

      <Modal visible={photoEditorVisible} animationType="slide" onRequestClose={cancelPhotoEditing}>
        <View style={styles.photoEditorScreen}>
          <View style={styles.photoEditorHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.photoEditorTitle}>Prepare production photo</Text>
              <Text style={styles.photoEditorSubtitle}>
                Photo {photoEditorIndex + 1} of {photoEditorAssets.length} · Rotate or draw around the sheet area to crop before scanning
              </Text>
            </View>
            <Pressable onPress={cancelPhotoEditing} hitSlop={12}>
              <Ionicons name="close" size={27} color="#fff" />
            </Pressable>
          </View>
          {editorPhoto && (
            <>
              <View style={styles.photoEditorBody}>
                <View
                  style={[styles.photoEditorFrame, { aspectRatio: editorPhoto.width / Math.max(1, editorPhoto.height) }]}
                  onLayout={event => setPhotoEditorLayout({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
                  onStartShouldSetResponder={() => photoCropMode && !photoEditorBusy}
                  onMoveShouldSetResponder={() => photoCropMode && !photoEditorBusy}
                  onResponderGrant={event => {
                    if (!photoCropMode || !photoEditorLayout.width || !photoEditorLayout.height) return;
                    const point = {
                      x: event.nativeEvent.locationX * editorPhoto.width / photoEditorLayout.width,
                      y: event.nativeEvent.locationY * editorPhoto.height / photoEditorLayout.height
                    };
                    setPhotoCropStart(point);
                    setPhotoCropSelection({ ...point, width: 0, height: 0 });
                  }}
                  onResponderMove={event => {
                    if (!photoCropStart || !photoEditorLayout.width || !photoEditorLayout.height) return;
                    const x = event.nativeEvent.locationX * editorPhoto.width / photoEditorLayout.width;
                    const y = event.nativeEvent.locationY * editorPhoto.height / photoEditorLayout.height;
                    setPhotoCropSelection({
                      x: Math.min(photoCropStart.x, x),
                      y: Math.min(photoCropStart.y, y),
                      width: Math.abs(x - photoCropStart.x),
                      height: Math.abs(y - photoCropStart.y)
                    });
                  }}
                  onResponderRelease={() => setPhotoCropStart(null)}
                >
                  <Image source={{ uri: editorPhoto.uri }} style={StyleSheet.absoluteFillObject} resizeMode="stretch" />
                  {!!photoCropSelection && photoEditorLayout.width > 0 && (
                    <View pointerEvents="none" style={{
                      position: "absolute",
                      left: photoCropSelection.x / editorPhoto.width * photoEditorLayout.width,
                      top: photoCropSelection.y / editorPhoto.height * photoEditorLayout.height,
                      width: photoCropSelection.width / editorPhoto.width * photoEditorLayout.width,
                      height: photoCropSelection.height / editorPhoto.height * photoEditorLayout.height,
                      borderWidth: 2, borderColor: "#35E68B", backgroundColor: "rgba(25,190,105,0.12)"
                    }} />
                  )}
                </View>
                <Text style={styles.photoEditorHint}>
                  {photoCropMode ? "Drag over the photo to mark the area to keep." : "Use Crop to select the sheet area, or rotate the photo."}
                </Text>
                {!!photoCropSelection && (
                  <Text style={styles.photoEditorCropMeta}>
                    Crop selected: {Math.round(photoCropSelection.width)} × {Math.round(photoCropSelection.height)} px
                  </Text>
                )}
              </View>
              <View style={styles.photoEditorActions}>
                <Pressable onPress={() => { setPhotoCropMode(value => !value); setPhotoCropSelection(null); }} disabled={photoEditorBusy} style={[styles.photoEditorTool, photoCropMode && styles.photoEditorToolActive]}>
                  <Ionicons name="crop-outline" size={21} color="#fff" />
                  <Text style={styles.photoEditorToolText}>{photoCropMode ? "Cropping…" : "Crop"}</Text>
                </Pressable>
                <Pressable onPress={() => void rotateEditorPhoto()} disabled={photoEditorBusy} style={styles.photoEditorRotate}>
                  <Ionicons name="refresh" size={23} color="#fff" />
                </Pressable>
              </View>
              <View style={styles.photoEditorFooter}>
                <Pressable onPress={cancelPhotoEditing} disabled={photoEditorBusy} style={styles.photoEditorCancel}>
                  <Text style={styles.photoEditorCancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => void applyPhotoEditor()} disabled={photoEditorBusy} style={styles.photoEditorApply}>
                  {photoEditorBusy ? <ActivityIndicator color="#fff" /> : (
                    <Text style={styles.photoEditorApplyText}>
                      {photoEditorIndex + 1 < photoEditorAssets.length ? "Apply & next photo" : "Apply & start scanning"}
                    </Text>
                  )}
                </Pressable>
              </View>
            </>
          )}
        </View>
      </Modal>

      <Modal visible={!!scanStage} animationType="fade" onRequestClose={() => setScanStage(null)}>
        <View style={styles.sheetScanScreen}>
          <View style={styles.sheetScanHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetScanTitle}>Scanning production sheet</Text>
              <Text style={styles.sheetScanSubtitle}>
                {scanStage?.total
                  ? `Barcode ${scanStage.current || 0} of ${scanStage.total} · Photo ${scanStage.photoNumber} of ${scanStage.photoTotal}`
                  : `Finding EAN-13 barcodes · Photo ${scanStage?.photoNumber ?? 1} of ${scanStage?.photoTotal ?? 1}`}
              </Text>
            </View>
            <Pressable onPress={() => setScanStage(null)} hitSlop={10}>
              <Ionicons name="close" size={27} color="#fff" />
            </Pressable>
          </View>
          {scanStage && (
            <View style={styles.sheetScanBody}>
              <View
                key={scanStage.uri}
                style={[styles.sheetImageFrame, { width: "100%", aspectRatio: scanStage.width / scanStage.height }]}
                onLayout={event => setScanImageLayout({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
              >
                <Image source={{ uri: scanStage.uri }} style={StyleSheet.absoluteFillObject} resizeMode="stretch" />
                {scanImageLayout.width > 0 && scanImageLayout.height > 0 && scanStage.detections.map((detection, index) => {
                  const active = scanStage.activeBarcode === detection.barcode &&
                    scanStage.activeBounds?.x === detection.bounds.x &&
                    scanStage.activeBounds?.y === detection.bounds.y;
                  const left = detection.bounds.x / scanStage.width * scanImageLayout.width;
                  const top = detection.bounds.y / scanStage.height * scanImageLayout.height;
                  const width = detection.bounds.width / scanStage.width * scanImageLayout.width;
                  const height = detection.bounds.height / scanStage.height * scanImageLayout.height;
                  return (
                    <Animated.View key={detection.barcode + "-" + index}
                      style={[
                        styles.barcodeGreenMask,
                        { left, top, width: Math.max(width, 18), height: Math.max(height, 18) },
                        active && { opacity: sheetMaskAnim, borderWidth: 3, backgroundColor: "rgba(25,190,105,0.30)" },
                        !active && { opacity: 0.8 }
                      ]}>
                      <View style={styles.barcodeMaskTag}>
                        <Ionicons name="checkmark-circle" size={13} color="#fff" />
                        <Text style={styles.barcodeMaskText}>{index + 1}</Text>
                      </View>
                    </Animated.View>
                  );
                })}
                {scanStage.detections.length === 0 && <Animated.View style={[styles.sheetScanLaser, { opacity: sheetMaskAnim, transform: [{ translateY: sheetLaserY }] }]} />}
              </View>
              <Text style={styles.sheetScanStatus}>
                {scanStage.total
                  ? (scanStage.activeBarcode ? `Reading label ${scanStage.current}: ${scanStage.activeBarcode}` : `${scanStage.total} barcode(s) detected. Preparing individual labels…`)
                  : "Looking for barcodes across the sheet…"}
              </Text>
              <Text style={styles.sheetScanHint}>Each detected barcode is highlighted in green while its individual sticker is prepared.</Text>
              <View style={styles.sheetScanProgressTrack}>
                <View style={[styles.sheetScanProgressFill, { width: scanStage.total ? `${Math.round((scanStage.current / scanStage.total) * 100)}%` : "8%" }]} />
              </View>
            </View>
          )}
        </View>
      </Modal>

      <Modal visible={editModalVisible} animationType="slide" presentationStyle="fullScreen" onRequestClose={cancelLabelEdit}>
        <View style={styles.editScreen}>
          <View style={styles.editHeader}>
            <Pressable onPress={cancelLabelEdit} hitSlop={10}><Ionicons name="arrow-back" size={24} color={colors.ink} /></Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.editTitle}>Edit production label</Text>
              <Text style={styles.editSubtitle}>Review or correct the information using the physical sticker as reference.</Text>
            </View>
          </View>
          <ScrollView contentContainerStyle={styles.editContent} keyboardShouldPersistTaps="handled">
            {editingEntry?.photoUri ? <Image source={{ uri: editingEntry.photoUri }} style={styles.editStickerPreview} resizeMode="contain" /> : null}
            <View style={styles.editInstructions}>
              <Ionicons name="information-circle-outline" size={20} color={colors.green} />
              <Text style={styles.editInstructionsText}>Barcode: {editingEntry?.barcode || "—"}. Values already calculated from the barcode and saved recipe are filled in. Enter only a blank value if the barcode still matches more than one saved price/weight combination.</Text>
            </View>
            {editingEntry && <>
              <Text style={styles.editFieldLabel}>Label weight (kg)</Text>
              <TextInput style={styles.input} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="Calculated from barcode when possible" placeholderTextColor={colors.muted} />
              <Text style={styles.editFieldLabel}>Unit price (BD/kg)</Text>
              <TextInput style={styles.input} value={unit} onChangeText={setUnit} keyboardType="decimal-pad" placeholder="Enter the unit price printed on the label" placeholderTextColor={colors.muted} />
              {!!unit.trim() && <Text style={styles.ocrDebugText}>Check or correct this value against the physical label. It will be matched against every saved price profile.</Text>}
              {!!editingEntry?.ocrText && <Text style={styles.ocrDebugText}>OCR text: {editingEntry.ocrText.trim()}</Text>}
              {editingEntry && !editingEntry.ocrText && <Text style={styles.ocrDebugText}>OCR did not read this sticker. The app has already calculated every value it can from the barcode and saved recipe. Only blank values need your input.</Text>}
            </>}
            {!!message && <Text style={styles.editError}>{message}</Text>}
            <View style={styles.editActions}>
              <Pressable style={styles.editCancelButton} onPress={cancelLabelEdit}><Text style={styles.editCancelText}>Cancel</Text></Pressable>
              <Pressable style={styles.editSaveButton} onPress={saveLabelEdit}><Text style={styles.editSaveText}>Save corrections</Text></Pressable>
            </View>
          </ScrollView>
        </View>
      </Modal>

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
  reloadButton: { width:44, height:44, alignItems:"center", justifyContent:"center" },
  launch: { flexDirection:"row", alignItems:"center", gap:12, padding:16, borderRadius:12, backgroundColor:colors.brand },
  launchTitle: { color:"#fff", fontSize:16, fontWeight:"800" },
  launchNote: { color:"#FFF4ED", fontSize:12, lineHeight:17, marginTop:5 },
  menuRow: { flexDirection:"row", alignItems:"center", gap:12, minHeight:58, padding:14, borderRadius:10, borderWidth:1, borderColor:colors.line, backgroundColor:colors.surface },
  picked: { borderColor:colors.green, backgroundColor:colors.greenSoft },
  groupLabel: { color:colors.muted, fontSize:11, fontWeight:"800", letterSpacing:1.3, marginTop:16, marginBottom:2 },
  setupBox: { marginTop:14, paddingHorizontal:14, paddingVertical:6, borderRadius:10, borderColor:colors.line, borderWidth:1, backgroundColor:colors.surface },
  navRow: { flexDirection:"row", justifyContent:"space-between", alignItems:"center", minHeight:44, gap:8 },
  productLink: { flexDirection:"row", alignItems:"center", minHeight:48, borderTopWidth:1, borderTopColor:colors.line, marginTop:5 },
  actionDock: { paddingHorizontal:16, paddingVertical:10, backgroundColor:colors.surface, borderTopColor:colors.line, borderTopWidth:1 },
  continueButton: { marginTop:0, borderRadius:9, paddingHorizontal:10, paddingVertical:10 },
  workflowRail: { flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.ink, marginBottom: 16, backgroundColor: colors.surface },
  workflowStep: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 10, gap: 3 },
  workflowStepActive: { backgroundColor: colors.brand },
  workflowStepDivider: { borderRightWidth: 1, borderRightColor: colors.line },
  workflowNumber: { color: colors.muted, fontFamily: type.mono, fontSize: 9 },
  workflowLabel: { color: colors.ink, fontSize: 10, fontWeight: "800" },
  workflowTextActive: { color: "#FFFFFF" },
  stageContinue: { minHeight: 47, backgroundColor: colors.brand, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 14, marginTop: 16 },
  stageContinueText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800" },
  stageBack: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 12, marginTop: 5 },
  stageBackText: { color: colors.brand, fontSize: 11, fontWeight: "800" },
  intakeFooter: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 15, paddingTop: 12 },
  intakeCount: { color: colors.muted, fontSize: 10, fontWeight: "800" },
  masthead: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 12 },
  pageMark: { width: 30, height: 30, borderWidth: 1, borderColor: colors.brand, alignItems: "center", justifyContent: "center" },
  pageMarkText: { color: colors.brand, fontFamily: type.display, fontSize: 13, fontWeight: "700" },
  mastheadRule: { height: 2, backgroundColor: colors.ink, marginBottom: 12 },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 44 },
  eyebrow: { color: colors.brand, fontSize: 8, fontWeight: "900", letterSpacing: 1.2, marginBottom: 3 },
  headingRow: { flexDirection: "row", alignItems: "center", marginBottom: 22, gap: 14 },
  headingCopy: { flex: 1 },
  icon: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  title: { color: colors.ink, fontFamily: type.display, fontSize: 25, lineHeight: 30, fontWeight: "700" },
  description: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderRadius: 0, padding: 14, marginBottom: 15 },
  panelHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 13 },
  sectionTitle: { color: colors.ink, fontFamily: type.display, fontSize: 18, fontWeight: "700" },
  body: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 7, marginBottom: 12 },
  notice: { backgroundColor: colors.amberSoft, padding: 16, borderRadius: radius.lg },
  noticeTitle: { color: colors.ink, fontWeight: "700", fontSize: 14 },
  input: { minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: 0, paddingHorizontal: 12, color: colors.ink, fontSize: 14, marginTop: 9, backgroundColor: "#FFFDF7" },
  primaryButton: { minHeight: 48, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, marginTop: 12 },
  primaryText: { flexShrink:1, textAlign:"center", color: "#fff", fontWeight: "700", fontSize: 14 },
  recipeList: { gap: 10 },
  homeHeroIcon: { width: 58, height: 58, borderRadius: 18, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center", marginBottom: 16 },
  historyButton: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8, borderRadius: radius.md, backgroundColor: colors.greenSoft },
  historyButtonText: { flexShrink:1, color: colors.green, fontSize: 12, fontWeight: "800" },
  backStep: { minHeight:44, flexDirection: "row", alignItems: "center", gap: 6 },
  emptyRecipe: { paddingTop: 8 },
  manualEntryTitle: { color: colors.ink, fontSize: 12, fontWeight: "800", marginTop: 16, marginBottom: 4 },
  recipeOption: { flexDirection: "row", alignItems: "center", padding: 13, borderRadius: 0, borderWidth: 0, borderBottomWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  recipeSelected: { backgroundColor: colors.brand, borderColor: colors.green },
  recipeName: { color: colors.ink, fontSize: 15, fontWeight: "700" },
  recipeMeta: { color: "#58574F", fontSize: 12, lineHeight: 17, marginTop: 4 },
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
  cameraButton: { marginTop: 9, backgroundColor: colors.brand, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, flexDirection: "row", alignItems: "center", gap: 6 },
  cameraText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  helper: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 10 },
  count: { color: colors.muted, fontSize: 11, fontWeight: "600" },
  paperActions: { flexDirection: "row", gap: 8, marginTop: 15 },
  paperActionPrimary: { flex: 1, minHeight: 46, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 10 },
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
  labelQueueTabs: { flexDirection: "row", flexWrap: "nowrap", gap: 6, marginBottom: 10 },
  labelQueueTab: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 9, paddingVertical: 8, backgroundColor: colors.surface },
  labelQueueTabActive: { borderColor: colors.green, backgroundColor: colors.greenSoft },
  labelQueueTabText: { color: colors.muted, fontSize: 9, fontWeight: "700" },
  labelQueueTabTextActive: { color: colors.green },
  labelRow: { flexDirection: "row", gap: 10, alignItems: "flex-start", paddingVertical: 13, borderTopWidth: 1, borderTopColor: colors.line },
  labelNumber: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  labelNumberText: { color: colors.green, fontSize: 11, fontWeight: "700" },
  labelProduct: { color: colors.ink, fontSize: 13, fontWeight: "800" },
  labelMeta: { color: colors.muted, fontSize: 10, marginTop: 3 },
  labelWeightPill: { alignSelf: "stretch", backgroundColor: colors.greenSoft, borderRadius: radius.md, paddingVertical: 9, paddingHorizontal: 11, marginTop: 8, borderWidth: 1, borderColor: colors.line },
  labelWeightCaption: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 0.7, marginBottom: 2 },
  labelWeightValue: { color: colors.green, fontSize: 14, lineHeight: 20, fontWeight: "800", fontVariant: ["tabular-nums"], marginTop: 2 },
  labelStatus: { fontSize: 10, fontWeight: "700", marginTop: 5 },
  labelConfirmed: { color: colors.green },
  labelPending: { color: colors.amber },
  labelActions: { flexDirection: "row", gap: 18, marginTop: 8 },
  labelReferenceImage: { width: 180, height: 110, marginTop: 9, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas },
  confirmText: { color: colors.green, fontSize: 11, fontWeight: "800" },
  confirmButton: { minHeight: 44, minWidth: 142, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.green, backgroundColor: colors.greenSoft, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  confirmButtonText: { color: colors.green, fontSize: 12, fontWeight: "900" },
  editText: { color: colors.ink, fontSize: 11, fontWeight: "700" },
  message: { color: colors.green, fontSize: 12, lineHeight: 18, paddingHorizontal: 3, marginBottom: 12 },
  photoEditorScreen: { flex: 1, backgroundColor: colors.canvas, paddingTop: Platform.OS === "android" ? 38 : 54 },
  photoEditorHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 14 },
  photoEditorTitle: { color: colors.ink, fontFamily: type.display, fontSize: 21, fontWeight: "700" },
  photoEditorSubtitle: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 5 },
  photoEditorBody: { flex: 1, justifyContent: "center", paddingHorizontal: 14 },
  photoEditorFrame: { width: "100%", maxHeight: 490, alignSelf: "center", overflow: "hidden", borderRadius: 0, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  photoEditorHint: { color: "#B9C9BE", fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 14 },
  photoEditorCropMeta: { color: "#35E68B", fontSize: 11, fontWeight: "700", textAlign: "center", marginTop: 7 },
  photoEditorActions: { flexDirection: "row", gap: 8, paddingHorizontal: 14, paddingBottom: 12 },
  photoEditorTool: { minWidth: 112, minHeight: 48, borderRadius: 0, backgroundColor: colors.greenSoft, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  photoEditorToolActive: { backgroundColor: colors.brand },
  photoEditorRotate: { width: 50, height: 50, borderRadius: 0, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  photoEditorToolText: { color: "#fff", fontSize: 10, fontWeight: "700" },
  photoEditorFooter: { flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingBottom: 22 },
  photoEditorCancel: { flex: 1, minHeight: 48, borderRadius: 0, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  photoEditorCancelText: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  photoEditorApply: { flex: 1.7, minHeight: 48, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  photoEditorApplyText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  sheetScanScreen: { flex: 1, backgroundColor: "#101713", paddingTop: Platform.OS === "android" ? 38 : 54 },
  sheetScanHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 16 },
  sheetScanTitle: { color: "#fff", fontSize: 18, fontWeight: "800" },
  sheetScanSubtitle: { color: "#B9C9BE", fontSize: 12, marginTop: 5 },
  sheetScanBody: { flex: 1, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  sheetImageFrame: { position: "relative", maxHeight: 470, overflow: "hidden", borderRadius: 14, backgroundColor: "#202B24" },
  barcodeGreenMask: { position: "absolute", borderWidth: 2, borderColor: "#35E68B", borderRadius: 5, backgroundColor: "rgba(25,190,105,0.13)" },
  barcodeMaskTag: { position: "absolute", top: -1, left: -1, flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 4, paddingVertical: 2, borderBottomRightRadius: 6, backgroundColor: "#07964F" },
  barcodeMaskText: { color: "#fff", fontSize: 9, fontWeight: "800" },
  sheetScanLaser: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: "#35E68B", shadowColor: "#35E68B", shadowOpacity: 1, shadowRadius: 10, elevation: 5 },
  sheetScanStatus: { color: "#fff", fontSize: 14, fontWeight: "700", textAlign: "center", marginTop: 20 },
  sheetScanHint: { color: "#B9C9BE", fontSize: 11, lineHeight: 17, textAlign: "center", marginTop: 8, paddingHorizontal: 14 },
  sheetScanProgressTrack: { width: "100%", height: 6, borderRadius: 6, backgroundColor: "#34443A", marginTop: 18, overflow: "hidden" },
  sheetScanProgressFill: { height: 6, borderRadius: 6, backgroundColor: "#35E68B" },
  editScreen: { flex: 1, backgroundColor: colors.canvas, paddingTop: Platform.OS === "android" ? 36 : 54 },
  editHeader: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  editTitle: { color: colors.ink, fontFamily: type.display, fontSize: 21, fontWeight: "700" },
  editSubtitle: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 3 },
  editContent: { padding: spacing.lg, paddingBottom: 40 },
  editStickerPreview: { width: "100%", height: 190, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, marginBottom: 14 },
  editInstructions: { flexDirection: "row", gap: 9, padding: 13, borderRadius: radius.md, backgroundColor: colors.greenSoft, marginBottom: 12, alignItems: "flex-start" },
  editInstructionsText: { flex: 1, color: colors.ink, fontSize: 12, lineHeight: 18 },
  editFieldLabel: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 11 },
  ocrDebugText: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 9 },
  editActions: { flexDirection: "row", gap: 10, marginTop: 20 },
  editCancelButton: { flex: 1, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  editCancelText: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  editSaveButton: { flex: 1.4, minHeight: 48, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  editSaveText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  editError: { color: colors.danger, fontSize: 12, marginTop: 12 },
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
