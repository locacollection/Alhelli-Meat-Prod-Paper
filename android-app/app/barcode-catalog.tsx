import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../providers/auth-provider";
import { supabase } from "../lib/supabase";
import { colors, radius, spacing } from "../theme";

type Product = { item_code: string; product_name: string };
type CatalogResult = {
  ean13: string;
  weight_grams: number;
  total_price_fils: number;
  label_verified: boolean;
  item_code: string;
};

const money = (fils: number) => (Number(fils) / 1000).toFixed(3) + " BD";
const kg = (grams: number) => (Number(grams) / 1000).toFixed(3) + " kg";

export default function BarcodeCatalogScreen() {
  const { session } = useAuth();
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCode, setSelectedCode] = useState("");
  const [weight, setWeight] = useState("1.000");
  const [loading, setLoading] = useState(true);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<CatalogResult | null>(null);

  const loadProducts = useCallback(async () => {
    if (!supabase || !session?.user) { setProducts([]); setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const { data, error: queryError } = await supabase
        .from("meat_barcode_products")
        .select("item_code,product_name")
        .order("item_code");
      if (queryError) throw queryError;
      const rows = (data ?? []) as Product[];
      setProducts(rows);
      setSelectedCode(current => rows.some(row => row.item_code === current) ? current : rows[0]?.item_code ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load barcode products.");
    } finally { setLoading(false); }
  }, [session?.user?.id]);

  useEffect(() => { void loadProducts(); }, [loadProducts]);

  async function findBarcode() {
    if (!supabase || !selectedCode || searching) return;
    setResult(null); setError("");
    const raw = weight.trim().replace(",", ".");
    if (!/^\d{1,2}(?:\.\d{1,3})?$/.test(raw)) { setError("Enter a weight in kilograms, for example 1.250."); return; }
    const grams = Math.round(Number(raw) * 1000);
    if (!Number.isSafeInteger(grams) || grams < 5 || grams > 10000 || grams % 5 !== 0) {
      setError("Weight must be 0.005 to 10.000 kg in 5-gram steps.");
      return;
    }
    setSearching(true);
    try {
      const { data, error: queryError } = await supabase
        .from("meat_barcode_catalog")
        .select("ean13,weight_grams,total_price_fils,label_verified,item_code")
        .eq("item_code", selectedCode)
        .eq("weight_grams", grams)
        .maybeSingle();
      if (queryError) throw queryError;
      if (!data) throw new Error("No barcode record found for this product and weight.");
      setResult(data as CatalogResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Barcode lookup failed.");
    } finally { setSearching(false); }
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={styles.eyebrow}>ALHELLI • DEPARTMENT TOOLS</Text>
      <View style={styles.heading}>
        <View style={styles.icon}><Ionicons name="barcode-outline" size={24} color={colors.green} /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Barcode Catalog</Text>
          <Text style={styles.description}>Find a saved EAN-13 barcode by product and exact weight.</Text>
        </View>
        <Pressable onPress={() => void loadProducts()} disabled={loading} hitSlop={10}>
          {loading ? <ActivityIndicator color={colors.green} /> : <Ionicons name="refresh" size={20} color={colors.green} />}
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
          {loading ? <ActivityIndicator color={colors.green} /> : products.length ? (
            <View style={styles.productList}>
              {products.map(product => (
                <Pressable key={product.item_code} onPress={() => { setSelectedCode(product.item_code); setResult(null); }}
                  style={[styles.productOption, selectedCode === product.item_code && styles.productSelected]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.productCode, selectedCode === product.item_code && styles.selectedText]}>{product.item_code}</Text>
                    <Text style={[styles.productName, selectedCode === product.item_code && styles.selectedText]}>{product.product_name}</Text>
                  </View>
                  {selectedCode === product.item_code && <Ionicons name="checkmark-circle" size={19} color="#fff" />}
                </Pressable>
              ))}
            </View>
          ) : <Text style={styles.body}>No products are available in the barcode catalog.</Text>}
          <Text style={styles.label}>Weight (kg)</Text>
          <TextInput value={weight} onChangeText={value => { setWeight(value); setResult(null); }} keyboardType="decimal-pad" style={styles.input} placeholder="1.000" placeholderTextColor={colors.muted} />
          <Text style={styles.helper}>0.005 kg to 10.000 kg, in 0.005 kg increments.</Text>
          <Pressable onPress={() => void findBarcode()} disabled={!selectedCode || searching || loading} style={[styles.primaryButton, (!selectedCode || searching || loading) && styles.disabled]}>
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
          <Pressable onPress={() => void import("expo-clipboard").then(module => module.setStringAsync(result.ean13)).catch(() => setError("Clipboard is unavailable on this build."))} style={styles.copyButton}>
            <Ionicons name="copy-outline" size={17} color={colors.green} /><Text style={styles.copyText}>Copy barcode</Text>
          </Pressable>
          <Text style={styles.helper}>Check the physical label and current item price. A catalog match does not guarantee checkout acceptance.</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, paddingTop: 56, paddingBottom: 40 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: "800", letterSpacing: 1.4, marginBottom: 20 },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 22 },
  icon: { width: 48, height: 48, borderRadius: 15, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center" },
  title: { color: colors.ink, fontSize: 24, fontWeight: "700" },
  description: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 16, marginBottom: 14 },
  panelTitle: { color: colors.ink, fontSize: 16, fontWeight: "700", marginBottom: 12 },
  body: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  label: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 10, marginBottom: 6 },
  productList: { gap: 7, maxHeight: 260 },
  productOption: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: 11, backgroundColor: colors.canvas },
  productSelected: { backgroundColor: colors.green, borderColor: colors.green },
  productCode: { color: colors.ink, fontSize: 11, fontWeight: "800" },
  productName: { color: colors.muted, fontSize: 12, marginTop: 2 },
  selectedText: { color: "#fff" },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 13, color: colors.ink, fontSize: 15, backgroundColor: "#fff" },
  helper: { color: colors.muted, fontSize: 10, lineHeight: 16, marginTop: 8 },
  primaryButton: { minHeight: 47, borderRadius: radius.md, backgroundColor: colors.green, alignItems: "center", justifyContent: "center", marginTop: 14 },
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
