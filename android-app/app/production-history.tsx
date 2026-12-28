import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";
import { useAuth } from "../providers/auth-provider";
import {useAppearance,screenStyles} from "../providers/appearance";
import { AlhelliSeal } from "../components/AlhelliSeal";

type Paper = {
  id: string;
  production_date: string;
  plant: string;
  staff_name: string;
  paper_reference: string;
  issue_weight_grams: number;
  minced_weight_grams: number;
  boneless_weight_grams: number;
  wastage_weight_grams: number;
  finished_value_fils: number;
  label_count: number;
  label_details: Array<{ recipe?: {mode?: string}; barcode: string; product_code?: string; product_name: string; weight_grams: number; source: string; sheet_column?: number | null; sheet_row?: number | null }>;
  created_at: string;
};

const kg = (grams: number) => (grams / 1000).toFixed(3);
const money = (fils: number) => (fils / 1000).toFixed(3) + " BD";

export default function ProductionHistoryScreen() {
  const {mode,colors,pulse}=useAppearance();
  const styles=getStyles(mode);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [papers, setPapers] = useState<Paper[]>([]);
  const [search,setSearch]=useState("");
  const term=pulse ? search.trim().toLowerCase() : "";
  const results=papers.filter(p=>expanded ? p.id===expanded : !term ||
    [p.production_date,p.plant,p.staff_name,p.paper_reference].join(" ").toLowerCase().includes(term) ||
    p.label_details?.some(l=>[l.product_code,l.product_name,l.barcode].join(" ").toLowerCase().includes(term)));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (refresh = false) => {
    if (!supabase || !user) {
      setPapers([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (refresh) setRefreshing(true); else setLoading(true);
    setError("");
    try {
      const { data, error } = await supabase
        .from("meat_production_papers")
        .select("id,production_date,plant,staff_name,paper_reference,issue_weight_grams,minced_weight_grams,boneless_weight_grams,wastage_weight_grams,finished_value_fils,label_count,label_details,created_at")
        .order("production_date", { ascending: false })
        .limit(100);
      if (error) throw error;
      setPapers((data ?? []) as Paper[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load production history.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  async function deletePaper(paper: Paper) {
    if (!supabase || !user?.id) return;
    const db = supabase;
    const ownerId = user.id;
    Alert.alert("Delete production paper?", "This permanently deletes this saved paper and its stored label details.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        const { error } = await db.from("meat_production_papers").delete().eq("id", paper.id).eq("owner_id", ownerId);
        if (error) { setError(error.message); return; }
        setPapers(current => current.filter(item => item.id !== paper.id));
        if (expanded === paper.id) setExpanded(null);
      }}
    ]);
  }

  useEffect(() => { void load(); }, [load]);

  return (
    <ScrollView style={[styles.page, { marginTop: insets.top }]} contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor={colors.green} />}>
      <Pressable style={styles.back} onPress={() => router.back()}><Ionicons name="arrow-back" size={17} color={colors.brand}/><Text style={styles.backText}>Back</Text></Pressable>
      <View style={styles.masthead}><AlhelliSeal/><View style={{flex:1}}><Text style={styles.eyebrow}>ALHELLI  /  ARCHIVE</Text><Text style={styles.title}>Saved papers</Text></View></View>
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.green} /><Text style={styles.muted}>Loading papers…</Text></View> : null}
      {!!error && <View style={styles.error}><Text style={styles.errorText}>{error}</Text><Pressable onPress={() => void load()}><Text style={styles.retry}>Try again</Text></Pressable></View>}
      {!loading && !error && papers.length === 0 && <View style={styles.empty}><Ionicons name="document-text-outline" size={34} color={colors.muted} /><Text style={styles.emptyTitle}>No saved production papers</Text></View>}
      {pulse && !expanded && !!papers.length && <>
        <View style={{flexDirection:"row",gap:10,alignItems:"center",backgroundColor:colors.surface,paddingHorizontal:14,borderRadius:16,marginVertical:12}}>
          <Ionicons name="search" size={20} color={colors.muted}/>
          <TextInput value={search} onChangeText={setSearch} style={{flex:1,minHeight:50,color:colors.ink}} accessibilityLabel="Search saved papers" placeholder="Product, PLU, date or reference" placeholderTextColor={colors.muted}/>
          {!!search && <Pressable accessibilityLabel="Clear search" hitSlop={10} onPress={()=>setSearch("")}><Ionicons name="close-circle" size={20} color={colors.muted}/></Pressable>}
        </View>
        {!results.length && <Text style={styles.muted}>No matching papers</Text>}
      </>}
      {results.map(paper => {
        const open = expanded === paper.id;
        const labels = paper.label_details ?? [];
        const bundling = labels[0]?.recipe?.mode === "grn-only";
        const outputTotals = new Map<string, { name: string; grams: number }>();
        for (const label of labels) {
          if (label.source === "bone") continue;
          const key = label.product_code || label.product_name;
          const current = outputTotals.get(key) || { name: label.product_name, grams: 0 };
          current.grams += Number(label.weight_grams || 0);
          outputTotals.set(key, current);
        }
        const finishedGrams = labels.length
          ? [...outputTotals.values()].reduce((sum, item) => sum + item.grams, 0)
          : paper.minced_weight_grams + paper.boneless_weight_grams;
        return <View key={paper.id} style={styles.card}>
          <Pressable style={styles.cardHeader} onPress={() => setExpanded(pulse && open ? null : paper.id)}>
            <View style={styles.dateIcon}><Ionicons name="calendar-outline" size={19} color={colors.green} /></View>
            <View style={styles.cardTitleArea}><Text style={styles.date}>{paper.production_date}</Text><Text style={styles.plant}>{paper.plant}</Text>{bundling && <Text style={styles.reference}>Recipe GRN (Bundling) · {labels.length} labels</Text>}{paper.paper_reference ? <Text style={styles.reference}>Ref: {paper.paper_reference}</Text> : null}</View>
            <View style={styles.cardControls}><Pressable onPress={() => deletePaper(paper)} hitSlop={10} accessibilityLabel="Delete production paper"><Ionicons name="trash-outline" size={18} color={colors.danger} /></Pressable><Ionicons name={open ? "chevron-up" : "chevron-down"} size={19} color={colors.muted} /></View>
          </Pressable>
          <View style={styles.stats}>
            {!bundling && <View style={styles.stat}><Text style={styles.statLabel}>Input</Text><Text style={styles.statValue}>{kg(paper.issue_weight_grams)} kg</Text></View>}
            <View style={styles.stat}><Text style={styles.statLabel}>Finished</Text><Text style={styles.statValue}>{kg(finishedGrams)} kg</Text></View>
            {!bundling && <View style={styles.stat}><Text style={styles.statLabel}>Wastage</Text><Text style={styles.statValue}>{kg(paper.wastage_weight_grams)} kg</Text></View>}
          </View>
          <View style={styles.valueRow}><Text style={styles.valueLabel}>Finished value</Text><Text style={styles.value}>{money(paper.finished_value_fils)}</Text></View>
          {open && <View style={styles.details}>
            <Pressable onPress={() => setExpanded(null)} style={styles.detailBack}><Ionicons name="arrow-back" size={16} color={colors.brand}/><Text style={styles.detailBackText}>Back to production archive</Text></Pressable>
            <Text style={styles.detailHeading}>Paper details</Text>
            <Text style={styles.detailLine}>Staff: {paper.staff_name || "Not specified"}</Text>
            <Text style={styles.detailLine}>Labels: {paper.label_count}</Text>
            <Text style={styles.detailHeading}>Finished products</Text>
            {[...outputTotals.values()].map((output, index) => <Text style={styles.detailLine} key={index}>{output.name}: {kg(output.grams)} kg</Text>)}
            <Text style={styles.detailHeading}>Labels ({labels.length})</Text>
            {labels.map((label, index) => <View style={styles.label} key={index}>
              <Text style={styles.labelName}>{label.product_name}</Text>
              <Text style={styles.labelMeta}>{label.barcode} · {kg(label.weight_grams)} kg · {label.source === "bone" ? "Input product" : "Output product"}{label.sheet_column ? " · Column " + label.sheet_column + (label.sheet_row ? ", row " + label.sheet_row : "") : ""}</Text>
            </View>)}
          </View>}
        </View>;
      })}
    </ScrollView>
  );
}
const getStyles=screenStyles(({colors,spacing,radius,type,pulse})=>StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas }, content: { padding: spacing.lg, paddingTop: 20, paddingBottom: 40 },
  masthead: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 12, ...(pulse ? {borderBottomWidth:0,paddingBottom:16} as const : {}) },
  back: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 16 }, backText: { color: colors.brand, fontSize: 11, fontWeight: "900", letterSpacing: 1 },
  eyebrow: { color: colors.brand, fontSize: 11, fontWeight: "900", letterSpacing: 1.2, marginBottom: 3, ...(pulse ? {fontSize:11,letterSpacing:1.6} as const : {}) },
  title: { color: colors.ink, fontFamily: type.display, fontSize: 24, fontWeight: "700", ...(pulse ? {fontWeight:'800',letterSpacing:-0.7,fontSize:25,lineHeight:31} as const : {}) }, subtitle: { color: colors.muted, fontSize: 11, lineHeight: 18, marginTop: 0, marginBottom: 20 },
  loading: { alignItems: "center", gap: 10, padding: 35 }, muted: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: "center" },
  empty: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: 25, alignItems: "center", gap: 10 },
  emptyTitle: { color: colors.ink, fontSize: 15, fontWeight: "700" }, error: { padding: 15, backgroundColor: colors.surface, borderRadius: radius.md, gap: 8 }, errorText: { color: colors.danger }, retry: { color: colors.green, fontWeight: "700" },
  detailBack: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 10, marginBottom: 5 }, detailBackText: { color: colors.brand, fontSize: 11, fontWeight: "900" },
  card: { backgroundColor: colors.surface, borderRadius: 0, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderColor: colors.line, padding: 13, marginBottom: 10, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 10 }, cardControls: { flexDirection: "row", alignItems: "center", gap: 14 }, dateIcon: { width: 38, height: 38, backgroundColor: colors.greenSoft, borderRadius: 12, alignItems: "center", justifyContent: "center", ...(pulse ? {backgroundColor:colors.blueSoft,width:42,height:42,borderRadius:14,alignItems:'center',justifyContent:'center'} as const : {}) },
  cardTitleArea: { flex: 1 }, date: { color: colors.ink, fontSize: 15, fontWeight: "700" }, plant: { color: colors.muted, fontSize: 12, marginTop: 3 }, reference: { color: colors.muted, fontSize: 11, marginTop: 2 },
  stats: { flexDirection: "row", gap: 5, marginTop: 15 }, stat: { flex: 1, backgroundColor: colors.canvas, borderRadius: radius.md, padding: 9, ...(pulse ? {borderRadius:12} as const : {}) }, statLabel: { color: colors.muted, fontSize: 11 }, statValue: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 3 },
  valueRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line }, valueLabel: { color: colors.muted, fontSize: 12 }, value: { color: colors.green, fontSize: 15, fontWeight: "800" },
  details: { marginTop: 14, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 }, detailHeading: { color: colors.ink, fontWeight: "700", fontSize: 12, marginTop: 9, marginBottom: 6 }, detailLine: { color: colors.muted, fontSize: 12, marginBottom: 4 },
  label: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line }, labelName: { color: colors.ink, fontSize: 12, fontWeight: "600" }, labelMeta: { color: colors.muted, fontSize: 11, marginTop: 3 }
}));
