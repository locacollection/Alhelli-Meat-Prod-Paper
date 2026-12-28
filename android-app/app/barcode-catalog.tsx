import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../providers/auth-provider";
import { supabase } from "../lib/supabase";
import {useAppearance,screenStyles} from "../providers/appearance";
import { AlhelliSeal } from "../components/AlhelliSeal";

type Product = { id: string; item_code: string; product_name: string; unit_price_fils: number; weight_step_grams: number; review_status: string; archived_at: string | null; price_version: number; created_at: string };
type CatalogResult = {
  ean13: string;
  weight_grams: number;
  total_price_fils: number;
  label_verified: boolean;
  item_code: string;
  source?: "catalog" | "sample";
};

const money = (fils: number) => (Number(fils) / 1000).toFixed(3) + " BD";
const cleanProductName = (name: string) => name.replace(/\s+\(\d+\.\d{3} BD\)$/, "").trim();
const kg = (grams: number) => (Number(grams) / 1000).toFixed(3) + " kg";

export default function BarcodeCatalogScreen() {
  const {mode,colors,pulse}=useAppearance();
  const styles=getStyles(mode);
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [weight, setWeight] = useState("1.000");
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<CatalogResult | null>(null);
  const [catalogView, setCatalogView] = useState<"products" | "weight" | "result">("products");
  const [productSearch, setProductSearch] = useState("");

  const loadProducts = useCallback(async () => {
    if (!supabase || !session?.user) { setProducts([]); setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const { data, error: queryError } = await supabase
        .from("barcode_learning_profiles")
        .select("id,item_code,product_name,unit_price_fils,weight_step_grams,review_status,archived_at,price_version,created_at")
        .eq("owner_id", session.user.id)
        .order("archived_at", { ascending: true, nullsFirst: true })
        .order("product_name", { ascending: true });
      if (queryError) throw queryError;
      const ordered = [...((data ?? []) as Product[])].sort((a, b) =>
        a.item_code.localeCompare(b.item_code) ||
        cleanProductName(a.product_name).localeCompare(cleanProductName(b.product_name)) ||
        a.created_at.localeCompare(b.created_at)
      );
      const versionCounts = new Map<string, number>();
      const rows = ordered.map(row => {
        const key = row.item_code + "::" + cleanProductName(row.product_name).toLocaleLowerCase();
        const nextVersion = (versionCounts.get(key) ?? 0) + 1;
        versionCounts.set(key, nextVersion);
        return { ...row, price_version: Math.max(Number(row.price_version || 1), nextVersion) };
      });
      setProducts(rows);
      setSelectedProfileId(current => rows.some(row => row.id === current) ? current : rows[0]?.id ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load barcode products.");
    } finally { setLoading(false); }
  }, [session?.user?.id]);

  useEffect(() => { void loadProducts(); }, [loadProducts]);

  const selectedProfile = products.find(product => product.id === selectedProfileId) ?? null;
  const filteredProducts = products.filter(product => (cleanProductName(product.product_name) + " " + product.item_code).toLocaleLowerCase().includes(productSearch.trim().toLocaleLowerCase()));

  async function findBarcode() {
    if (!supabase || !selectedProfile || searching) return;
    setResult(null); setError("");
    const raw = weight.trim().replace(",", ".");
    if (!/^\d{1,2}(?:\.\d{1,3})?$/.test(raw)) { setError("Enter a weight in kilograms, for example 1.250."); return; }
    const grams = Math.round(Number(raw) * 1000);
    if (!Number.isSafeInteger(grams) || grams < selectedProfile.weight_step_grams || grams > 100000 || grams % selectedProfile.weight_step_grams !== 0) {
      setError("Weight must follow this profile’s " + selectedProfile.weight_step_grams + " g increments.");
      return;
    }
    setSearching(true);
    try {
      const { data: catalogData, error: catalogError } = await supabase
        .from("meat_barcode_catalog")
        .select("ean13,weight_grams,total_price_fils,label_verified,item_code")
        .eq("item_code", selectedProfile.item_code)
        .eq("unit_price_fils_per_kg", selectedProfile.unit_price_fils)
        .eq("weight_grams", grams)
        .maybeSingle();
      if (catalogError) throw catalogError;
      if (catalogData) {
        setResult({ ...(catalogData as CatalogResult), source: "catalog" });
        setCatalogView("result");
      } else {
        const { data: sample, error: sampleError } = await supabase
          .from("barcode_learning_examples")
          .select("barcode,weight_grams,total_price_fils")
          .eq("owner_id", session!.user.id)
          .eq("profile_id", selectedProfile.id)
          .eq("weight_grams", grams)
          .maybeSingle();
        if (sampleError) throw sampleError;
        if (!sample) throw new Error(selectedProfile.review_status === "validated"
          ? "This saved profile is validated, but there is no saved barcode for this exact weight yet."
          : "No barcode is saved for this weight. Add confirmed label examples in Learning Profiles first.");
        setResult({
          ean13: sample.barcode,
          weight_grams: Number(sample.weight_grams),
          total_price_fils: Number(sample.total_price_fils),
          label_verified: true,
          item_code: selectedProfile.item_code,
          source: "sample"
        });
        setCatalogView("result");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Barcode lookup failed.");
    } finally { setSearching(false); }
  }

  return (
    <ScrollView style={[styles.page, {marginTop:insets.top}]} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.heading}>
        <AlhelliSeal/>
        <View style={{flex:1}}>
          <Text style={styles.eyebrow}>ALHELLI  /  BARCODE LIBRARY</Text>
          <Text style={styles.title}>Barcode catalogue</Text>
        </View>
        <Pressable onPress={() => void loadProducts()} disabled={loading} hitSlop={10}>
          {loading ? <ActivityIndicator color={colors.brand}/> : <Ionicons name="refresh" size={19} color={colors.brand}/>}
        </Pressable>
      </View>
      {!session?.user ? (
        <View style={styles.panel}><Text style={styles.panelTitle}>Staff sign-in required</Text><Text style={styles.body}>Sign in from the Products workspace, then return to the barcode catalogue.</Text></View>
      ) : loading ? (
        <View style={styles.panel}><ActivityIndicator color={colors.brand}/><Text style={styles.helper}>Loading product register…</Text></View>
      ) : catalogView === "products" ? (
        <View style={styles.directory}>
          <View style={styles.directoryHeading}><View><Text style={styles.panelTitle}>Choose a product</Text><Text style={styles.helper}>{products.length} saved price profiles</Text></View><Text style={styles.directoryCount}>01 / 03</Text></View>
          <TextInput value={productSearch} onChangeText={setProductSearch} placeholder="Search product name or PLU" placeholderTextColor={colors.muted} style={styles.input}/>
          {filteredProducts.length ? filteredProducts.map(product => (
            <Pressable key={product.id} onPress={() => { setSelectedProfileId(product.id); setResult(null); setError(""); setCatalogView("weight"); }} style={({pressed})=>[styles.directoryRow,pressed&&styles.directoryPressed]}>
              <View style={styles.productCode}><Text style={styles.productCodeText}>{product.item_code}</Text></View>
              <View style={styles.selectorTextWrap}><Text style={styles.selectorName}>{cleanProductName(product.product_name)}</Text><Text style={styles.selectorMeta}>Price {product.price_version}  ·  {money(product.unit_price_fils)}/kg</Text><Text style={styles.selectorMeta}>{product.review_status.toUpperCase()}{product.archived_at ? "  ·  PREVIOUS PRICE" : ""}</Text></View>
              <Ionicons name="arrow-forward" size={18} color={colors.brand}/>
            </Pressable>
          )) : <Text style={styles.body}>No products match this search.</Text>}
        </View>
      ) : catalogView === "weight" ? (
        <View style={styles.panel}>
          <Pressable onPress={() => { setCatalogView("products"); setResult(null); }} style={styles.backRow}><Ionicons name="arrow-back" size={16} color={colors.brand}/><Text style={styles.backText}>Product directory</Text></Pressable>
          <Text style={styles.panelTitle}>{selectedProfile ? cleanProductName(selectedProfile.product_name) : "Select a product"}</Text>
          {selectedProfile && <Text style={styles.helper}>PLU {selectedProfile.item_code}  ·  Price {selectedProfile.price_version}  ·  {money(selectedProfile.unit_price_fils)}/kg</Text>}
          <Text style={styles.label}>Printed weight (kg)</Text>
          <TextInput value={weight} onChangeText={value => { setWeight(value); setResult(null); }} keyboardType="decimal-pad" style={styles.input} placeholder="1.000" placeholderTextColor={colors.muted}/>
          <Text style={styles.helper}>Step · {selectedProfile?.weight_step_grams ?? "—"} g.</Text>
          <Pressable onPress={() => void findBarcode()} disabled={!selectedProfileId || searching} style={[styles.primaryButton,(!selectedProfileId||searching)&&styles.disabled]}>{searching ? <ActivityIndicator color="#fff"/> : <Text style={styles.primaryText}>Find barcode</Text>}</Pressable>
        </View>
      ) : result ? (
        <View style={styles.panel}>
          <Pressable onPress={() => setCatalogView("weight")} style={styles.backRow}><Ionicons name="arrow-back" size={16} color={colors.brand}/><Text style={styles.backText}>Back to weight</Text></Pressable>
          <View style={styles.resultHead}><Text style={styles.panelTitle}>Barcode result</Text><Text style={[styles.status,result.label_verified?styles.verified:styles.calculated]}>{result.label_verified?"Label verified":"Calculated record"}</Text></View>
          <Text style={styles.resultLabel}>EAN-13</Text><Text selectable style={styles.barcode}>{result.ean13}</Text>
          <View style={styles.resultRow}><Text style={styles.body}>Weight</Text><Text style={styles.resultValue}>{kg(result.weight_grams)}</Text></View>
          <View style={styles.resultRow}><Text style={styles.body}>Total price</Text><Text style={styles.resultValue}>{money(result.total_price_fils)}</Text></View>
          <Pressable onPress={() => void Share.share({message:result.ean13})} style={styles.copyButton}><Ionicons name="share-outline" size={17} color={colors.green}/><Text style={styles.copyText}>Share barcode</Text></Pressable>
          <Text style={styles.helper}>{result.source==="sample"?"Confirmed sample":"Verify sticker and current price."}</Text>
          <Pressable onPress={() => {setResult(null);setCatalogView("products");setProductSearch("");}} style={styles.primaryButton}><Text style={styles.primaryText}>Look up another product</Text></Pressable>
        </View>
      ) : null}
      {!!error && <View style={styles.notice}><Text style={styles.error}>{error}</Text></View>}
    </ScrollView>
  );
}

const getStyles=screenStyles(({colors,spacing,radius,type,pulse})=>StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  directory: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, padding: 14 },
  directoryHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  directoryCount: { color: colors.brand, fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  directoryRow: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 68, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line,paddingHorizontal:14,marginBottom:8,minHeight:60} as const : {}) },
  directoryPressed: { backgroundColor: colors.greenSoft },
  productCode: { width: 45, height: 38, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center", backgroundColor: colors.canvas },
  productCodeText: { color: colors.brand, fontFamily: type.mono, fontSize: 11, fontWeight: "800" },
  backRow: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 18 },
  backText: { color: colors.brand, fontSize: 11, fontWeight: "900" },
  content: { padding: spacing.lg, paddingTop: 20, paddingBottom: 40 },
  eyebrow: { color: colors.brand, fontSize: 11, fontWeight: "900", letterSpacing: 1.1, marginBottom: 3, ...(pulse ? {fontSize:11,letterSpacing:1.6} as const : {}) },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 22 },
  title: { color: colors.ink, fontFamily: type.display, fontSize: 24, fontWeight: "700", ...(pulse ? {fontWeight:'800',letterSpacing:-0.7,fontSize:25,lineHeight:31} as const : {}) },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderRadius: 0, padding: 14, marginBottom: 13, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },
  panelTitle: { color: colors.ink, fontSize: 16, fontWeight: "700", marginBottom: 12 },
  body: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  label: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 10, marginBottom: 6 },
  selectorTextWrap: { flex: 1 },
  selectorName: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  selectorMeta: { color: colors.muted, fontSize: 11, marginTop: 4 },
  input: { minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: 0, paddingHorizontal: 13, color: colors.ink, fontSize: 15, backgroundColor: pulse ? colors.surface : "#FFFDF7", ...(pulse ? {borderRadius:14,minHeight:50,backgroundColor:colors.canvas,borderColor:colors.line} as const : {}) },
  helper: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
  primaryButton: { minHeight: 47, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginTop: 14, ...(pulse ? {borderRadius:15,minHeight:49} as const : {}) },
  primaryText: { color: "#fff", fontWeight: "700", fontSize: 13, ...(pulse ? {fontSize:15} as const : {}) },
  disabled: { opacity: .5 },
  notice: { padding: 12, borderRadius: radius.md, backgroundColor: colors.amberSoft, marginBottom: 12, ...(pulse ? {borderRadius:12} as const : {}) },
  error: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  resultHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  status: { fontSize: 11, fontWeight: "800", paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.pill },
  verified: { color: colors.green, backgroundColor: colors.greenSoft },
  calculated: { color: colors.muted, backgroundColor: colors.canvas },
  resultLabel: { color: colors.muted, fontSize: 11, marginTop: 12 },
  barcode: { color: colors.ink, fontSize: 25, fontWeight: "800", letterSpacing: 1, marginVertical: 8 },
  resultRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderTopColor: colors.line, paddingVertical: 9 },
  resultValue: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  copyButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, minHeight: 42, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, marginTop: 10 },
  copyText: { color: colors.green, fontSize: 12, fontWeight: "700" }
}));
