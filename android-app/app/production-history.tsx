import {backupPaper,deletedPapers,forgetPaper} from "../lib/local-batches";
import { masthead } from "../lib/paper-logo";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Modal, Image, useWindowDimensions, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";
import { useAuth } from "../providers/auth-provider";
import {useAppearance,screenStyles} from "../providers/appearance";
import { AlhelliSeal } from "../components/AlhelliSeal";

import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { buildBatchHtml, formPages, pageSize } from "../lib/production-paper";
import { savedForm, type SavedPaper as Paper } from "../lib/saved-paper";

const kg = (grams: number) => (grams / 1000).toFixed(3);
const money = (fils: number) => (fils / 1000).toFixed(3) + " BD";

export default function ProductionHistoryScreen(){
  const {user}=useAuth();
  return <Archive key={user?.id ?? "signed-out"}/>;
}

function Archive() {
  const {mode,colors,pulse}=useAppearance();
  const styles=getStyles(mode);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user } = useAuth();
  const [papers, setPapers] = useState<Paper[]>([]);
  const [trash,setTrash]=useState<Paper[]>([]);
  const [showTrash,setShowTrash]=useState(false);
  const [restoring,setRestoring]=useState(false);
  const [search,setSearch]=useState("");
  const [previewId,setPreviewId]=useState<string|null>(null);
  const [exporting,setExporting]=useState<string|null>(null);
  const preview=papers.find(p=>p.id===previewId);
  const term=pulse ? search.trim().toLowerCase() : "";
  const [kind,setKind]=useState<"All"|"Production"|"GRN">("All");
  const matching=papers.filter(p=>!term ||
    [p.production_date,p.plant,p.staff_name,p.paper_reference].join(" ").toLowerCase().includes(term) ||
    p.label_details?.some(l=>[l.product_code,l.product_name,l.barcode].join(" ").toLowerCase().includes(term)));
  const results=mode==="shift"&&kind!=="All"?matching.filter(p=>Boolean(savedForm(p).printable.recipe.issue)===(kind==="Production")):matching;
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (refresh = false) => {
    if (!supabase || !user) {
      setPapers([]);setTrash([]);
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
        .eq("owner_id",user.id)
        .order("production_date", { ascending: false })
        .limit(100);
      if (error) throw error;
      const active=(data ?? []) as Paper[];
      setPapers(active);
      const deleted=await deletedPapers(user.id);
      setTrash(deleted.filter(item=>!active.some(p=>p.id===item.id)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load production history.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  async function exportPaper(paper:Paper) {
    if(exporting) return;
    setExporting(paper.id);
    try {
      const {printable,details}=savedForm(paper);
      const html=buildBatchHtml([printable],details);
      if(await Sharing.isAvailableAsync()){
        const file=await Print.printToFileAsync({html,width:595,height:842,textZoom:100});
        await Sharing.shareAsync(file.uri,{mimeType:"application/pdf",dialogTitle:"Production paper · "+paper.production_date});
      } else {
        await Print.printAsync({html});
      }
    } catch(e) {
      Alert.alert("PDF export failed",e instanceof Error ? e.message : "Please try again.");
    } finally { setExporting(null); }
  }

  function exportButton(paper:Paper) {
    return <Pressable accessibilityRole="button" disabled={!!exporting} onPress={()=>void exportPaper(paper)}
      style={[styles.action,{backgroundColor:colors.brand,opacity:exporting?0.65:1}]}>
      {exporting===paper.id ? <ActivityIndicator color="#fff"/> : <Ionicons name="share-outline" size={18} color="#fff"/>}
      <Text style={{color:"#fff",fontWeight:"700"}}>Export PDF</Text>
    </Pressable>;
  }

  async function restorePaper(paper:Paper){
    if(!user || !supabase || restoring) return;
    setRestoring(true);
    try{
      const {error}=await supabase.from("meat_production_papers").insert({...paper,owner_id:user.id});
      if(error){Alert.alert("Could not restore",error.message);return;}
      setPapers(current=>[paper,...current]);
      setTrash(current=>current.filter(item=>item.id!==paper.id));
      await forgetPaper(user.id,paper.id);
    }catch{Alert.alert("Check saved papers","Refresh before trying again.");}
    finally{setRestoring(false);}
  }

  async function deletePaper(paper: Paper) {
    if (!supabase || !user?.id) return;
    const db = supabase;
    const ownerId = user.id;
    Alert.alert("Delete production paper?", "A recovery copy will stay on this device for 30 days.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        try{await backupPaper(ownerId,paper);}catch{Alert.alert("Could not create a recovery copy","Paper kept.");return;}
        const { error } = await db.from("meat_production_papers").delete().eq("id", paper.id).eq("owner_id", ownerId).select("id").single();
        if (error) { setError(error.message); return; }
        setTrash(current=>[paper,...current.filter(item=>item.id!==paper.id)]);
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
      {!!trash.length && <View style={styles.card}>
        <Pressable style={styles.cardHeader} onPress={()=>setShowTrash(v=>!v)}>
          <Ionicons name="trash-outline" size={18} color={colors.muted}/><Text style={[styles.date,{flex:1}]}>Recently deleted ({trash.length})</Text>
          <Ionicons name={showTrash?"chevron-up":"chevron-down"} size={18} color={colors.muted}/>
        </Pressable>
        {showTrash && trash.map(item=><View key={item.id} style={styles.valueRow}>
          <Text style={[styles.detailLine,{flex:1}]}>{item.production_date} · {item.label_count} labels · {money(item.finished_value_fils)}</Text>
          <Pressable disabled={restoring} style={{padding:10}} onPress={()=>void restorePaper(item)}><Text style={styles.retry}>Restore</Text></Pressable>
        </View>)}
      </View>}
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.green} /><Text style={styles.muted}>Loading papers…</Text></View> : null}
      {!!error && <View style={styles.error}><Text style={styles.errorText}>{error}</Text><Pressable onPress={() => void load()}><Text style={styles.retry}>Try again</Text></Pressable></View>}
      {!loading && !error && papers.length === 0 && <View style={styles.empty}><Ionicons name="document-text-outline" size={34} color={colors.muted} /><Text style={styles.emptyTitle}>No saved production papers</Text></View>}
      {mode==="shift"&&!!papers.length&&<View style={{backgroundColor:colors.ink,padding:15,borderRadius:20,gap:14}}>
        <Text style={{color:"white",fontSize:18,fontWeight:"800"}}>{results.length} papers · {results.reduce((n,p)=>n+(p.label_count??0),0)} labels</Text>
        <View style={{flexDirection:"row",gap:6}}>
        {(["All","Production","GRN"] as const).map(k=><Pressable key={k} onPress={()=>setKind(k)} style={{flex:k==="Production"?1.6:1,backgroundColor:kind===k?"#D5FC73":"#293657",borderRadius:12,paddingVertical:12}}>
          <Text style={{color:kind===k?colors.ink:"white",fontWeight:"800",textAlign:"center",fontSize:13}}>{k}</Text>
        </Pressable>)}
        </View>
      </View>}
      {pulse && !!papers.length && <>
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
        const {products,finishedGrams,printable}=savedForm(paper);
        const bundling=!printable.recipe.issue;
        return <View key={paper.id} style={styles.card}>
          {mode==="shift"&&<Text style={{fontWeight:"900",color:colors.brand,fontSize:12,marginBottom:10}}>{bundling?"GRN":printable.recipe.issue?.name} · {labels.length} labels</Text>}
          <Pressable style={styles.cardHeader} accessibilityRole="button" accessibilityState={{expanded:open}} onPress={() => setExpanded(open ? null : paper.id)}>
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
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" style={[styles.action,{backgroundColor:colors.blueSoft}]} onPress={()=>setPreviewId(paper.id)}>
              <Ionicons name="document-text-outline" size={18} color={colors.brand}/>
              <Text style={{color:colors.brand,fontWeight:"700"}}>View paper</Text>
            </Pressable>
            {exportButton(paper)}
          </View>
          {open && <View style={styles.details}>
            <Text style={styles.detailHeading}>Paper details</Text>
            <Text style={styles.detailLine}>Staff: {paper.staff_name || "Not specified"}</Text>
            <Text style={styles.detailLine}>Labels: {paper.label_count}</Text>
            <Text style={styles.detailHeading}>Finished products</Text>
            {products.map((output, index) => <Text style={styles.detailLine} key={index}>{output.name}: {kg(output.grams)} kg</Text>)}
            <Text style={styles.detailHeading}>Labels ({labels.length})</Text>
            {labels.map((label, index) => <View style={styles.label} key={index}>
              <Text style={styles.labelName}>{label.product_name}</Text>
              <Text style={styles.labelMeta}>{label.barcode || "Manual PLU "+label.product_code} · {kg(label.weight_grams)} kg · {label.source === "bone" ? "Input product" : "Output product"}{label.sheet_column ? " · Column " + label.sheet_column + (label.sheet_row ? ", row " + label.sheet_row : "") : ""}</Text>
            </View>)}
          </View>}
        </View>;
      })}
      {preview && <Modal visible animationType="slide" onRequestClose={()=>setPreviewId(null)}>
        <View style={[styles.page,{paddingTop:insets.top,paddingBottom:insets.bottom}]}>
          <View style={[styles.cardHeader,{paddingHorizontal:16}]}>
            <Text style={[styles.date,{flex:1}]}>Production paper</Text>
            <Pressable style={{padding:12}} accessibilityLabel="Close preview" accessibilityRole="button" onPress={()=>setPreviewId(null)}>
              <Ionicons name="close" size={24} color={colors.ink}/>
            </Pressable>
          </View>
          <PaperPreview key={preview.id} paper={preview}/>
          <View style={{flexDirection:"row",padding:12}}>{exportButton(preview)}</View>
        </View>
      </Modal>}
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
  actions:{flexDirection:"row",flexWrap:"wrap",gap:8,marginTop:14},
  action:{flexGrow:1,flexBasis:125,minHeight:46,alignItems:"center",justifyContent:"center",flexDirection:"row",gap:6,borderRadius:radius.md},
  card: { backgroundColor: colors.surface, borderRadius: 0, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderColor: colors.line, padding: 13, marginBottom: 10, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 10 }, cardControls: { flexDirection: "row", alignItems: "center", gap: 14 }, dateIcon: { width: 38, height: 38, backgroundColor: colors.greenSoft, borderRadius: 12, alignItems: "center", justifyContent: "center", ...(pulse ? {backgroundColor:colors.blueSoft,width:42,height:42,borderRadius:14,alignItems:'center',justifyContent:'center'} as const : {}) },
  cardTitleArea: { flex: 1 }, date: { color: colors.ink, fontSize: 15, fontWeight: "700" }, plant: { color: colors.muted, fontSize: 12, marginTop: 3 }, reference: { color: colors.muted, fontSize: 11, marginTop: 2 },
  stats: { flexDirection: "row", gap: 5, marginTop: 15 }, stat: { flex: 1, backgroundColor: colors.canvas, borderRadius: radius.md, padding: 9, ...(pulse ? {borderRadius:12} as const : {}) }, statLabel: { color: colors.muted, fontSize: 11 }, statValue: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 3 },
  valueRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.line }, valueLabel: { color: colors.muted, fontSize: 12 }, value: { color: colors.green, fontSize: 15, fontWeight: "800" },
  details: { marginTop: 14, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 12 }, detailHeading: { color: colors.ink, fontWeight: "700", fontSize: 12, marginTop: 9, marginBottom: 6 }, detailLine: { color: colors.muted, fontSize: 12, marginBottom: 4 },
  label: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line }, labelName: { color: colors.ink, fontSize: 12, fontWeight: "600" }, labelMeta: { color: colors.muted, fontSize: 11, marginTop: 3 }
}));

