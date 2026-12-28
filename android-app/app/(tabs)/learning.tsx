import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chickenItems, chickenSamples } from "../../lib/recipe-profiles";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { scanAndCropSheetLabels } from "../../lib/barcode-sheet";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../providers/auth-provider";
import { colors, radius, spacing, type } from "../../theme";
import { AlhelliSeal } from "../../components/AlhelliSeal";
import { analyzeLearning, checkLearningSample, decodeLearningBarcodePrice, inferLearningWeightGrams, learningBarcodePrefix, prepareSingleLearningScan, type LearningSample } from "../../lib/barcode-learning-core";
import { readAllLearningPages } from "../../lib/learning-history";
import { activePriceSeriesPeer, isProductionProfile } from "../../lib/recipe-profiles";

type Profile = {
  grn_only: boolean;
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
  created_at: string;
  price_series_id: string;
  price_version: number;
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

async function loadLearningExamples(db: NonNullable<typeof supabase>, ownerId: string, profileId?: string) {
  return readAllLearningPages<Example>(async (from, to) => {
    const query = db.from("barcode_learning_examples")
      .select("id,profile_id,barcode,weight_grams,total_price_fils,created_at,verified_from_label")
      .eq("owner_id", ownerId);
    const scoped = profileId ? query.eq("profile_id", profileId) : query;
    const { data, error } = await scoped
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
    return { data: data as Example[] | null, error };
  });
}

const money = (fils: number) => "BD " + (Number(fils || 0) / 1000).toFixed(3);
const cleanProductName = (name: string) => name.replace(/\s+\(\d+\.\d{3} BD\)$/, "").trim();
const productIdentity = (profile: Pick<Profile, "item_code" | "product_name">) => String(profile.item_code) + "::" + cleanProductName(profile.product_name).toLocaleLowerCase();
const weight = (grams: number) => (Number(grams || 0) / 1000).toFixed(3) + " kg";
const statusNames: Record<string, string> = {
  validated: "Validated",
  proposed: "Proposed",
  ambiguous: "Needs review",
  collecting: "Collecting"
};
const statusLabel = (status: string) => statusNames[status] ?? status;

export default function LearningScreen() {
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const { fromGrn, requestKey } = useLocalSearchParams<{ fromGrn?: string; requestKey?: string }>();
  const openedRequest = useRef("");
  const registerScroll = useRef<ScrollView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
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
  const [showTrainingProfiles, setShowTrainingProfiles] = useState(true);
  const [showValidatedProfiles, setShowValidatedProfiles] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newGrn, setNewGrn] = useState(false);
  const [savingGrn, setSavingGrn] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newRate, setNewRate] = useState("");
  const [newStep, setNewStep] = useState(5);
  const [newRounding, setNewRounding] = useState(5);
  const [showNewPrice, setShowNewPrice] = useState(false);
  const [newVersionRate, setNewVersionRate] = useState("");
  const [addingPrice, setAddingPrice] = useState(false);
  const [changingArchiveId, setChangingArchiveId] = useState<string | null>(null);
  const [archiveMessage, setArchiveMessage] = useState("");
  const [sampleBarcode, setSampleBarcode] = useState("");
  const [sampleWeight, setSampleWeight] = useState("");
  const [sampleTotal, setSampleTotal] = useState("");
  const [savingSample, setSavingSample] = useState(false);
  const [sampleMessage, setSampleMessage] = useState("");
  const [showSavedExamples, setShowSavedExamples] = useState(false);
  const [showManualEdit, setShowManualEdit] = useState(false);
  const [singleCameraOpen, setSingleCameraOpen] = useState(false);
  const [singleCameraStatus, setSingleCameraStatus] = useState("");
  const singleCameraOpening = useRef(false);
  const singleReadLocked = useRef(true);
  const singleScanProfileId = useRef("");
  const latestSelectedId = useRef("");
  latestSelectedId.current = selectedId;
  const [editingTrainingIndex, setEditingTrainingIndex] = useState<number | null>(null);
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [trainingPhotos, setTrainingPhotos] = useState<string[]>([]);
  const [trainingCodes, setTrainingCodes] = useState<Array<{ barcode: string; photoUri: string; weight_grams: number | null; total_price_fils: number | null; status: string; manualVerified?: boolean }>>([]);
  const [trainingScanBusy, setTrainingScanBusy] = useState(false);
  const [photoEditorVisible, setPhotoEditorVisible] = useState(false);
  const [photoEditorAssets, setPhotoEditorAssets] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [photoEditorIndex, setPhotoEditorIndex] = useState(0);
  const [photoEditorLayout, setPhotoEditorLayout] = useState({ width: 0, height: 0 });
  const [photoCropSelection, setPhotoCropSelection] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [photoCropStart, setPhotoCropStart] = useState<{ x: number; y: number } | null>(null);
  const [photoCropMode, setPhotoCropMode] = useState(false);
  const [photoEditorBusy, setPhotoEditorBusy] = useState(false);
  const editorPhoto = photoEditorAssets[photoEditorIndex] ?? null;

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
          .select("id,item_code,product_name,weight_step_grams,unit_price_fils,rounding_fils,barcode_prefix,pattern_mode,review_status,sample_count,archived_at,updated_at,created_at,price_series_id,price_version,grn_only")
          .eq("owner_id", session.user.id)
          .order("archived_at", { ascending: true, nullsFirst: true })
          .order("created_at", { ascending: true })
          .order("product_name", { ascending: true }),
        loadLearningExamples(supabase, session.user.id)
      ]);
      if (profileResult.error) throw profileResult.error;
      const nextProfiles = (profileResult.data ?? []) as Profile[];
      setProfiles(nextProfiles);
      setExamples(exampleResult);
      // Keep the landing screen neutral. A profile opens only after the user taps it.
      setSelectedId(current => nextProfiles.some(p => p.id === current) ? current : "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load barcode learning profiles.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session?.user?.id]);

  useEffect(() => { void loadProfiles(); }, [loadProfiles]);

  useEffect(() => {
    if (!requestKey || requestKey === openedRequest.current || loading || refreshing || error || !session?.user) return;
    if (fromGrn !== "1" && fromGrn !== "manage") return;
    openedRequest.current = requestKey;
    if (trainingCodes.length || trainingPhotos.length || sampleBarcode || (showCreate && (newCode || newName || newRate))) {
      Alert.alert("Training in progress", "Finish the open draft before adding another product.");
      return;
    }
    registerScroll.current?.scrollTo({y:0,animated:false});
    setShowTrainingProfiles(true); setShowValidatedProfiles(true);
    setSelectedId(""); setNewGrn(false); setShowCreate(fromGrn === "1");
  }, [requestKey, fromGrn, profiles, loading, refreshing, error, session, trainingCodes, trainingPhotos, sampleBarcode, showCreate, newCode, newName, newRate]);

  const selected = profiles.find(profile => profile.id === selectedId) ?? null;
  const chickenSample = selected && !selected.archived_at && selected.unit_price_fils === 3750
    ? chickenSamples.find(sample => sample.barcode.slice(2,6) === String(selected.item_code)
        && !examples.some(example => example.profile_id === selected.id && example.barcode === sample.barcode))
    : undefined;
  useEffect(() => {
    singleReadLocked.current = true;
    setSingleCameraOpen(false);
    setShowManualEdit(false);
    setSampleBarcode("");
    setSampleWeight("");
    setSampleTotal("");
  }, [selectedId]);
  const selectedExamples = useMemo(
    () => examples.filter(example => example.profile_id === selectedId),
    [examples, selectedId]
  );
  const productGroups = useMemo(() => {
    const groups = new Map<string, { key: string; name: string; item_code: string; profiles: Profile[] }>();
    for (const profile of profiles) {
      const key = productIdentity(profile);
      const existing = groups.get(key);
      if (existing) existing.profiles.push(profile);
      else groups.set(key, { key, name: cleanProductName(profile.product_name), item_code: profile.item_code, profiles: [profile] });
    }
    return [...groups.values()].map(group => ({
      ...group,
      profiles: [...group.profiles].sort((a, b) => Number(a.price_version || 1) - Number(b.price_version || 1) || a.created_at.localeCompare(b.created_at))
    })).sort((a, b) => a.name.localeCompare(b.name));
  }, [profiles]);
  const validatedGroups = useMemo(
    () => productGroups.filter(group => group.profiles.some(profile => profile.review_status === "validated")),
    [productGroups]
  );
  const trainingGroups = useMemo(
    () => productGroups.filter(group => !group.profiles.some(profile => profile.review_status === "validated")),
    [productGroups]
  );
  async function saveGrnFlag(versions: Profile[], checked: boolean) {
    if (!supabase || !session?.user || savingGrn || addingPrice || changingArchiveId || refreshing) return;
    const ids = versions.map(version => version.id);
    setSavingGrn(true);
    try {
      const { data, error: updateError } = await supabase.from("barcode_learning_profiles")
        .update({ grn_only: checked }).eq("owner_id", session.user.id).in("id", ids).select("id,grn_only");
      if (updateError) throw new Error(updateError.message);
      if (!data || data.length !== ids.length || data.some(row => row.grn_only !== checked)) {
        await loadProfiles(true);
        throw new Error("Product versions changed. Check the latest setting and try again.");
      }
      setProfiles(current => current.map(profile => ids.includes(profile.id) ? {...profile, grn_only:checked} : profile));
    } catch (e) {
      Alert.alert("GRN setting could not be saved", e instanceof Error ? e.message : "Try again.");
    } finally { setSavingGrn(false); }
  }

  function grnOption(checked: boolean, change: (value: boolean) => void, disabled: boolean, existing = false) {
    return <View style={{backgroundColor:colors.greenSoft, padding:12, borderRadius:10, marginVertical:10}}>
      <Text style={styles.formLabel}>Production settings</Text>
      <Pressable accessibilityRole="checkbox" accessibilityState={{checked, disabled}} disabled={disabled}
        style={{flexDirection:"row", alignItems:"center", gap:10, minHeight:46}} onPress={() => change(!checked)}>
        <Ionicons name={checked ? "checkbox" : "square-outline"} size={24} color={colors.green}/>
        <Text style={[styles.productName,{flex:1}]}>GRN only product</Text>
        {existing && savingGrn && <ActivityIndicator color={colors.green}/>}
      </Pressable>
      <Text style={styles.panelText}>Show in GRN products only after price verification. No input or wastage required.</Text>
      {existing && <Text style={styles.productCode}>Changes save automatically for all price versions.</Text>}
    </View>;
  }

  async function createProfile() {
    if (!supabase || !session?.user || creating) return;
    const code = newCode.trim();
    const baseName = newName.trim().replace(/\s+\(\d+\.\d{3} BD\)$/, "");
    const unitPriceFils = parseMilliAmount(newRate);
    if (!/^[\w -]{1,32}$/.test(code)) { setError("Enter an item/PLU code (up to 32 characters)."); return; }
    if (newGrn && !/^\d{4}$/.test(code)) { setError("GRN products need a four-digit PLU."); return; }
    if (!baseName || baseName.length > 120) { setError("Enter an item name (up to 120 characters)."); return; }
    if (![1, 2, 5, 10].includes(newStep)) { setError("Choose a valid weight increment."); return; }
    if (unitPriceFils === null || unitPriceFils < 1 || unitPriceFils > 999999) { setError("Enter a unit price between 0.001 and 999.999 BD/kg."); return; }
    if (![1, 5].includes(newRounding)) { setError("Choose 1 or 5 fils rounding."); return; }
    setCreating(true); setError("");
    const productName = baseName;
    try {
      const { data, error: insertError } = await supabase.from("barcode_learning_profiles")
        .insert({ grn_only: newGrn, item_code: code, product_name: productName, weight_step_grams: newStep, unit_price_fils: unitPriceFils, rounding_fils: newRounding, owner_id: session.user.id })
        .select("id").single();
      if (insertError) throw insertError;
      await loadProfiles();
      setSelectedId(""); setShowCreate(false);
      setNewCode(""); setNewName(""); setNewRate(""); setNewGrn(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create learning profile.");
    } finally { setCreating(false); }
  }


  async function addPriceVersion(group: { key: string; name: string; item_code: string; profiles: Profile[] }) {
    if (!supabase || !session?.user || addingPrice) return;
    const unitPriceFils = parseMilliAmount(newVersionRate);
    if (unitPriceFils === null || unitPriceFils < 1 || unitPriceFils > 999999) {
      setSampleMessage("Enter a unit price between 0.001 and 999.999 BD/kg.");
      return;
    }
    const duplicate = group.profiles.find(profile => Number(profile.unit_price_fils) === unitPriceFils);
    if (duplicate) {
      setSelectedId(duplicate.id);
      setShowNewPrice(false);
      setNewVersionRate("");
      setSampleMessage("That price version already exists. Select it to review or add training labels.");
      return;
    }

    const sourceProfile = group.profiles.find(profile => profile.id === selectedId)
      ?? group.profiles[group.profiles.length - 1];
    if (!sourceProfile) {
      setSampleMessage("Open a profile before adding a price version.");
      return;
    }

    setAddingPrice(true);
    setSampleMessage("Creating the new price version…");
    try {
      const { data, error: createError } = await supabase.rpc("create_barcode_learning_price_version", {
        p_profile_id: sourceProfile.id,
        p_unit_price_fils: unitPriceFils
      });
      if (createError) throw createError;
      if (typeof data !== "string" || !data) {
        throw new Error("The database did not return the new price profile.");
      }
      // A price version must retain the previous label family. Older profiles
      // may not have barcode_prefix populated, so recover it from a saved
      // confirmed barcode before falling back to the standard EAN prefix + PLU.
      const sourceExample = examples.find(example => example.profile_id === sourceProfile.id);
      const derivedPrefix =
        (/^\\d{4}$/.test(String(sourceProfile.item_code)) ? "96" + String(sourceProfile.item_code) : "") ||
        String(sourceProfile.barcode_prefix || "").replace(/\\D/g, "").slice(0, 6) ||
        (sourceExample?.barcode ? String(sourceExample.barcode).slice(0, 6) : "");
      const { error: prefixError } = await supabase.from("barcode_learning_profiles")
        .update({
          barcode_prefix: derivedPrefix,
          pattern_mode: sourceProfile.pattern_mode || "unknown"
        })
        .eq("id", data).eq("owner_id", session.user.id);
      if (prefixError) throw prefixError;

      setShowNewPrice(false);
      setNewVersionRate("");
      setSampleBarcode("");
      setSampleWeight("");
      setSampleTotal("");
      setTrainingPhotos([]);
      setTrainingCodes([]);
      await loadProfiles(true);
      setSelectedId(data);
      setSampleMessage("New price created. Previous prices are archived and their examples are kept. Train this price before using the product in Production.");
    } catch (e) {
      setSampleMessage(e instanceof Error ? e.message : "Could not create the new price version.");
    } finally {
      setAddingPrice(false);
    }
  }

  function changeArchiveState(profile: Profile) {
    if (!supabase || !session?.user?.id || changingArchiveId || addingPrice || savingSample || trainingScanBusy) return;
    const db = supabase;
    const ownerId = session.user.id;
    const archiving = profile.archived_at === null;
    const peer = archiving ? undefined : activePriceSeriesPeer(profile, profiles);
    if (peer) {
      Alert.alert("Another price is active", "This price series already uses " + money(peer.unit_price_fils) + "/kg. Archive that price before restoring " + money(profile.unit_price_fils) + "/kg.", [
        { text: "Cancel", style: "cancel" },
        { text: "Open active price", onPress: () => {
          setSelectedId(peer.id);
          setShowSavedExamples(false);
          setShowNewPrice(false);
          setTrainingCodes([]);
          setTrainingPhotos([]);
          setEditingTrainingIndex(null);
          setArchiveMessage("");
          setSampleMessage("");
        } }
      ]);
      return;
    }
    const anotherReady = profiles.some(item => item.id !== profile.id &&
      String(item.item_code) === String(profile.item_code) && isProductionProfile(item));
    const detail = archiving
      ? "This price will be excluded from Production scanning. Its training examples, recipes and saved papers will be kept." +
        (!anotherReady ? " PLU " + profile.item_code + " will have no active verified price until you restore or train one." : "")
      : "Restore " + money(profile.unit_price_fils) + "/kg as the active price. " +
        (isProductionProfile({ ...profile, archived_at: null }) ? "Production can use it immediately." : "It will need verified barcode training before Production can use it.");
    Alert.alert(archiving ? "Archive this price?" : "Restore this price?", detail, [
      { text: "Cancel", style: "cancel" },
      { text: archiving ? "Archive price" : "Restore price", onPress: async () => {
        setChangingArchiveId(profile.id);
        setArchiveMessage("");
        try {
          const now = new Date().toISOString();
          const update = db.from("barcode_learning_profiles")
            .update({ archived_at: archiving ? now : null, updated_at: now })
            .eq("id", profile.id).eq("owner_id", ownerId);
          // Guard against another device changing the selected price while the dialog is open.
          const unchanged = archiving ? update.is("archived_at", null) : update.eq("archived_at", profile.archived_at);
          const { data, error: updateError } = await unchanged.select("id,archived_at,updated_at").single();
          if (updateError) throw updateError;
          if (!data || (data.archived_at !== null) !== archiving) throw new Error("The price status could not be verified. Refresh the profiles and try again.");
          setProfiles(current => current.map(item => item.id === profile.id
            ? { ...item, archived_at: data.archived_at, updated_at: data.updated_at } : item));
          setArchiveMessage(archiving ? "Price archived. Production will ignore it." : "Price restored. Verified prices are available to Production.");
        } catch (e) {
          const conflict = typeof e === "object" && e !== null && "code" in e && e.code === "23505";
          const reason = typeof e === "object" && e !== null && "message" in e ? String(e.message) : "Could not change this price.";
          setArchiveMessage(conflict ? "Another price is active. Refresh the profiles, archive that price, then restore this one." : reason);
          await loadProfiles(true);
        } finally {
          setChangingArchiveId(null);
        }
      } }
    ]);
  }

  function deleteProfile(profile: Profile) {
    if (!supabase || !session?.user) return;
    const db = supabase;
    const ownerId = session.user.id;
    Alert.alert("Delete learning profile?", "This permanently removes the profile, its saved label examples, and any recipes that use it. Saved production papers remain unchanged.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        try {
          const { data: recipeRows, error: recipeReadError } = await db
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

  function validateAgainstSavedPriceVersions(sample: LearningSample) {
    if (!selected) return { ok: false as const, reason: "Select a price profile first." };
    const versions = profiles.filter(profile => String(profile.item_code) === String(selected.item_code));
    const expectedPrefix = learningBarcodePrefix(selected);
    const matches: Array<{
      profile: Profile;
      checked: Extract<ReturnType<typeof checkLearningSample>, { ok: true }>;
    }> = [];
    for (const profile of versions) {
      const checked = checkLearningSample(sample, { ...profile, barcode_prefix: expectedPrefix });
      if (checked.ok) matches.push({ profile, checked });
    }
    if (!matches.length) {
      const firstFailure = versions.map(profile =>
        checkLearningSample(sample, { ...profile, barcode_prefix: expectedPrefix })
      ).find(result => !result.ok);
      return { ok: false as const, reason: firstFailure && !firstFailure.ok
        ? firstFailure.reason
        : "The entered weight does not match the barcode total at any saved unit price for this PLU." };
    }
    const selectedMatch = matches.find(item => item.profile.id === selected.id);
    if (selectedMatch) return { ok: true as const, profile: selectedMatch.profile, checked: selectedMatch.checked };
    if (matches.length === 1) return { ok: true as const, profile: matches[0].profile, checked: matches[0].checked };
    return { ok: false as const, reason: "This weight matches more than one saved price version for this PLU. The barcode total cannot identify which price version was used, so this label cannot be assigned safely." };
  }

  async function processTrainingAssets(assets: ImagePicker.ImagePickerAsset[]) {
    if (!selected || !assets.length) { setTrainingScanBusy(false); return; }
    try {
      const expectedPrefix = learningBarcodePrefix(selected);
      if (!expectedPrefix) throw new Error("This profile has no barcode prefix yet. Add one confirmed label manually first, then batch scanning can filter this PLU safely.");
      setTrainingPhotos(assets.map(asset => asset.uri));
      const detectedLabels: Array<{ barcode: string; photoUri: string }> = [];
      for (let i=0;i<assets.length;i++) {
        const asset=assets[i];
        setSampleMessage("Finding PLU " + selected.item_code + " labels in sheet " + (i+1) + " of " + assets.length + "…");
        const detected = await scanAndCropSheetLabels(asset.uri, asset.width, asset.height, undefined, expectedPrefix, Number(asset.exif?.Orientation ?? 1));
        detectedLabels.push(...detected);
      }
      const reviewed: Array<{ barcode: string; photoUri: string; weight_grams: number | null; total_price_fils: number | null; status: string }> = [];
      let skippedOtherPrice = 0;
      let skippedUnverified = 0;
      const priceVersions = profiles.filter(profile => String(profile.item_code) === String(selected.item_code));
      for (let i=0;i<detectedLabels.length;i++) {
        const item = detectedLabels[i];
        setSampleMessage("Checking barcode total for PLU " + selected.item_code + " label " + (i+1) + " of " + detectedLabels.length + "…");
        const total = decodeLearningBarcodePrice(item.barcode, selected.pattern_mode);
        if (total === null) {
          skippedUnverified++;
          reviewed.push({ ...item, weight_grams: null, total_price_fils: null, status: "Barcode total could not be verified. Edit this label if needed." });
          continue;
        }
        const candidates = priceVersions.map(profile => ({
          profile,
          grams: inferLearningWeightGrams(total, profile.unit_price_fils, profile.weight_step_grams, profile.rounding_fils)
        })).filter(candidate => candidate.grams !== null);
        const possibleWeights = [...new Set(candidates.map(candidate => candidate.grams as number))];
        if (!possibleWeights.length) {
          skippedOtherPrice++;
          reviewed.push({ ...item, weight_grams: null, total_price_fils: total, status: "Barcode total does not match any saved unit price for this PLU." });
          continue;
        }
        if (possibleWeights.length > 1) {
          skippedOtherPrice++;
          reviewed.push({ ...item, weight_grams: null, total_price_fils: total, status: "Saved price versions produce different weights. Enter the printed weight manually; confirmation will check it against every saved price." });
          continue;
        }
        const inferredGrams = possibleWeights[0];
        const checked = validateAgainstSavedPriceVersions({ barcode: item.barcode, weight_grams: inferredGrams, total_price_fils: total });
        if (!checked.ok) {
          skippedOtherPrice++;
          reviewed.push({ ...item, weight_grams: inferredGrams, total_price_fils: total, status: checked.reason });
          continue;
        }
        const alreadySaved = examples.some(example => example.barcode === checked.checked.barcode &&
          Number(example.weight_grams) === checked.checked.weight && Number(example.total_price_fils) === checked.checked.price);
        reviewed.push({ ...item, weight_grams: inferredGrams, total_price_fils: checked.checked.price, status: alreadySaved ? "Already saved" : "Ready for confirmation" });
      }
      setTrainingCodes(reviewed);
      setSampleBarcode(""); setSampleWeight(""); setSampleTotal("");
      setShowManualEdit(false); setEditingTrainingIndex(null);
      setSampleMessage(reviewed.length
        ? "Found " + reviewed.length + " PLU " + selected.item_code + " barcode label(s). " + skippedOtherPrice + " need manual review or did not match a saved price; " + skippedUnverified + " have an unverified barcode total. Confirm only after the calculated weight and barcode total match a saved price version."
        : "No barcode labels for PLU " + selected.item_code + " were found. Other PLUs were skipped.");
    } catch(e) {
      setSampleMessage(e instanceof Error ? e.message : "Photo scan failed.");
    } finally { setTrainingScanBusy(false); }
  }

  async function openSingleBarcodeCamera() {
    if (!selected || trainingScanBusy || savingSample || changingArchiveId || addingPrice || singleCameraOpening.current || singleCameraOpen) return;
    if (!learningBarcodePrefix(selected)) {
      setSampleMessage("This profile has no barcode prefix. Add one confirmed label manually first.");
      return;
    }
    const profileId = selected.id;
    singleCameraOpening.current = true;
    try {
      if (!cameraPermission?.granted) {
        const permission = await requestCameraPermission();
        if (!permission.granted) {
          Alert.alert("Camera permission needed", "Allow camera access to scan a single barcode label.");
          return;
        }
      }
      if (latestSelectedId.current !== profileId) return;
      singleScanProfileId.current = profileId;
      singleReadLocked.current = false;
      setSingleCameraStatus("Aim at the EAN-13 barcode for PLU " + selected.item_code + ".");
      setSingleCameraOpen(true);
    } catch (e) {
      setSampleMessage(e instanceof Error ? e.message : "Could not open the barcode camera.");
    } finally {
      singleCameraOpening.current = false;
    }
  }

  function closeSingleBarcodeCamera() {
    singleReadLocked.current = true;
    setSingleCameraOpen(false);
  }

  function handleSingleBarcodeRead(result: { data: string }) {
    if (singleReadLocked.current || !selected || selected.id !== singleScanProfileId.current || selected.id !== latestSelectedId.current) return;
    const review = prepareSingleLearningScan(result.data, selected, profiles);
    if (!review.ok) {
      setSingleCameraStatus(review.reason);
      return;
    }
    // Lock synchronously: Expo can emit multiple camera callbacks before React
    // commits the modal close. One camera session can create only one draft.
    singleReadLocked.current = true;
    setSampleBarcode(review.barcode);
    setSampleWeight(review.weightGrams === null ? "" : (review.weightGrams / 1000).toFixed(3));
    setSampleTotal(review.totalPriceFils === null ? "" : (review.totalPriceFils / 1000).toFixed(3));
    setSampleMessage("Barcode scanned. " + review.reason);
    setShowManualEdit(true);
    setSingleCameraOpen(false);
  }

  async function scanTrainingPhotos() {
    if (trainingScanBusy || !selected) return;
    setTrainingScanBusy(true);
    setSampleMessage("Choose the label sheets to prepare…");
    try {
      if (!learningBarcodePrefix(selected)) throw new Error("This profile has no barcode prefix yet. Add one confirmed label manually first, then batch scanning can filter this PLU safely.");
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"], quality: 1, exif: true,
        allowsEditing: false, allowsMultipleSelection: true, selectionLimit: 20
      });
      if (result.canceled || !result.assets?.length) { setTrainingScanBusy(false); setSampleMessage(""); return; }
      setPhotoEditorAssets(result.assets);
      setPhotoEditorIndex(0);
      setPhotoEditorLayout({ width: 0, height: 0 });
      setPhotoCropSelection(null);
      setPhotoCropMode(false);
      setPhotoEditorVisible(true);
    } catch(e) {
      setTrainingScanBusy(false);
      setSampleMessage(e instanceof Error ? e.message : "Could not open the selected photos.");
    }
  }

  async function rotateEditorPhoto() {
    const asset = photoEditorAssets[photoEditorIndex];
    if (!asset || photoEditorBusy) return;
    setPhotoEditorBusy(true);
    try {
      const rotated = await ImageManipulator.manipulateAsync(asset.uri, [{ rotate: 90 }], { compress: 1, format: ImageManipulator.SaveFormat.JPEG });
      setPhotoEditorAssets(current => current.map((item, index) => index === photoEditorIndex
        ? { ...item, uri: rotated.uri, width: rotated.width, height: rotated.height, exif: undefined } : item));
      setPhotoCropSelection(null);
      setPhotoEditorLayout({ width: 0, height: 0 });
    } catch(e) {
      setSampleMessage(e instanceof Error ? e.message : "Could not rotate this photo.");
    } finally { setPhotoEditorBusy(false); }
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
        const cropped = await ImageManipulator.manipulateAsync(asset.uri, [{ crop: { originX: x, originY: y, width, height } }], { compress: 1, format: ImageManipulator.SaveFormat.JPEG });
        prepared = { ...asset, uri: cropped.uri, width: cropped.width, height: cropped.height, exif: undefined };
      }
      const updated = photoEditorAssets.map((item, index) => index === photoEditorIndex ? prepared : item);
      if (photoEditorIndex + 1 < updated.length) {
        setPhotoEditorAssets(updated);
        setPhotoEditorIndex(index => index + 1);
        setPhotoEditorLayout({ width: 0, height: 0 });
        setPhotoCropSelection(null);
        setPhotoCropMode(false);
      } else {
        setPhotoEditorVisible(false);
        setPhotoEditorAssets([]);
        setPhotoEditorIndex(0);
        setPhotoCropSelection(null);
        setPhotoCropMode(false);
        void processTrainingAssets(updated);
      }
    } catch(e) {
      setSampleMessage(e instanceof Error ? e.message : "Could not prepare this photo.");
    } finally { setPhotoEditorBusy(false); }
  }

  function cancelPhotoEditing() {
    setPhotoEditorVisible(false);
    setPhotoEditorAssets([]);
    setPhotoEditorIndex(0);
    setPhotoCropSelection(null);
    setPhotoCropMode(false);
    setTrainingScanBusy(false);
    setSampleMessage("");
  }

  async function confirmDetectedLabel(index: number) {
    if (!supabase || !session?.user || !selected || savingSample) return;
    const item = trainingCodes[index];
    if (!item) return;
    if (item.weight_grams === null || item.total_price_fils === null) {
      setSampleMessage("Edit this label and enter its printed weight before confirming.");
      return;
    }
    const validation = validateAgainstSavedPriceVersions({
      barcode: item.barcode, weight_grams: item.weight_grams, total_price_fils: item.total_price_fils
    });
    if (!validation.ok) { setSampleMessage(validation.reason); return; }
    const { profile: targetProfile, checked } = validation;
    if (examples.some(example => example.barcode === checked.barcode &&
      Number(example.weight_grams) === checked.weight && Number(example.total_price_fils) === checked.price)) {
      setTrainingCodes(current => current.map((label, i) => i === index ? { ...label, status: "Already saved" } : label));
      setSampleMessage("This exact label is already saved.");
      return;
    }
    setSavingSample(true);
    setSampleMessage("Saving confirmed label…");
    try {
      const { error: insertError } = await supabase.from("barcode_learning_examples").insert({
        owner_id: session.user.id, profile_id: targetProfile.id, barcode: checked.barcode,
        weight_grams: checked.weight, total_price_fils: checked.price, verified_from_label: true
      });
      if (insertError) throw insertError;
      const targetExamples = await loadLearningExamples(supabase, session.user.id, targetProfile.id);
      const allSamples: LearningSample[] = targetExamples.map(example => ({
        barcode: example.barcode,
        weight_grams: Number(example.weight_grams),
        total_price_fils: Number(example.total_price_fils)
      }));
      const analysis = analyzeLearning(allSamples, targetProfile);
      const { error: updateError } = await supabase.from("barcode_learning_profiles")
        .update({
          barcode_prefix: analysis.barcode_prefix || targetProfile.barcode_prefix,
          pattern_mode: analysis.mode === "unknown" ? targetProfile.pattern_mode : analysis.mode,
          review_status: analysis.status, sample_count: allSamples.length, updated_at: new Date().toISOString()
        }).eq("id", targetProfile.id).eq("owner_id", session.user.id);
      if (updateError) throw updateError;
      setTrainingCodes(current => current.map((label, i) =>
        i === index ? { ...label, status: "Confirmed and saved" } : label
      ));
      setEditingTrainingIndex(null);
      setSampleMessage("Label " + (index + 1) + " confirmed and saved to " +
        money(targetProfile.unit_price_fils) + "/kg. " +
        (analysis.error || "Training status: " + statusLabel(analysis.status) + "."));
      await loadProfiles(true);
    } catch (e) {
      setSampleMessage(e instanceof Error ? e.message : "Could not confirm this label.");
    } finally { setSavingSample(false); }
  }

  async function saveTrainingExample() {
    if (!supabase || !session?.user || !selected || savingSample) return;
    const grams = parseMilliAmount(sampleWeight);
    const total = parseMilliAmount(sampleTotal);
    if (grams === null || total === null) { setSampleMessage("Enter the printed weight and barcode total using three decimal places."); return; }
    const candidate: LearningSample = { barcode: sampleBarcode.trim(), weight_grams: grams, total_price_fils: total };
    const validation = validateAgainstSavedPriceVersions(candidate);
    if (!validation.ok) { setSampleMessage(validation.reason); return; }
    const { profile: targetProfile, checked } = validation;
    if (examples.some(item => item.barcode === checked.barcode &&
      Number(item.weight_grams) === checked.weight && Number(item.total_price_fils) === checked.price)) {
      setSampleMessage("This exact training label is already saved.");
      return;
    }
    setSavingSample(true); setSampleMessage("Saving confirmed label…");
    try {
      const record = {
        owner_id: session.user.id,
        profile_id: targetProfile.id,
        barcode: checked.barcode,
        weight_grams: checked.weight,
        total_price_fils: checked.price,
        verified_from_label: true
      };
      const { error: insertError } = await supabase.from("barcode_learning_examples").insert(record);
      if (insertError) throw insertError;
      const targetExamples = await loadLearningExamples(supabase, session.user.id, targetProfile.id);
      const allSamples: LearningSample[] = targetExamples.map(example => ({
        barcode: example.barcode,
        weight_grams: Number(example.weight_grams),
        total_price_fils: Number(example.total_price_fils)
      }));
      const analysis = analyzeLearning(allSamples, targetProfile);
      const { error: updateError } = await supabase.from("barcode_learning_profiles")
        .update({
          barcode_prefix: analysis.barcode_prefix || targetProfile.barcode_prefix,
          pattern_mode: analysis.mode === "unknown" ? targetProfile.pattern_mode : analysis.mode,
          review_status: analysis.status, sample_count: allSamples.length, updated_at: new Date().toISOString()
        }).eq("id", targetProfile.id).eq("owner_id", session.user.id);
      if (updateError) throw updateError;
      setSampleBarcode(""); setSampleWeight(""); setSampleTotal(""); setShowManualEdit(false);
      setSampleMessage("Label saved to " + money(targetProfile.unit_price_fils) + "/kg. " +
        (analysis.error || "Training status: " + statusLabel(analysis.status) + "."));
      await loadProfiles(true);
    } catch (e) {
      setSampleMessage(e instanceof Error ? e.message : "Could not save this label.");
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

  function renderCreateProfileSection() {
    return (
      <>
        <View style={styles.createHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Create New Profile</Text>
            <Text style={styles.sectionSub}>Start training a new product profile.</Text>
          </View>
          <Pressable onPress={() => { setShowCreate(value => !value); setError(""); }} style={styles.addButton}>
            <Ionicons name={showCreate ? "close" : "add"} size={18} color="#FFFFFF" />
            <Text style={styles.addButtonText}>{showCreate ? "Close" : "Create"}</Text>
          </Pressable>
        </View>
        {showCreate && (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Create New Learning Profile</Text>
            <Text style={styles.panelText}>Set the PLU, product name, weight increment and unit price. Training labels can be added after creation.</Text>
            {grnOption(newGrn, setNewGrn, creating)}
            {!chickenItems.some(item => item.code === newCode) && <>
            <Text style={styles.formLabel}>Optional chicken label presets</Text>
            {chickenItems.map(item => {
              const exists = profiles.some(profile => String(profile.item_code) === item.code);
              return <Pressable key={item.code} style={styles.choice} disabled={exists} onPress={() => {
                setNewCode(item.code); setNewName(item.name); setNewRate("3.750");
                setNewStep(5); setNewRounding(5); setError("");
              }}><Text style={styles.choiceText}>{item.code} · {item.name}{exists ? " · See register" : ""}</Text></Pressable>;
            })}
            <Text style={styles.panelText}>Check the current rate and scale settings before training. For registered products use the price register.</Text></>}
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
      </>
    );
  }

  return (
    <ScrollView ref={registerScroll} style={[styles.page, { marginTop: insets.top }]} contentContainerStyle={styles.content}>
      <View style={styles.masthead}>
        <AlhelliSeal />
        <View style={styles.headingCopy}>
          <Text style={styles.eyebrow}>ALHELLI  /  PRODUCT REGISTER</Text>
          <Text style={styles.title}>Barcode book</Text>
        </View>
        <Pressable onPress={() => void loadProfiles(true)} disabled={loading || refreshing} style={styles.refresh}>
          {refreshing ? <ActivityIndicator size="small" color={colors.brand} /> : <Ionicons name="refresh" size={17} color={colors.brand} />}
          <Text style={styles.refreshText}>Reload</Text>
        </Pressable>
      </View>
      <View style={styles.mastheadRule} />
      <Text style={styles.description}>Saved products, unit prices and the label samples that verify each barcode pattern.</Text>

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
          {loading ? (
            <View style={styles.loading}><ActivityIndicator color={colors.green} /><Text style={styles.panelText}>Loading your saved profiles…</Text></View>
          ) : error ? (
            <View style={styles.panel}><Text style={styles.error}>{error}</Text><Pressable onPress={() => void loadProfiles(true)}><Text style={styles.link}>Try again</Text></Pressable></View>
          ) : profiles.length === 0 ? (
            <>
              {renderCreateProfileSection()}
              <View style={styles.panel}>
                <Text style={styles.panelTitle}>No profiles found</Text>
                <Text style={styles.panelText}>Create your first barcode learning profile to start training.</Text>
              </View>
            </>
          ) : (
            <>
              {!selectedId && renderCreateProfileSection()}
              {selectedId ? <Pressable onPress={() => { setSelectedId(""); setShowNewPrice(false); setShowSavedExamples(false); setTrainingCodes([]); setTrainingPhotos([]); }} style={styles.backToProfiles}><Ionicons name="arrow-back" size={16} color={colors.brand}/><Text style={styles.backToProfilesText}>Back to product register</Text></Pressable> : <Text style={styles.sectionSub}>Choose a product to open its price register and training history.</Text>}
              {[
                { title: "Verified Barcode Samples", groups: validatedGroups },
                { title: "Profiles in Training", groups: trainingGroups }
              ].map(section => section.groups.length ? (
                <View key={section.title} style={styles.profileSection}>
                  {section.title === "Verified Barcode Samples" ? (
                    <Pressable onPress={() => setShowValidatedProfiles(value => !value)} style={styles.trainingSectionToggle}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.sectionTitle}>Verified Barcode Samples ({section.groups.length})</Text>
                        <Text style={styles.sectionSub}>Validated barcode profiles and their saved samples.</Text>
                      </View>
                      <View style={styles.openProfileAction}>
                        <Text style={styles.openProfileActionText}>{showValidatedProfiles ? "Close" : "Open"}</Text>
                        <Ionicons name={showValidatedProfiles ? "chevron-up" : "chevron-forward"} size={16} color={colors.green} />
                      </View>
                    </Pressable>
                  ) : (
                    <Pressable onPress={() => setShowTrainingProfiles(value => !value)} style={styles.trainingSectionToggle}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.sectionTitle}>Profiles in Training ({section.groups.length})</Text>
                        <Text style={styles.sectionSub}>Saved profiles that still need confirmed label samples.</Text>
                      </View>
                      <Ionicons name={showTrainingProfiles ? "chevron-up" : "chevron-down"} size={20} color={colors.green} />
                    </Pressable>
                  )}
                  {(section.title === "Verified Barcode Samples" ? showValidatedProfiles : showTrainingProfiles) && section.groups.filter(group => !selectedId || group.profiles.some(item => item.id === selectedId)).map(group => {
                const profile = group.profiles.find(item => item.id === selectedId)
                  ?? [...group.profiles].reverse().find(item => item.archived_at === null)
                  ?? [...group.profiles].reverse().find(item => item.review_status === "validated")
                  ?? group.profiles[group.profiles.length - 1];
                const active = group.profiles.some(item => item.id === selectedId);
                const count = group.profiles.reduce((sum, version) => sum + examples.filter(example => example.profile_id === version.id).length, 0);
                return (
                  <View key={group.key} style={[styles.profileCard, active && styles.profileSelected]}>
                    <Pressable onPress={() => { setSelectedId(profile.id); setShowNewPrice(false); setShowSavedExamples(false); setArchiveMessage(""); }} style={styles.profileTop}>
                      <View style={styles.productIcon}><Ionicons name="pricetag-outline" size={19} color={colors.green} /></View>
                      <View style={styles.profileNameWrap}>
                        <Text style={styles.productName}>{group.name}{group.profiles.some(p => p.grn_only) ? " · GRN only" : ""}</Text>
                        <Text style={styles.productCode}>PLU {group.item_code} · {group.profiles.length} price version{group.profiles.length === 1 ? "" : "s"}</Text>
                      </View>
                      <View style={styles.openProfileAction}>
                        <Text style={styles.openProfileActionText}>{active ? "Viewing" : "Open"}</Text>
                        <Ionicons name={active ? "chevron-up" : "chevron-forward"} size={16} color={colors.green} />
                      </View>
                    </Pressable>
                    {active && <View style={styles.priceVersionList}>
                      {grnOption(group.profiles.some(p => p.grn_only), value => void saveGrnFlag(group.profiles, value),
                        savingGrn || addingPrice || !!changingArchiveId || refreshing || !/^\d{4}$/.test(group.item_code), true)}
                      {group.profiles.map((version, index) => {
                        const selectedVersion = selectedId === version.id;
                        const versionCount = examples.filter(example => example.profile_id === version.id).length;
                        return (
                          <Pressable key={version.id} onPress={() => { setSelectedId(version.id); setShowNewPrice(false); setShowSavedExamples(false); setArchiveMessage(""); }} style={[styles.priceVersionOption, selectedVersion && styles.priceVersionOptionSelected]}>
                            <View style={{ flex: 1 }}>
                              <Text style={[styles.priceVersionName, selectedVersion && styles.priceVersionNameSelected]}>Price {index + 1} · {money(version.unit_price_fils)}/kg</Text>
                              <Text style={[styles.priceVersionMeta, selectedVersion && styles.priceVersionNameSelected]}>{versionCount} training sample{versionCount === 1 ? "" : "s"} · {statusLabel(version.review_status)}{version.archived_at ? " · Archived · Excluded from Production" : isProductionProfile(version) ? " · Active · Production ready" : " · Active · Needs training"}</Text>
                            </View>
                            {selectedVersion && <Ionicons name="checkmark-circle" size={19} color={colors.green} />}
                          </Pressable>
                        );
                      })}
                    </View>}
                    {active && (
                      <View style={styles.expanded}>
                        <Pressable onPress={() => { setSelectedId(""); setShowNewPrice(false); setShowSavedExamples(false); }} style={styles.backToProfiles}>
                          <Ionicons name="chevron-back" size={16} color={colors.green} />
                          <Text style={styles.backToProfilesText}>Back to profiles</Text>
                        </Pressable>
                        <View style={styles.detailGrid}>
                          <View style={styles.detailCell}><Text style={styles.detailLabel}>WEIGHT STEP</Text><Text style={styles.detailValue}>{profile.weight_step_grams} g</Text></View>
                          <View style={styles.detailCell}><Text style={styles.detailLabel}>ROUNDING</Text><Text style={styles.detailValue}>{profile.rounding_fils} fils</Text></View>
                          <View style={styles.detailCell}><Text style={styles.detailLabel}>BARCODE PREFIX</Text><Text style={styles.detailValue}>{profile.barcode_prefix || "Not set"}</Text></View>
                          <View style={styles.detailCell}><Text style={styles.detailLabel}>PATTERN</Text><Text style={styles.detailValue}>{profile.pattern_mode.replace(/_/g, " ")}</Text></View>
                        </View>
                        <View style={styles.archivePanel}>
                          <Text style={styles.panelTitle}>{profile.archived_at ? "Archived price" : "Active price"}</Text>
                          <Text style={styles.panelText}>{profile.archived_at
                            ? "Excluded from Production scanning. Training examples and price history are retained."
                            : isProductionProfile(profile)
                              ? "Production scans use this verified price. Archive it to exclude it from scanning."
                              : "This active price needs verified barcode training before Production can use it."}</Text>
                          <Pressable accessibilityRole="button" onPress={() => changeArchiveState(profile)}
                            disabled={changingArchiveId !== null || savingSample || addingPrice || trainingScanBusy}
                            style={[styles.addPriceButton, (changingArchiveId !== null || savingSample || addingPrice || trainingScanBusy) && styles.disabled]}>
                            {changingArchiveId === profile.id ? <ActivityIndicator color={colors.green} /> : <>
                              <Ionicons name={profile.archived_at ? "refresh-outline" : "archive-outline"} size={18} color={colors.green} />
                              <Text style={styles.addPriceButtonText}>{profile.archived_at ? "Restore price" : "Archive price"}</Text>
                            </>}
                          </Pressable>
                          {!!archiveMessage && <Text style={archiveMessage.startsWith("Price archived") || archiveMessage.startsWith("Price restored") ? styles.success : styles.error}>{archiveMessage}</Text>}
                        </View>
                        <Pressable onPress={() => { setShowNewPrice(value => !value); setNewVersionRate(""); setSampleMessage(""); }} style={styles.addPriceButton}>
                          <Ionicons name={showNewPrice ? "close" : "add-circle-outline"} size={18} color={colors.green} />
                          <Text style={styles.addPriceButtonText}>{showNewPrice ? "Cancel" : "Add New Price"}</Text>
                        </Pressable>
                        {showNewPrice && (
                          <View style={styles.newPricePanel}>
                            <Text style={styles.panelTitle}>Add price version for {group.name}</Text>
                            <Text style={styles.panelText}>PLU {group.item_code}. Existing prices are archived automatically. Their training is kept. The new price must be verified before Production uses it.</Text>
                            <TextInput value={newVersionRate} onChangeText={setNewVersionRate} placeholder="New unit price (BD/kg), e.g. 2.800" placeholderTextColor={colors.muted} keyboardType="decimal-pad" style={styles.input} />
                            <Pressable onPress={() => void addPriceVersion(group)} disabled={addingPrice || savingGrn} style={[styles.primaryButton, addingPrice && styles.disabled]}>
                              {addingPrice ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Create price version</Text>}
                            </Pressable>
                          </View>
                        )}
                        <Text style={styles.examplesTitle}>Train this price version</Text>
                        {chickenSample && <Pressable style={styles.addPriceButton} disabled={savingSample || trainingScanBusy} onPress={() => {
                          setSampleBarcode(chickenSample.barcode);
                          setSampleWeight((chickenSample.weight_grams / 1000).toFixed(3));
                          setSampleTotal((chickenSample.total_price_fils / 1000).toFixed(3));
                          setSampleMessage("Check against the 16/12/26 sticker before saving. Training needs at least four distinct barcodes for this price.");
                          setShowManualEdit(true);
                        }}><Text style={styles.addPriceButtonText}>Review sample from 16/12/26 · {(chickenSample.weight_grams / 1000).toFixed(3)} kg</Text></Pressable>}
                        <Text style={styles.panelText}>Scan one label live, select multiple sheets, or enter a label manually. Barcodes identify the PLU and encoded total first. The barcode total is decoded directly and the entered weight is checked against every saved unit-price version for this PLU. If saved prices produce different possible weights, enter the printed weight manually. Confirmation is blocked unless the barcode total and entered weight match a saved price version. No OCR is used for weight validation.</Text>
                        <Pressable onPress={() => void scanTrainingPhotos()} disabled={trainingScanBusy} style={[styles.primaryButton, trainingScanBusy && styles.disabled]}>{trainingScanBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>Select sheets & review matching labels</Text>}</Pressable>
                        <Pressable accessibilityRole="button" onPress={() => void openSingleBarcodeCamera()}
                          disabled={trainingScanBusy || savingSample || addingPrice || changingArchiveId !== null}
                          style={[styles.addPriceButton, (trainingScanBusy || savingSample || addingPrice || changingArchiveId !== null) && styles.disabled]}>
                          <Ionicons name="scan-outline" size={20} color={colors.green} />
                          <Text style={styles.addPriceButtonText}>Scan single label</Text>
                        </Pressable>
                        <Pressable onPress={() => { setSampleBarcode(""); setSampleWeight(""); setSampleTotal(""); setSampleMessage(""); setShowManualEdit(true); }} style={[styles.addPriceButton, { marginTop: 10 }]}>
                          <Ionicons name="add-circle-outline" size={18} color={colors.green} />
                          <Text style={styles.addPriceButtonText}>Enter label manually</Text>
                        </Pressable>
                        {showManualEdit && (
                          <View style={styles.panel}>
                            <Text style={styles.panelTitle}>Review label information</Text>
                            <Text style={styles.panelText}>Compare the weight and total with the physical sticker before saving. Enter any missing value.</Text>
                            <TextInput value={sampleBarcode} onChangeText={value => { setSampleBarcode(value.replace(/\D/g, "").slice(0, 13)); setSampleMessage(""); }} placeholder="13-digit EAN-13 barcode" placeholderTextColor={colors.muted} keyboardType="number-pad" maxLength={13} style={styles.input} />
                            <TextInput value={sampleWeight} onChangeText={value => { setSampleWeight(value); setSampleMessage(""); }} placeholder="Printed weight (kg)" placeholderTextColor={colors.muted} keyboardType="decimal-pad" style={styles.input} />
                            <TextInput value={sampleTotal} onChangeText={value => { setSampleTotal(value); setSampleMessage(""); }} placeholder="Encoded total (BD)" placeholderTextColor={colors.muted} keyboardType="decimal-pad" style={styles.input} />
                            <Pressable onPress={() => void saveTrainingExample()} disabled={savingSample} style={[styles.primaryButton, savingSample && styles.disabled]}>
                              {savingSample ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Confirm & save label</Text>}
                            </Pressable>
                            <Pressable onPress={() => setShowManualEdit(false)} style={styles.addPriceButton}>
                              <Text style={styles.addPriceButtonText}>Cancel editing</Text>
                            </Pressable>
                          </View>
                        )}
                        {!!sampleMessage && (showManualEdit || !trainingCodes.length || sampleMessage.startsWith("Label saved") || sampleMessage.startsWith("Barcode scanned")) && <Text style={sampleMessage.startsWith("Label saved") || sampleMessage.startsWith("New price created") || sampleMessage.startsWith("Barcode scanned") ? styles.success : styles.error}>{sampleMessage}</Text>}
                        {!!trainingPhotos.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 8 }}>{trainingPhotos.map((uri,index)=><Image key={uri+index} source={{uri}} style={{width:100,height:125,borderRadius:10,marginRight:8}} resizeMode="cover" />)}</ScrollView>}
                        {!!trainingCodes.length && (
                          <View style={styles.panel}>
                            <Text style={styles.panelTitle}>Detected barcode labels</Text>
                            {trainingCodes.map((item, index) => (
                              <View key={item.barcode + index} style={{ padding: 10, borderWidth: 1, borderColor: colors.line, borderRadius: 8, marginTop: 8 }}>
                                <View style={{ flexDirection: "row", alignItems: "center" }}>
                                  <Pressable onPress={() => setPreviewUri(item.photoUri)} accessibilityLabel={"Enlarge label " + (index + 1)}>
                                    <Image source={{ uri: item.photoUri }} style={{ width: 78, height: 96, borderRadius: 7, marginRight: 11 }} resizeMode="contain" />
                                  </Pressable>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.panelText}>Label {index + 1} · {item.status}</Text>
                                    <Text style={styles.panelTitle}>{item.barcode}</Text>
                                    <Text style={styles.panelText}>{item.weight_grams === null ? "Weight unread" : weight(item.weight_grams)} · {item.total_price_fils === null ? "Total unread" : money(item.total_price_fils)}</Text>
                                  </View>
                                </View>
                                {editingTrainingIndex === index && (
                                  <View style={{ marginTop: 8 }}>
                                    <TextInput value={item.barcode} onChangeText={value => setTrainingCodes(current => current.map((label, i) => i === index ? { ...label, barcode: value.replace(/\D/g, "").slice(0,13) } : label))} placeholder="13-digit barcode" keyboardType="number-pad" maxLength={13} style={styles.input} />
                                    <TextInput value={item.weight_grams === null ? "" : (item.weight_grams / 1000).toFixed(3)} onChangeText={value => setTrainingCodes(current => current.map((label, i) => i === index ? { ...label, weight_grams: parseMilliAmount(value), manualVerified: true, status: "Manually reviewed" } : label))} placeholder="Printed weight (kg)" keyboardType="decimal-pad" style={styles.input} />
                                    <TextInput value={item.total_price_fils === null ? "" : (item.total_price_fils / 1000).toFixed(3)} onChangeText={value => setTrainingCodes(current => current.map((label, i) => i === index ? { ...label, total_price_fils: parseMilliAmount(value), manualVerified: true, status: "Manually reviewed" } : label))} placeholder="Barcode total (BD)" keyboardType="decimal-pad" style={styles.input} />
                                  </View>
                                )}
                                <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                                  <Pressable onPress={() => editingTrainingIndex === index ? void confirmDetectedLabel(index) : void confirmDetectedLabel(index)} disabled={savingSample || item.status === "Already saved" || item.status === "Confirmed and saved"} style={[styles.primaryButton, { flex: 1, marginTop: 0 }, (savingSample || item.weight_grams === null || item.total_price_fils === null || item.status === "Already saved" || item.status === "Confirmed and saved") && styles.disabled]}>
                                    <Text style={styles.primaryButtonText}>{item.status === "Confirmed and saved" || item.status === "Already saved" ? "Confirmed" : "Confirm & save"}</Text>
                                  </Pressable>
                                  <Pressable onPress={() => setEditingTrainingIndex(editingTrainingIndex === index ? null : index)} style={[styles.addPriceButton, { flex: 1, marginTop: 0 }]}>
                                    <Ionicons name="create-outline" size={16} color={colors.green} />
                                    <Text style={styles.addPriceButtonText}>{editingTrainingIndex === index ? "Close edit" : "Edit label"}</Text>
                                  </Pressable>
                                </View>
                              </View>
                            ))}
                          </View>
                        )}
                        {!!sampleMessage && !!trainingCodes.length && !showManualEdit && !sampleMessage.startsWith("Label saved") && !sampleMessage.startsWith("Barcode scanned") && <Text style={sampleMessage.startsWith("Label ") && sampleMessage.includes("confirmed and saved") ? styles.success : styles.error}>{sampleMessage}</Text>}
                        <Pressable onPress={() => setShowSavedExamples(value => !value)} style={[styles.addPriceButton, { marginTop: 16 }]}>
                          <Ionicons name={showSavedExamples ? "chevron-up" : "eye-outline"} size={18} color={colors.green} />
                          <Text style={styles.addPriceButtonText}>{showSavedExamples ? "Hide Saved Examples" : "View Saved Examples (" + selectedExamples.length + ")"}</Text>
                        </Pressable>
                        {showSavedExamples && (
                          <View>
                            {selectedExamples.length === 0 ? (
                              <Text style={[styles.panelText, { marginTop: 10 }]}>No saved examples for this price version yet.</Text>
                            ) : selectedExamples.map(example => (
                              <View key={example.id} style={styles.exampleRow}>
                                <View style={styles.exampleIcon}><Ionicons name="barcode" size={17} color={colors.green} /></View>
                                <View style={styles.exampleMain}>
                                  <Text style={styles.exampleBarcode}>{example.barcode}</Text>
                                  <Text style={styles.exampleMeta}>{weight(example.weight_grams)} · {money(example.total_price_fils)}{example.verified_from_label ? " · Confirmed" : ""}</Text>
                                </View>
                              </View>
                            ))}
                          </View>
                        )}
                        <Pressable onPress={() => deleteProfile(profile)} style={styles.deleteProfileButton}>
                          <Ionicons name="trash-outline" size={16} color={colors.danger} /><Text style={styles.deleteProfileText}>Delete price version</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                );
              })}
                </View>
              ) : null)}

            </>
          )}
        </>
      )}
      <Modal visible={singleCameraOpen} animationType="fade" onRequestClose={closeSingleBarcodeCamera}>
        <View style={styles.singleCameraScreen}>
          <View style={styles.singleCameraHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.singleCameraTitle}>Scan single label</Text>
              <Text style={styles.singleCameraSubtitle}>PLU {selected?.item_code ?? ""} · {selected ? cleanProductName(selected.product_name) : ""}</Text>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Close single barcode scanner" onPress={closeSingleBarcodeCamera} hitSlop={12}>
              <Ionicons name="close" size={27} color="#fff" />
            </Pressable>
          </View>
          <View style={styles.singleCameraViewport}>
            {singleCameraOpen && <CameraView style={StyleSheet.absoluteFillObject} facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["ean13"] }} onBarcodeScanned={handleSingleBarcodeRead}
              onMountError={event => setSingleCameraStatus(event.message || "Camera could not open. Close and try again.")} />}
            <View pointerEvents="none" style={styles.singleCameraTarget}>
              <View style={styles.singleCameraLine} />
            </View>
          </View>
          <Text style={styles.singleCameraStatus}>{singleCameraStatus}</Text>
          <Text style={styles.singleCameraSubtitle}>Hold one barcode inside the frame. You will review the values before the sample is saved.</Text>
          <Pressable accessibilityRole="button" onPress={closeSingleBarcodeCamera} style={styles.singleCameraCancel}>
            <Text style={styles.singleCameraStatus}>Cancel</Text>
          </Pressable>
        </View>
      </Modal>
      <Modal visible={photoEditorVisible} animationType="slide" onRequestClose={cancelPhotoEditing}>
        <View style={styles.photoEditorScreen}>
          <View style={styles.photoEditorHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.photoEditorTitle}>Prepare label photos</Text>
              <Text style={styles.photoEditorSubtitle}>Photo {photoEditorIndex + 1} of {photoEditorAssets.length}</Text>
            </View>
            <Pressable onPress={cancelPhotoEditing} hitSlop={12}><Ionicons name="close" size={27} color="#fff" /></Pressable>
          </View>
          {editorPhoto && <>
            <View style={styles.photoEditorBody}>
              <View
                style={[styles.photoEditorFrame, { aspectRatio: editorPhoto.width / Math.max(1, editorPhoto.height) }]}
                onLayout={event => setPhotoEditorLayout({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
                onStartShouldSetResponder={() => photoCropMode && !photoEditorBusy}
                onMoveShouldSetResponder={() => photoCropMode && !photoEditorBusy}
                onResponderGrant={event => {
                  if (!photoCropMode || !photoEditorLayout.width || !photoEditorLayout.height) return;
                  const point = { x: event.nativeEvent.locationX * editorPhoto.width / photoEditorLayout.width, y: event.nativeEvent.locationY * editorPhoto.height / photoEditorLayout.height };
                  setPhotoCropStart(point); setPhotoCropSelection({ ...point, width: 0, height: 0 });
                }}
                onResponderMove={event => {
                  if (!photoCropStart || !photoEditorLayout.width || !photoEditorLayout.height) return;
                  const x = event.nativeEvent.locationX * editorPhoto.width / photoEditorLayout.width;
                  const y = event.nativeEvent.locationY * editorPhoto.height / photoEditorLayout.height;
                  setPhotoCropSelection({ x: Math.min(photoCropStart.x, x), y: Math.min(photoCropStart.y, y), width: Math.abs(x-photoCropStart.x), height: Math.abs(y-photoCropStart.y) });
                }}
                onResponderRelease={() => setPhotoCropStart(null)}
              >
                <Image source={{ uri: editorPhoto.uri }} style={StyleSheet.absoluteFillObject} resizeMode="stretch" />
                {!!photoCropSelection && photoEditorLayout.width > 0 && <View pointerEvents="none" style={{
                  position: "absolute", left: photoCropSelection.x / editorPhoto.width * photoEditorLayout.width,
                  top: photoCropSelection.y / editorPhoto.height * photoEditorLayout.height,
                  width: photoCropSelection.width / editorPhoto.width * photoEditorLayout.width,
                  height: photoCropSelection.height / editorPhoto.height * photoEditorLayout.height,
                  borderWidth: 2, borderColor: "#35E68B", backgroundColor: "rgba(25,190,105,0.12)"
                }} />}
              </View>
              <Text style={styles.photoEditorHint}>{photoCropMode ? "Drag over the photo to mark the area to keep." : "Use Crop to select the label sheet area, or rotate the photo."}</Text>
            </View>
            <View style={styles.photoEditorActions}>
              <Pressable onPress={() => { setPhotoCropMode(value => !value); setPhotoCropSelection(null); }} disabled={photoEditorBusy} style={[styles.photoEditorTool, photoCropMode && styles.photoEditorToolActive]}>
                <Ionicons name="crop-outline" size={21} color="#fff" /><Text style={styles.photoEditorToolText}>{photoCropMode ? "Cropping…" : "Crop"}</Text>
              </Pressable>
              <Pressable onPress={() => void rotateEditorPhoto()} disabled={photoEditorBusy} style={styles.photoEditorRotate}>
                <Ionicons name="refresh" size={23} color="#fff" />
              </Pressable>
            </View>
            <View style={styles.photoEditorFooter}>
              <Pressable onPress={cancelPhotoEditing} disabled={photoEditorBusy} style={styles.photoEditorCancel}><Text style={styles.photoEditorCancelText}>Cancel</Text></Pressable>
              <Pressable onPress={() => void applyPhotoEditor()} disabled={photoEditorBusy} style={styles.photoEditorApply}>
                {photoEditorBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.photoEditorApplyText}>{photoEditorIndex + 1 < photoEditorAssets.length ? "Done · Next photo" : "Done · Start scanning"}</Text>}
              </Pressable>
            </View>
          </>}
        </View>
      </Modal>
      <Modal visible={!!previewUri} transparent animationType="fade" onRequestClose={() => setPreviewUri(null)}>
        <Pressable onPress={() => setPreviewUri(null)} style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.92)", justifyContent: "center", alignItems: "center", padding: 18 }}>
          {!!previewUri && <Image source={{ uri: previewUri }} style={{ width: "100%", height: "82%" }} resizeMode="contain" />}
          <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700", marginTop: 14 }}>Tap anywhere to close</Text>
        </Pressable>
      </Modal>
      <Text style={styles.footer}>Manage saved barcode profiles and their confirmed training examples.</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  masthead: { flexDirection: "row", alignItems: "center", gap: 11, paddingBottom: 13 },
  headingCopy: { flex: 1 },
  mastheadRule: { height: 2, backgroundColor: colors.ink, marginBottom: 18 },
  content: { paddingHorizontal: 18, paddingTop: 20, paddingBottom: 36 },
  eyebrow: { color: colors.brand, fontSize: 8, fontWeight: "900", letterSpacing: 1.2, marginBottom: 4 },
  headingRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  icon: { width: 54, height: 54, borderRadius: 17, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center", marginBottom: 18 },
  refresh: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, marginBottom: 18 },
  refreshText: { color: colors.green, fontSize: 12, fontWeight: "700" },
  createHeader: { flexDirection: "row", alignItems: "center", marginBottom: 12, padding: 15, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg },
  profileSection: { marginTop: 18, marginBottom: 4 },
  trainingSectionToggle: { flexDirection: "row", alignItems: "center", paddingVertical: 9 },
  backToProfiles: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 5, marginBottom: 14, paddingVertical: 5, paddingRight: 10 },
  backToProfilesText: { color: colors.green, fontSize: 12, fontWeight: "800" },
  addButton: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: colors.brand, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10 },
  addButtonText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  openProfileAction: { flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 8 },
  openProfileActionText: { color: colors.green, fontSize: 12, fontWeight: "800" },
  formLabel: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 14, marginBottom: 7 },
  choiceRow: { flexDirection: "row", gap: 8 },
  choice: { flex: 1, alignItems: "center", paddingVertical: 10, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, backgroundColor: colors.canvas },
  choiceActive: { backgroundColor: colors.greenSoft, borderColor: colors.green },
  choiceText: { color: colors.muted, fontSize: 12, fontWeight: "700" },
  choiceTextActive: { color: colors.green },
  title: { color: colors.ink, fontFamily: type.display, fontSize: 25, lineHeight: 30, fontWeight: "700" },
  description: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 0, marginBottom: 20 },
  summary: { flexDirection: "row", alignItems: "center", padding: 17, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, marginBottom: 25 },
  summaryCell: { flex: 1, alignItems: "center" },
  summaryNumber: { color: colors.ink, fontSize: 25, fontWeight: "800" },
  summaryLabel: { color: colors.muted, fontSize: 9, fontWeight: "800", letterSpacing: 0.8, marginTop: 4 },
  summaryDivider: { width: 1, height: 38, backgroundColor: colors.line },
  sectionTitle: { color: colors.ink, fontFamily: type.display, fontSize: 18, fontWeight: "700" },
  sectionSub: { color: colors.muted, fontSize: 12, marginTop: 5, marginBottom: 13 },
  profileCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 0, padding: 13, marginBottom: 9, borderLeftWidth: 3, borderLeftColor: colors.green },
  singleCameraScreen: { flex: 1, backgroundColor: "#101713", paddingTop: 38, paddingHorizontal: 18, paddingBottom: 28 },
  singleCameraHeader: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 },
  singleCameraTitle: { color: "#fff", fontSize: 22, fontWeight: "800" },
  singleCameraSubtitle: { color: "#b9c9c0", fontSize: 13, lineHeight: 20, marginTop: 5 },
  singleCameraViewport: { flex: 1, borderRadius: 12, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: "#080d0a" },
  singleCameraTarget: { width: "84%", height: 148, borderWidth: 2, borderColor: "#65d69a", borderRadius: 10, justifyContent: "center" },
  singleCameraLine: { height: 2, backgroundColor: "#65d69a", opacity: 0.85 },
  singleCameraStatus: { color: "#fff", fontSize: 14, fontWeight: "700", textAlign: "center", marginTop: 12 },
  singleCameraCancel: { alignItems: "center", paddingVertical: 10 },
  archivePanel: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, padding: 12, marginTop: 12, borderRadius: radius.md },
  priceVersionList: { marginTop: 12, gap: 6 },
  priceVersionOption: { flexDirection: "row", alignItems: "center", paddingHorizontal: 11, paddingVertical: 10, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas },
  priceVersionOptionSelected: { borderColor: colors.green, backgroundColor: colors.greenSoft },
  priceVersionName: { color: colors.ink, fontSize: 12, fontWeight: "700" },
  priceVersionNameSelected: { color: colors.green },
  priceVersionMeta: { color: colors.muted, fontSize: 10, marginTop: 3 },
  addPriceButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, minHeight: 43, borderWidth: 1, borderColor: colors.green, borderRadius: radius.md, marginTop: 14 },
  addPriceButtonText: { color: colors.green, fontSize: 12, fontWeight: "800" },
  newPricePanel: { padding: 12, borderRadius: radius.md, backgroundColor: colors.canvas, marginTop: 10 },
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
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderRadius: 0, padding: 14 },
  panelTitle: { color: colors.ink, fontFamily: type.display, fontSize: 17, fontWeight: "700", marginBottom: 8 },
  panelText: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  input: { backgroundColor: "#FFFDF7", borderWidth: 1, borderColor: colors.line, borderRadius: 0, color: colors.ink, fontSize: 14, paddingHorizontal: 12, paddingVertical: 12, marginTop: 12 },
  primaryButton: { backgroundColor: colors.brand, borderRadius: 0, alignItems: "center", justifyContent: "center", paddingVertical: 13, marginTop: 14, minHeight: 46 },
  primaryButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  disabled: { opacity: 0.5 },
  error: { color: colors.danger, fontSize: 12, lineHeight: 18, marginTop: 10 },
  success: { color: colors.green, fontSize: 12, lineHeight: 18, marginTop: 10 },
  link: { color: colors.green, fontSize: 12, fontWeight: "700", marginTop: 10 },
  loading: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 22 },
  photoEditorScreen: { flex: 1, backgroundColor: colors.canvas, paddingTop: 42 },
  photoEditorHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 14 },
  photoEditorTitle: { color: colors.ink, fontFamily: type.display, fontSize: 21, fontWeight: "700" },
  photoEditorSubtitle: { color: colors.muted, fontSize: 11, marginTop: 5 },
  photoEditorBody: { flex: 1, justifyContent: "center", paddingHorizontal: 14 },
  photoEditorFrame: { width: "100%", maxHeight: 490, alignSelf: "center", overflow: "hidden", borderRadius: 0, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  photoEditorHint: { color: "#B9C9BE", fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 14 },
  photoEditorActions: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 16, paddingHorizontal: 18, paddingBottom: 14 },
  photoEditorTool: { minWidth: 112, minHeight: 48, borderRadius: 0, backgroundColor: colors.greenSoft, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  photoEditorToolActive: { backgroundColor: colors.brand },
  photoEditorToolText: { color: colors.ink, fontSize: 12, fontWeight: "700" },
  photoEditorRotate: { width: 50, height: 50, borderRadius: 0, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  photoEditorFooter: { flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingBottom: 22 },
  photoEditorCancel: { flex: 1, minHeight: 48, borderRadius: 0, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center" },
  photoEditorCancelText: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  photoEditorApply: { flex: 1.7, minHeight: 48, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  photoEditorApplyText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  footer: { color: colors.muted, fontSize: 9, fontWeight: "700", letterSpacing: 0.6, textAlign: "center", marginTop: 24 }
});
