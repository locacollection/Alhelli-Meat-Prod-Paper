import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Animated, Modal, Pressable, ScrollView, Share, StyleSheet,
  Text, TextInput, View
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../providers/auth-provider";
import { supabase } from "../lib/supabase";
import {useAppearance,screenStyles} from "../providers/appearance";
import { AlhelliSeal } from "../components/AlhelliSeal";

type Profile = {
  id: string; item_code: string; product_name: string; unit_price_fils: number;
  weight_step_grams: number; rounding_fils: number; barcode_prefix: string;
  pattern_mode: string; review_status: string; price_version: number; archived_at: string | null;
};
type Match = {
  key: string; source: string; title: string; itemCode: string;
  weightGrams: number | null; pieces: number | null; unitRate: number | null;
  totalFils: number | null; verified: boolean; note: string;
};
const clean = (value: string) => value.replace(/[\s-]/g, "");
const validEan13 = (value: string) => {
  if (!/^\d{13}$/.test(value)) return false;
  const sum = value.slice(0, 12).split("").reduce((total, digit, index) =>
    total + Number(digit) * (index % 2 ? 3 : 1), 0);
  return Number(value[12]) === (10 - sum % 10) % 10;
};
const money = (value: number | null) => Number.isInteger(value) ? (Number(value) / 1000).toFixed(3) + " BD" : "Not saved";
const weight = (value: number | null) => Number.isInteger(value) ? (Number(value) / 1000).toFixed(3) + " kg" : "Not confirmed";
const roundedPrice = (grams: number, rate: number, rounding: number) =>
  Math.floor((grams * rate + rounding * 500) / (rounding * 1000)) * rounding;
const verifier = (price: number) => {
  if (!Number.isSafeInteger(price) || price < 0 || price > 99999) return null;
  const digits = String(price).padStart(5, "0");
  const maps = [[0,5,1,6,2,7,3,8,4,9],[0,2,4,6,8,9,1,3,5,7],[0,5,9,4,8,3,7,2,6,1],[0,5,1,6,2,7,3,8,4,9],[0,2,4,6,8,9,1,3,5,7]];
  const inverse = [0,9,7,5,3,1,8,6,4,2];
  const sum = digits.split("").reduce((n,d,i) => n + maps[i][Number(d)], 0);
  return inverse[(10 - sum % 10) % 10];
};

function decodeProfile(barcode: string, profile: Profile): { weight: number | null; total: number | null; ambiguous: boolean; possibilities: number[] } | null {
  if (profile.review_status !== "validated" || profile.barcode_prefix !== barcode.slice(0, 6)) return null;
  const mode = profile.pattern_mode;
  if (!["price5_verified", "price6", "weight5", "weight6"].includes(mode)) return null;
  let total: number | null = null;
  let candidates: number[] = [];
  if (mode === "price5_verified" || mode === "price6") {
    total = Number(mode === "price5_verified" ? barcode.slice(7, 12) : barcode.slice(6, 12));
    if (mode === "price5_verified" && Number(barcode[6]) !== verifier(total)) return null;
    for (let grams = profile.weight_step_grams; grams <= 100000; grams += profile.weight_step_grams) {
      if (roundedPrice(grams, Number(profile.unit_price_fils), Number(profile.rounding_fils)) === total) {
        candidates.push(grams);
        if (candidates.length > 60) break;
      }
    }
  } else {
    const grams = Number(barcode.slice(mode === "weight5" ? 7 : 6, 12));
    candidates = [grams];
    total = roundedPrice(grams, Number(profile.unit_price_fils), Number(profile.rounding_fils));
  }
  candidates = candidates.filter(grams => Number.isInteger(grams) && grams > 0 && grams <= 100000 && grams % profile.weight_step_grams === 0);
  if (candidates.length === 1) return { weight: candidates[0], total, ambiguous: false, possibilities: candidates };
  if (candidates.length > 1) return { weight: null, total, ambiguous: true, possibilities: candidates.slice(0, 10) };
  return null;
}