function PaperPreview({paper}:{paper:Paper}) {
  const {width}=useWindowDimensions();
  const [zoom,setZoom]=useState(false);
  const {printable,details}=savedForm(paper);
  const pages=formPages(printable,details);
  const scale=(width-20)/pageSize.width*(zoom?2:1);
  const w=pageSize.width*scale,h=pageSize.height*scale;
  return <ScrollView style={{flex:1}} contentContainerStyle={{paddingVertical:8}}>
    <ScrollView horizontal nestedScrollEnabled scrollEnabled={zoom} key={String(zoom)}
      contentContainerStyle={{paddingHorizontal:10}}>
      <View style={{gap:12}}>
        {pages.map(({logo,rules,cells},index)=>
          <Pressable key={index} accessibilityRole="button" accessibilityLabel={zoom?"Fit page":"Zoom page"}
            onPress={()=>setZoom(!zoom)} style={{width:w,height:h,overflow:"hidden",backgroundColor:"#fff"}}>
            <View pointerEvents="none" style={{position:"absolute",width:pageSize.width,height:pageSize.height,
              left:(w-pageSize.width)/2,top:(h-pageSize.height)/2,transform:[{scale}]}}>
              <Image accessibilityLabel="AlHelli الحلي" source={{uri:masthead}} resizeMode="stretch"
                style={{position:"absolute",left:logo.x,top:logo.y,width:logo.w,height:logo.h}}/>
              {rules.map((r,i)=><View key={"r"+i} style={{position:"absolute",left:r.x,top:r.y,
                width:r.w,height:r.h,backgroundColor:"#000"}}/>)}
              {cells.map((c,i)=><Text key={"c"+i} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit
                style={{position:"absolute",left:c.x,top:c.y,width:c.w,height:c.h,paddingHorizontal:5,
                  textAlign:c.left?"left":"center",textAlignVertical:"center",includeFontPadding:false,
                  fontSize:c.size,fontWeight:c.bold?"700":"400",color:"#000",
                  textDecorationLine:c.underline?"underline":"none"}}>{c.text}</Text>)}
            </View>
          </Pressable>)}
      </View>
    </ScrollView>
  </ScrollView>;
}
