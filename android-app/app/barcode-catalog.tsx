import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../providers/auth-provider";
import { supabase } from "../lib/supabase";
import { colors, radius, spacing, type } from "../theme";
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
  const { session } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [weight, setWeight] = useState("1.000");
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<CatalogResult | null>(null);
  const [showProductPicker, setShowProductPicker] = useState(false);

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
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Barcode lookup failed.");
    } finally { setSearching(false); }
  }

  return (
    <>
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.heading}>
        <AlhelliSeal/>
        <View style={{flex:1}}>
          <Text style={styles.eyebrow}>ALHELLI  /  PRODUCT INDEX</Text>
          <Text style={styles.title}>Barcode catalogue</Text>
          <Text style={styles.description}>Look up a saved barcode by product and exact weight.</Text>
        </View>
        <Pressable onPress={() => void loadProducts()} disabled={loading} hitSlop={10}>
          {loading ? <ActivityIndicator color={colors.brand}/> : <Ionicons name="refresh" size={19} color={colors.brand}/>}
        </Pressable>
      </View>

      {!session?.user ? (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Staff sign-in required</Text>
          <Text style={styles.body}>Sign in from the Learning Profiles or Production Paper screen, then return here.</Text>
        </View>
      ) : (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Find a barcode</Text>
          <Text style={styles.label}>Product</Text>
          {loading ? (
            <View style={styles.selectorLoading}><ActivityIndicator color={colors.green} /><Text style={styles.helper}>Loading saved profiles…</Text></View>
          ) : products.length ? (
            <Pressable onPress={() => setShowProductPicker(true)} style={styles.productSelector}>
              <View style={styles.selectorIcon}><Ionicons name="pricetag-outline" size={18} color={colors.green} /></View>
              <View style={styles.selectorTextWrap}>
                <Text style={styles.selectorName} numberOfLines={1}>{selectedProfile ? cleanProductName(selectedProfile.product_name) : "Select a product"}</Text>
                <Text style={styles.selectorMeta} numberOfLines={1}>{selectedProfile ? "PLU " + selectedProfile.item_code + " · Price " + selectedProfile.price_version + " · " + money(selectedProfile.unit_price_fils) + "/kg" : products.length + " saved price versions"}</Text>
              </View>
              <Ionicons name="chevron-down" size={19} color={colors.muted} />
            </Pressable>
          ) : <Text style={styles.body}>No saved learning profiles found. Create a profile in Learning first.</Text>}
          {selectedProfile && <Text style={styles.helper}>{selectedProfile.review_status.toUpperCase()}{selectedProfile.archived_at ? " · Previous price profile" : ""}</Text>}
          <Text style={styles.label}>Weight (kg)</Text>
          <TextInput value={weight} onChangeText={value => { setWeight(value); setResult(null); }} keyboardType="decimal-pad" style={styles.input} placeholder="1.000" placeholderTextColor={colors.muted} />
          <Text style={styles.helper}>Enter the exact printed weight. Allowed range and increments follow the selected profile.</Text>
          <Pressable onPress={() => void findBarcode()} disabled={!selectedProfileId || searching || loading} style={[styles.primaryButton, (!selectedProfileId || searching || loading) && styles.disabled]}>
            {searching ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Find barcode</Text>}
          </Pressable>
        </View>
      )}

      {!!error && <View style={styles.notice}><Text style={styles.error}>{error}</Text></View>}
      {result && (
        <View style={styles.panel}>
          <View style={styles.resultHead}>
            <Text style={styles.panelTitle}>Barcode result</Text>
            <Text style={[styles.status, result.label_verified ? styles.verified : styles.calculated]}>{result.label_verified ? "Label verified" : "Calculated record"}</Text>
          </View>
          <Text style={styles.resultLabel}>EAN-13</Text>
          <Text selectable style={styles.barcode}>{result.ean13}</Text>
          <View style={styles.resultRow}><Text style={styles.body}>Weight</Text><Text style={styles.resultValue}>{kg(result.weight_grams)}</Text></View>
          <View style={styles.resultRow}><Text style={styles.body}>Total price</Text><Text style={styles.resultValue}>{money(result.total_price_fils)}</Text></View>
          <Pressable onPress={() => void Share.share({ message: result.ean13 })} style={styles.copyButton}>
            <Ionicons name="copy-outline" size={17} color={colors.green} /><Text style={styles.copyText}>Share barcode</Text>
          </Pressable>
          <Text style={styles.helper}>{result.source === "sample" ? "Retrieved from a confirmed label saved in this profile." : "Check the physical label and current item price. A catalog match does not guarantee checkout acceptance."}</Text>
        </View>
      )}
    </ScrollView>

      <Modal
        visible={showProductPicker}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setShowProductPicker(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowProductPicker(false)} />
          <View style={styles.pickerPanel}>
            <View style={styles.pickerHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.pickerTitle}>Select Product</Text>
                <Text style={styles.pickerSubtitle}>{products.length} saved price version{products.length === 1 ? "" : "s"}</Text>
              </View>
              <Pressable onPress={() => setShowProductPicker(false)} hitSlop={10} style={styles.closePicker}>
                <Ionicons name="close" size={21} color={colors.ink} />
              </Pressable>
            </View>
            <ScrollView style={styles.pickerList} keyboardShouldPersistTaps="handled">
              {products.map(product => {
                const active = selectedProfileId === product.id;
                return (
                  <Pressable
                    key={product.id}
                    onPress={() => { setSelectedProfileId(product.id); setResult(null); setShowProductPicker(false); }}
                    style={[styles.pickerOption, active && styles.pickerOptionActive]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.pickerProductName, active && styles.pickerProductNameActive]}>{cleanProductName(product.product_name)}</Text>
                      <Text style={[styles.pickerProductMeta, active && styles.pickerProductNameActive]}>PLU {product.item_code} · Price {product.price_version} · {money(product.unit_price_fils)}/kg</Text>
                      <Text style={[styles.pickerProductStatus, active && styles.pickerProductNameActive]}>{product.review_status.toUpperCase()}{product.archived_at ? " · PREVIOUS PRICE" : ""}</Text>
                    </View>
                    {active && <Ionicons name="checkmark-circle" size={21} color="#fff" />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 20, paddingBottom: 40 },
  eyebrow: { color: colors.brand, fontSize: 8, fontWeight: "900", letterSpacing: 1.1, marginBottom: 3 },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 22 },
  icon: { width: 48, height: 48, borderRadius: 15, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  title: { color: colors.ink, fontFamily: type.display, fontSize: 24, fontWeight: "700" },
  description: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderRadius: 0, padding: 14, marginBottom: 13 },
  panelTitle: { color: colors.ink, fontSize: 16, fontWeight: "700", marginBottom: 12 },
  body: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  label: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 10, marginBottom: 6 },
  selectorLoading: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 9 },
  productSelector: { minHeight: 62, flexDirection: "row", alignItems: "center", gap: 11, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 11, paddingVertical: 9, backgroundColor: colors.canvas },
  selectorIcon: { width: 38, height: 38, borderRadius: 11, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  selectorTextWrap: { flex: 1 },
  selectorName: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  selectorMeta: { color: colors.muted, fontSize: 10, marginTop: 4 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.48)", justifyContent: "center", padding: 20 },
  pickerPanel: { maxHeight: "78%", backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, borderWidth: 1, borderColor: colors.line },
  pickerHeader: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
  pickerTitle: { color: colors.ink, fontSize: 18, fontWeight: "800" },
  pickerSubtitle: { color: colors.muted, fontSize: 11, marginTop: 3 },
  closePicker: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.canvas, alignItems: "center", justifyContent: "center" },
  pickerList: { flexGrow: 0 },
  pickerOption: { flexDirection: "row", alignItems: "center", gap: 10, padding: 13, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, marginTop: 7, backgroundColor: colors.canvas },
  pickerOptionActive: { backgroundColor: colors.green, borderColor: colors.green },
  pickerProductName: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  pickerProductNameActive: { color: "#fff" },
  pickerProductMeta: { color: colors.muted, fontSize: 10, marginTop: 4 },
  pickerProductStatus: { color: colors.muted, fontSize: 9, fontWeight: "700", marginTop: 5 },
  input: { minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: 0, paddingHorizontal: 13, color: colors.ink, fontSize: 15, backgroundColor: "#FFFDF7" },
  helper: { color: colors.muted, fontSize: 10, lineHeight: 16, marginTop: 8 },
  primaryButton: { minHeight: 47, borderRadius: 0, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", marginTop: 14 },
  primaryText: { color: "#fff", fontWeight: "700", fontSize: 13 },
  disabled: { opacity: .5 },
  notice: { padding: 12, borderRadius: radius.md, backgroundColor: colors.amberSoft, marginBottom: 12 },
  error: { color: colors.danger, fontSize: 12, lineHeight: 18 },
  resultHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  status: { fontSize: 10, fontWeight: "800", paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.pill },
  verified: { color: colors.green, backgroundColor: colors.greenSoft },
  calculated: { color: colors.muted, backgroundColor: colors.canvas },
  resultLabel: { color: colors.muted, fontSize: 10, marginTop: 12 },
  barcode: { color: colors.ink, fontSize: 25, fontWeight: "800", letterSpacing: 1, marginVertical: 8 },
  resultRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderTopColor: colors.line, paddingVertical: 9 },
  resultValue: { color: colors.ink, fontSize: 14, fontWeight: "700" },
  copyButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, minHeight: 42, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, marginTop: 10 },
  copyText: { color: colors.green, fontSize: 12, fontWeight: "700" }
});