export default function BarcodeTesterScreen() {
  const {mode,colors,pulse}=useAppearance();
  const styles=getStyles(mode);
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const scanLineY = useRef(new Animated.Value(0)).current;
  const [barcode, setBarcode] = useState("");
  const [checking, setChecking] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [error, setError] = useState("");
  const [matches, setMatches] = useState<Match[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [resultBarcode, setResultBarcode] = useState("");

  const runTest = useCallback(async (raw: string) => {
    if (!supabase || !session?.user || checking) return;
    const value = clean(raw);
    setError(""); setMatches([]); setNotes([]); setResultBarcode("");
    if (!validEan13(value)) { setError("Enter a valid 13-digit EAN-13 barcode with the correct check digit."); return; }
    setChecking(true);
    try {
      const owner = session.user.id;
      const [profileResult, exampleResult, customResult, catalogResult] = await Promise.all([
        supabase.from("barcode_learning_profiles")
          .select("id,item_code,product_name,unit_price_fils,weight_step_grams,rounding_fils,barcode_prefix,pattern_mode,review_status,price_version,archived_at")
          .eq("owner_id", owner).order("created_at", { ascending: true }).limit(2000),
        supabase.from("barcode_learning_examples")
          .select("profile_id,barcode,weight_grams,total_price_fils,verified_from_label")
          .eq("owner_id", owner).eq("barcode", value).limit(100),
        supabase.from("custom_barcode_items")
          .select("barcode,item_code,product_name,unit_type,weight_grams,quantity_pieces,unit_price_fils,total_price_fils")
          .eq("owner_id", owner).eq("barcode", value).limit(100),
        supabase.from("meat_barcode_catalog")
          .select("ean13,item_code,product_name,weight_grams,unit_price_fils_per_kg,total_price_fils,label_verified")
          .eq("ean13", value).limit(100)
      ]);
      for (const result of [profileResult, exampleResult, customResult, catalogResult]) if (result.error) throw result.error;
      const profiles = (profileResult.data ?? []) as Profile[];
      const byId = new Map(profiles.map(profile => [profile.id, profile]));
      const meatCodes = new Set(["6777", "6780", "6781"]);
      const barcodeCode = value.startsWith("96") && meatCodes.has(value.slice(2, 6)) ? value.slice(2, 6) : null;
      const next: Match[] = [];
      const warnings: string[] = [];
      const wrongAssignment = (code: string) => Boolean(barcodeCode && code !== barcodeCode);

      for (const row of exampleResult.data ?? []) {
        const profile = byId.get(String(row.profile_id));
        if (!profile) { warnings.push("A saved training example has no accessible learning profile."); continue; }
        if (profile.archived_at) continue;
        if (wrongAssignment(profile.item_code)) { warnings.push("A training example is assigned to the wrong meat product and was excluded."); continue; }
        const grams = Number(row.weight_grams), total = Number(row.total_price_fils);
        const rate = Number(profile.unit_price_fils);
        const tolerance = ["6376", "6668", "7144"].includes(String(profile.item_code)) ? 5 : 0;
        const matchesPrice = Math.abs(roundedPrice(grams, rate, Number(profile.rounding_fils)) - total) <= tolerance;
        const prefixMatches = !profile.barcode_prefix || value.startsWith(profile.barcode_prefix);
        const verified = row.verified_from_label === true && matchesPrice && prefixMatches &&
          grams % Number(profile.weight_step_grams) === 0;
        next.push({
          key: "training:" + profile.id + ":" + grams + ":" + total,
          source: verified ? "Confirmed training label" : "Saved training example · review",
          title: profile.product_name, itemCode: profile.item_code,
          weightGrams: grams, pieces: null, unitRate: rate, totalFils: total,
          verified, note: !prefixMatches ? "Saved training label prefix conflicts with this profile. Review the original record." : matchesPrice ? "Exact barcode found in saved training labels. Compare the physical sticker." : "Stored weight and total conflict with the saved profile price."
        });
      }

      for (const row of customResult.data ?? []) {
        const code = String(row.item_code || "");
        if (wrongAssignment(code)) { warnings.push("A saved barcode has a different product assignment and was excluded."); continue; }
        const pieces = row.unit_type === "pcs" ? Number(row.quantity_pieces) : null;
        next.push({
          key: "custom:" + row.barcode + ":" + code,
          source: "Exact saved barcode", title: String(row.product_name || "Saved item"), itemCode: code,
          weightGrams: pieces === null && row.weight_grams !== null && row.weight_grams !== undefined ? Number(row.weight_grams) : null,
          pieces: row.quantity_pieces !== null && row.quantity_pieces !== undefined && Number.isInteger(pieces) ? pieces : null,
          unitRate: row.unit_price_fils !== null && row.unit_price_fils !== undefined && Number.isInteger(Number(row.unit_price_fils)) ? Number(row.unit_price_fils) : null,
          totalFils: row.total_price_fils !== null && row.total_price_fils !== undefined && Number.isInteger(Number(row.total_price_fils)) ? Number(row.total_price_fils) : null,
          verified: false, note: "Exact database record. This is not an independent reading of the current sticker."
        });
      }

      for (const row of catalogResult.data ?? []) {
        const code = String(row.item_code || "");
        if (wrongAssignment(code)) { warnings.push("A catalog record has a different product assignment and was excluded."); continue; }
        next.push({
          key: "catalog:" + row.ean13 + ":" + code + ":" + row.weight_grams,
          source: row.label_verified ? "Verified catalog label" : "Unverified catalog record",
          title: String(row.product_name || "Catalog item"), itemCode: code,
          weightGrams: Number(row.weight_grams), pieces: null,
          unitRate: Number.isInteger(Number(row.unit_price_fils_per_kg)) ? Number(row.unit_price_fils_per_kg) : null,
          totalFils: Number.isInteger(Number(row.total_price_fils)) ? Number(row.total_price_fils) : null,
          verified: row.label_verified === true,
          note: row.label_verified ? "Exact barcode marked as verified in the catalog. Check the printed sticker." : "Catalog record is not marked as label-verified."
        });
      }

      const exactProfiles = new Set(next.filter(item => item.key.startsWith("training:")).map(item => item.key.split(":")[1]));
      for (const profile of profiles) {
        if (profile.archived_at) continue;
        if (wrongAssignment(profile.item_code)) continue;
        if (exactProfiles.has(profile.id)) continue;
        const decoded = decodeProfile(value, profile);
        if (!decoded) continue;
        next.push({
          key: "pattern:" + profile.id, source: decoded.ambiguous ? "Ambiguous learned pattern" : "Learned pattern estimate",
          title: profile.product_name, itemCode: profile.item_code,
          weightGrams: decoded.weight, pieces: null, unitRate: Number(profile.unit_price_fils),
          totalFils: decoded.total, verified: false,
          note: decoded.ambiguous
            ? "Barcode encodes a price that fits multiple weights. It cannot establish an exact weight. Possible weights: " + decoded.possibilities.map(v => (v / 1000).toFixed(3) + " kg").join(", ")
            : "Inferred from a validated profile pattern. This barcode is not an exact saved label. Check the printed sticker."
        });
      }

      const grouped = new Map<string, Match>();
      for (const item of next) {
        const identity = [item.itemCode, item.weightGrams ?? "?", item.pieces ?? "?", item.unitRate ?? "?", item.totalFils ?? "?"].join(":");
        const old = grouped.get(identity);
        if (!old || (!old.verified && item.verified)) grouped.set(identity, item);
      }
      const finalMatches = [...grouped.values()].sort((a, b) => Number(b.verified) - Number(a.verified));
      if (new Set(finalMatches.map(item => [item.itemCode, item.weightGrams, item.pieces, item.unitRate, item.totalFils].join(":"))).size > 1) {
        warnings.push("Several saved records disagree about item, weight or price. Check the printed sticker; do not choose automatically.");
      }
      if (!finalMatches.length) warnings.push("No exact saved barcode or usable validated learning pattern matched this number.");
      setMatches(finalMatches); setNotes(warnings); setResultBarcode(value); setBarcode(value);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Barcode test failed.");
    } finally { setChecking(false); }
  }, [session?.user?.id, checking]);

  useEffect(() => { setMatches([]); setNotes([]); setResultBarcode(""); }, [session?.user?.id]);
  useEffect(() => {
    if (!cameraOpen) { scanLineY.stopAnimation(); scanLineY.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(scanLineY, { toValue: 88, duration: 1250, useNativeDriver: true }),
      Animated.timing(scanLineY, { toValue: 0, duration: 1250, useNativeDriver: true })
    ]));
    loop.start();
    return () => loop.stop();
  }, [cameraOpen, scanLineY]);



  async function openCamera() {
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) { Alert.alert("Camera permission needed", "Allow camera access to scan a barcode."); return; }
    }
    setScanned(false); setCameraOpen(true);
  }
  function onBarcode(result: { data: string }) {
    if (scanned) return;
    setScanned(true); setCameraOpen(false);
    const value = clean(result.data);
    setBarcode(value);
    void runTest(value);
  }

  return (
    <View style={[styles.page, {marginTop:insets.top}]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.heading}>
          <AlhelliSeal/>
          <View style={{flex:1}}>
            <Text style={styles.eyebrow}>ALHELLI  /  CHECKING DESK</Text>
            <Text style={styles.title}>Barcode check</Text>
          </View>
        </View>
        {!session?.user ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Staff sign-in required</Text>
            <Text style={styles.body}>Sign in from Learning Profiles or Production Paper to access your private saved examples.</Text>
          </View>
        ) : (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Scan or enter barcode</Text>
            <TextInput value={barcode} onChangeText={value => { setBarcode(value.replace(/\D/g, "").slice(0, 13)); setMatches([]); setNotes([]); setResultBarcode(""); setError(""); }}
              keyboardType="number-pad" maxLength={13} style={styles.input} placeholder="13-digit EAN-13 barcode" placeholderTextColor={colors.muted} />
            <View style={styles.actions}>
              <Pressable onPress={() => void openCamera()} style={styles.secondaryButton}><Ionicons name="camera-outline" size={17} color={colors.green} /><Text style={styles.secondaryText}>Scan barcode</Text></Pressable>
              <Pressable onPress={() => void runTest(barcode)} disabled={checking || barcode.length !== 13} style={[styles.primaryButton, (checking || barcode.length !== 13) && styles.disabled]}>
                {checking ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Test barcode</Text>}
              </Pressable>
            </View>
          </View>
        )}
        {!!error && <View style={styles.notice}><Text style={styles.error}>{error}</Text></View>}
        {!!resultBarcode && (
          <View style={styles.panel}>
            <View style={styles.resultHead}>
              <Text style={styles.panelTitle}>Results</Text>
              <Pressable onPress={() => void Share.share({ message: resultBarcode })}><Ionicons name="share-outline" size={19} color={colors.green} /></Pressable>
            </View>
            <Text style={styles.barcode}>{resultBarcode}</Text>
            <Text style={styles.helper}>{matches.length} matching record{matches.length === 1 ? "" : "s"} found.</Text>
            {notes.map((note, index) => <Text key={index} style={styles.warning}>{note}</Text>)}
            {matches.map(item => (
              <View key={item.key} style={styles.match}>
                <View style={styles.matchHead}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.matchTitle}>{item.itemCode} · {item.title}</Text>
                    <Text style={styles.matchSource}>{item.source}</Text>
                  </View>
                  {item.verified && <Ionicons name="checkmark-circle" size={20} color={colors.green} />}
                </View>
                <View style={styles.resultRow}><Text style={styles.body}>Weight / quantity</Text><Text style={styles.value}>{item.pieces !== null ? item.pieces + " pcs" : weight(item.weightGrams)}</Text></View>
                <View style={styles.resultRow}><Text style={styles.body}>Unit price</Text><Text style={styles.value}>{money(item.unitRate)}{item.weightGrams !== null ? "/kg" : ""}</Text></View>
                <View style={styles.resultRow}><Text style={styles.body}>Total</Text><Text style={styles.value}>{money(item.totalFils)}</Text></View>
                <Text style={styles.helper}>{item.note}</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <Modal visible={cameraOpen} animationType="slide" onRequestClose={() => setCameraOpen(false)}>
        <View style={styles.cameraScreen}>
          <View style={styles.cameraHeader}><Text style={styles.cameraTitle}>Scan a barcode</Text><Pressable onPress={() => setCameraOpen(false)}><Ionicons name="close" size={27} color="#fff" /></Pressable></View>
          <View style={styles.cameraStage}>
            <CameraView style={StyleSheet.absoluteFill} facing="back" onBarcodeScanned={scanned ? undefined : onBarcode} barcodeScannerSettings={{ barcodeTypes: ["ean13"] }} />
            <View pointerEvents="none" style={styles.scanFrame}><Animated.View style={[styles.scanLaser, { transform: [{ translateY: scanLineY }] }]} /></View>
          </View>
          <Text style={styles.cameraHelp}>Hold one complete EAN-13 barcode inside the frame.</Text>
          <Pressable onPress={() => setCameraOpen(false)} style={styles.cancel}><Text style={styles.cancelText}>Cancel scanning</Text></Pressable>
        </View>
      </Modal>
    </View>
  );
}

const getStyles=screenStyles(({colors,spacing,radius,type,pulse})=>StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 20, paddingBottom: 42 },
  eyebrow: { color: colors.brand, fontSize: 11, fontWeight: "900", letterSpacing: 1.1, marginBottom: 3, ...(pulse ? {fontSize:11,letterSpacing:1.6} as const : {}) },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 22 },
  title: { color: colors.ink, fontFamily: type.display, fontSize: 24, fontWeight: "700", ...(pulse ? {fontWeight:'800',letterSpacing:-0.7,fontSize:25,lineHeight:31} as const : {}) },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderRadius: 0, padding: 14, marginBottom: 13, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },
  panelTitle: { color: colors.ink, fontSize: 16, fontWeight: "700" },
  body: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  input: { minHeight: 49, borderWidth: 1, borderColor: colors.line, borderRadius: 0, paddingHorizontal: 13, color: colors.ink, fontSize: 16, backgroundColor: pulse ? colors.surface : "#FFFDF7", marginTop: 12, ...(pulse ? {borderRadius:14,minHeight:50,backgroundColor:colors.canvas,borderColor:colors.line} as const : {}) },
  actions: { flexDirection: "row", gap: 9, marginTop: 12 },
  primaryButton: { flex: 1, minHeight: 46, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", ...(pulse ? {borderRadius:15,minHeight:49} as const : {}) },
  primaryText: { color: "#fff", fontSize: 12, fontWeight: "700", ...(pulse ? {fontSize:15} as const : {}) },
  secondaryButton: { flex: 1, minHeight: 46, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.greenSoft, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", ...(pulse ? {borderRadius:15,minHeight:49} as const : {}) },
  secondaryText: { color: colors.green, fontSize: 12, fontWeight: "700" },
  disabled: { opacity: .5 },
  helper: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
  notice: { backgroundColor: colors.amberSoft, borderRadius: radius.md, padding: 12, marginBottom: 12, ...(pulse ? {borderRadius:12} as const : {}) },
  error: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  warning: { color: "#80551F", backgroundColor: colors.amberSoft, padding: 10, borderRadius: radius.md, marginTop: 8, fontSize: 11, lineHeight: 16 },
  resultHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  barcode: { color: colors.ink, fontSize: 22, fontWeight: "800", letterSpacing: 1, marginTop: 10 },
  match: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 13, paddingTop: 12, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },
  matchHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  matchTitle: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  matchSource: { color: colors.green, fontSize: 11, fontWeight: "700", marginTop: 4 },
  resultRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderTopColor: colors.line, paddingVertical: 8 },
  value: { color: colors.ink, fontSize: 12, fontWeight: "700" },
  cameraScreen: { flex: 1, backgroundColor: "#07110D", paddingTop: 54, paddingHorizontal: 18 },
  cameraHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingBottom: 18 },
  cameraTitle: { color: "#fff", fontSize: 19, fontWeight: "700" },
  cameraStage: { height: 300, borderRadius: 18, overflow: "hidden", backgroundColor: "#000", justifyContent: "center" },
  scanFrame: { height: 110, marginHorizontal: 25, borderWidth: 2, borderColor: "#64D69A", borderRadius: 12, overflow: "hidden", justifyContent: "center" },
  scanLaser: { height: 2, backgroundColor: "#64D69A" },
  cameraHelp: { color: "#fff", fontSize: 12, textAlign: "center", marginTop: 20 },
  cancel: { minHeight: 46, alignItems: "center", justifyContent: "center", marginTop: 16, borderRadius: radius.md, borderWidth: 1, borderColor: "#38574B" },
  cancelText: { color: "#fff", fontSize: 12, fontWeight: "700" }
}));
