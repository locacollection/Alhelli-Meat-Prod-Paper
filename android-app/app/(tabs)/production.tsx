import {withTraining,trainingProfiles,type TrainingSample} from "../../lib/batch-learning";
import {syncSamples} from "../../lib/sample-sync";
import {recordScan,recordCorrection} from "../../lib/scan-history";
import {scanTask} from "../../lib/scan-queue";
import {ZoomSurface} from "../../components/ZoomSurface";
import {sheetMarkerLayout} from "../../lib/sheet-marker-layout";
import {GuidedCamera} from "../../components/GuidedCamera";
import {counters,sheetSummary,sheetRows,recoveredPosition,insertSheetEntry,restoreSheetOrder} from "../../lib/sheet-summary";
import {applySuggestion,recoverSticker,type Suggestion} from "../../lib/smart-scan";
import {saveDraft,readDraft,listDrafts,deleteDraft,photoKey,type DraftInfo} from "../../lib/local-batches";
import {adjustSuggestionRow,auditBatch} from "../../lib/batch-audit";
import type {SavedPaper} from "../../lib/saved-paper";
import { scanEntry, inspectRead, scanColors, type ScanMark } from "../../lib/scan-status";
import { IssuePanel, ReviewCard } from "../../components/ProductionReview";
import { QuickReviewQueue } from "../../components/QuickReviewQueue";
import { pendingBatch,reopenReviewLabel,reviewPriceKey,type ReviewItem } from "../../lib/quick-review";
import { reviewTab, numberLabels } from "../../lib/review-display";
import {workflow,recipeMatches} from "../../lib/appearance-flow";
import { SafeAreaProvider,SafeAreaView,useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, Animated, Image, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View
} from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { SheetEditor } from "../../components/SheetEditor";
import { readStickerDetail, retryAt, scanAndCropSheetLabels, type SheetBarcodeBounds, type SheetScanMetrics, type SheetScanProgress } from "../../lib/barcode-sheet";
import { useFocusEffect, useRouter } from "expo-router";

import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Ionicons } from "@expo/vector-icons";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../providers/auth-provider";
import {
  editRecipe, decodeBarcode, formatKg, formatMoney, stickerText, verifiedReading, inferManualValues, inferOutputValues, verifyProductionLabel,
  type LabelEntry, type ProductionPriceVersion, type ProductionRecipe, type RecipeProduct
} from "../../lib/production-core";
import {useAppearance,screenStyles} from "../../providers/appearance";
import { AlhelliSeal } from "../../components/AlhelliSeal";
import { groupPapers, indexRecipes, mixedRecipes, scanProducts, routeLabel } from "../../lib/production-batch";
import { buildBatchHtml, buildProductionPaperPayload, type ProductionPaperDetails } from "../../lib/production-paper";
import { mixedGrn, grnProfiles, grnBundling, preferredRecipeProfiles, cleanRecipeProductName, isProductionProfile, recipePriceVersions, resolveRecipeProfiles, type RecipeProfile } from "../../lib/recipe-profiles";

type ProfileRow = RecipeProfile;
type RecipeRow = {
  id: string; name: string; issue_profile_id: string; output_profile_ids: string[] | null;
};
function SheetClock({start}:{start:number}) {
  const [now,setNow]=useState(start);
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),200);
    return ()=>clearInterval(timer);
  },[start]);
  return <Text style={{color:"#89efd3",fontVariant:["tabular-nums"],fontWeight:"700",fontSize:13}}>Scanning · {(Math.max(0,now-start)/1000).toFixed(1)}s</Text>;
}

type SheetScanStage = {
  sheetId:string; fingerprint?:string; stickerCheckFailed?:boolean;
  start:number;
  tile:number;
  retry?:string;
  elapsed?:string;
  metrics?:SheetScanMetrics;
  checked:number;
  uri: string;
  width: number;
  height: number;
  photoNumber: number;
  photoTotal: number;
  detections: Array<ScanMark & { barcode: string; bounds: SheetBarcodeBounds;column:number;row:number;dismissed?:boolean }>;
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

export default function ProductionScreen(){
  const {session}=useAuth();
  return <BatchWorkspace key={session?.user.id ?? "signed-out"}/>;
}

function BatchWorkspace() {
  const {mode,colors,pulse}=useAppearance();
  const styles=getStyles(mode);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { configured, session } = useAuth();
  const [permission, requestPermission] = useCameraPermissions();
  const [loading, setLoading] = useState(false);
  const recipeLoadRequest = useRef(0);
  const [recipes, setRecipes] = useState<ProductionRecipe[]>([]);
  const [reviewNotes, setReviewNotes] = useState<string[]>([]);
  const [ratesOpen, setRatesOpen] = useState(false);
  const shift=mode==="shift";
  const [grnOpen, setGrnOpen] = useState(false);
  const [grnSearch, setGrnSearch] = useState("");
  const [grnCodes, setGrnCodes] = useState<string[]>([]);
  const [catalog, setCatalog] = useState<ProfileRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const [selectedId, setSelectedId] = useState("");
  const [screen, setProductionStep] = useState<"home" | "recipe" | "work">("home");
  const productionStep = pulse && screen==="home" ? "recipe" : screen;
  const steps=useMemo(()=>workflow(pulse),[pulse]);
  const [recipeQuery,setRecipeQuery]=useState("");
  const filteredRecipes=useMemo(()=>pulse && recipeQuery.trim() ? recipes.filter(recipe=>recipeMatches(recipe,recipeQuery)) : recipes,[pulse,recipes,recipeQuery]);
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
  const [guided,setGuided]=useState(false);
  const [liveStage,setLiveStage]=useState<SheetScanStage|null>(null);
  const watching=useRef(false);
  const queueRunning=useRef(false);
  const completedCount=useRef(0);
  const stopScan = useRef(false);
  useEffect(()=>()=>{stopScan.current=true;watching.current=false;},[]);
  const [stopping,setStopping]=useState(false);
  const [rawStage, setScanStage] = useState<SheetScanStage | null>(null);
  const [retrying,setRetrying]=useState(false);
  const retryLock=useRef(false);
  const [reports,setReports]=useState<SheetScanStage[]>([]);
  const [sheetImage,setSheetImage]=useState({uri:"",failed:false});
  const [scanImageLayout, setScanImageLayout] = useState({ width: 0, height: 0 });
  const [photoEditorAssets, setPhotoEditorAssets] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [barcode, setBarcode] = useState("");
  const [weight, setWeight] = useState("");
  const [unit, setUnit] = useState("");
  const [printed, setPrinted] = useState("");
  const [batchId, setBatchId] = useState("Input batch 1");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [emptySheets,setEmptySheets]=useState<{id:string;number:number}[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [allEntries, setEntries] = useState<LabelEntry[]>([]);
  const [reviewMode,setReviewMode]=useState<"quick"|"list">("quick");
  const [recentRates,setRecentRates]=useState<Record<string,string>>({});
  const [lastConfirmed,setLastConfirmed]=useState<{draft:string;id:string;barcode:string}|null>(null);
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
  const [routes,setRoutes]=useState<Record<string,string>>({});
  const automatic = !selectedIds.length && !grnCodes.length;
  const grn = useMemo(() => automatic ? mixedGrn(catalog) : grnBundling(catalog,grnCodes), [catalog, grnCodes, automatic]);
  const selectedRecipes = useMemo(() => recipes.filter(r => selectedIds.includes(r.id)), [recipes, selectedIds]);
  const chosen = useMemo(() => (automatic ? mixedRecipes(recipes,grn) : grn ? [...selectedRecipes, grn] : selectedRecipes).map(r=>withTraining(r,catalog)), [automatic, recipes, grn, selectedRecipes,catalog]);
  const shared = useMemo(()=>automatic ? indexRecipes(chosen).conflicts : [],[automatic,chosen]);
  const { owners, conflicts } = useMemo(() => indexRecipes(chosen,automatic ? routes : {}), [chosen,automatic,routes]);
  const staleCodes = grnCodes.filter(code => !grnProducts.some(p => String(p.item_code) === code));
  const available = selectedRecipes.length === selectedIds.length && (!grnCodes.length || !!grn) && !conflicts.length;
  const query = grnSearch.trim().toLowerCase();
  const matches = useMemo(() => query ? grnProducts.filter(p => (p.item_code + " " + p.product_name).toLowerCase().includes(query)) : grnProducts, [grnProducts, query]);
  const groups = useMemo(() => groupPapers(chosen, allEntries), [chosen, allEntries]);
  const papers = groups.filter(group => group.entries.length);
  const owner=session?.user.id ?? "";
  const [learningNote,setLearningNote]=useState("");
  const currentOwner=useRef(owner);
  currentOwner.current=owner;
  const learn=useCallback((sample?:TrainingSample)=>{
    void syncSamples(owner,p=>{
      if(owner!==currentOwner.current)return;
      setCatalog(items=>items.map(item=>item.id===p.id?p:item));
      setLearningNote(p.item_code+" · "+formatMoney(p.unit_price_fils)+" BD/kg · "+
        (isProductionProfile(p)?"Verified · "+p.sample_count+" samples":p.sample_count+" / 4 samples"));
    },sample).catch(()=>{if(owner===currentOwner.current)setLearningNote("Sample sync incomplete · retry on next visit");});
  },[owner]);
  const [draftId,setDraftId]=useState("");
  const [drafts,setDrafts]=useState<DraftInfo[]>([]);
  const [localStatus,setLocalStatus]=useState("");
  const savingLock=useRef(false);
  const [removed,setRemoved]=useState<{entry:LabelEntry;index:number}|null>(null);
  const [archive,setArchive]=useState<Pick<SavedPaper,"production_date"|"label_details">[]>([]);
  const [auditStatus,setAuditStatus]=useState<"loading"|"ready"|"failed">("loading");
  const [accepted,setAccepted]=useState("");
  const [offline,setOffline]=useState<ProductionRecipe[]>([]);
  const saveVersion=useRef(0);
  const draft=useMemo(()=>({
    id:draftId,date:paperDate,plant:paperPlant,staff:paperStaff,reference:paperReference,
    selectedIds,selectedId,grnCodes,entries:allEntries,reports,emptySheets,excluded,nextId,workStage,
    routes,recipes:chosen
  }),[draftId,paperDate,paperPlant,paperStaff,paperReference,selectedIds,selectedId,grnCodes,
    allEntries,reports,emptySheets,excluded,nextId,workStage,chosen,routes]);

  useEffect(()=>{
    if(!owner) return;
    let active=true;
    listDrafts(owner).then(items=>{if(active)setDrafts(items);})
      .catch(()=>setLocalStatus("Could not load local drafts"));
    return ()=>{active=false;};
  },[owner]);

  useEffect(()=>{
    if(!owner || !draftId || screen!=="work" || savedPaperId || !loaded || !available) return;
    if(!draft.entries.length && !draft.reports.length && !draft.staff && !draft.reference && !drafts.some(d=>d.id===draftId)){
      setLocalStatus("Auto-save on");return;
    }
    const version=++saveVersion.current;
    setLocalStatus("Saving draft…");
    saveDraft(owner,draft).then(info=>{
      if(version!==saveVersion.current) return;
      setDrafts(current=>[info,...current.filter(d=>d.id!==info.id)]);
      setLocalStatus("Saved on device");
    }).catch(()=>{
      if(version===saveVersion.current) setLocalStatus("Draft save failed · check device storage");
    });
  },[owner,draftId,screen,draft,savedPaperId,loaded,available]);

  async function discard(id:string){
    if(!id) return;
    try{
      await deleteDraft(owner,id);
      setDrafts(current=>current.filter(d=>d.id!==id));
    }catch{Alert.alert("Could not remove local draft","Check the archive before saving it again.");}
  }
  async function resume(id:string){
    if(queueRunning.current || retryLock.current)return;
    try{
      const data=await readDraft<typeof draft>(owner,id);
      if(!data) throw Error();
      const sorted=restoreSheetOrder(data.reports,data.entries,data.excluded);
      setDraftId(id);setEntries(sorted.entries);setReports(sorted.reports);setNextId(data.nextId);
      setEmptySheets(data.emptySheets);setExcluded(sorted.excluded);
      setPaperDate(data.date);setPaperPlant(data.plant);setPaperStaff(data.staff);setPaperReference(data.reference);
      setRoutes(data.routes??{});setSelectedIds(data.selectedIds);setGrnCodes(data.grnCodes);setSelectedId(data.selectedId);
      setOffline(data.recipes);setRemoved(null);setAccepted("");setSavedPaperId(null);
      setLabelView(reviewTab(data.entries.filter(e=>e.recipeId===data.selectedId)));
      resetLabelFields();setMessage("");setWorkStage(data.workStage);setProductionStep("work");
    }catch{Alert.alert("Draft unavailable","Could not read this draft on the device.");}
  }
  useEffect(()=>{
    if(!owner || !supabase || screen!=="work" || !loaded) return;
    let active=true;
    setAuditStatus("loading");
    void Promise.resolve(supabase.from("meat_production_papers").select("production_date,label_details")
      .eq("owner_id",owner).order("created_at",{ascending:false}).limit(40))
      .then(({data,error})=>{
        if(!active) return;
        setArchive(error ? [] : data ?? []);
        setAuditStatus(error?"failed":"ready");
      }).catch(()=>{if(active)setAuditStatus("failed");});
    return ()=>{active=false;};
  },[owner,screen,loaded,draftId]);
  const visibleGroups=automatic && papers.length ? papers : groups;
  const active = available ? visibleGroups.find(group => group.recipe.id === selectedId) ?? (automatic ? visibleGroups[0] : undefined) : undefined;
  const selectedRecipe = active?.recipe;
  const entries = active?.entries ?? [];
  const totals = active?.totals;
  const [issueId,setIssueId]=useState("");
  const issueEntry=workStage==="summary" && issueId ? allEntries.find(e=>e.id===issueId):undefined;
  const issueSheet=issueEntry && reports.find(p=>p.sheetId===issueEntry.sheetId);
  useEffect(()=>{if(!issueEntry && issueId)setIssueId("");},[issueId,issueEntry]);
  const [priorityRow,setPriorityRow]=useState("");
  const [focusSheet,setFocusSheet]=useState("");
  const [expandedStatus,setExpandedStatus]=useState<typeof counters[number]|null>(null);
  const focusedReport=workStage==="review" && reports.find(p=>p.sheetId===focusSheet);
  const queueEntries=useMemo(()=>focusedReport ? sheetRows(allEntries,focusedReport.sheetId) : entries,
    [allEntries,focusedReport,entries]);
  const labelGroups=useMemo(()=>numberLabels(queueEntries),[queueEntries]);
  const recipeMap=useMemo(()=>new Map(chosen.map(r=>[r.id,r])),[chosen]);
  const visibleLabels=useMemo(()=>labelView==="review" && priorityRow ?
    [...labelGroups.review].sort((a,b)=>Number(b.entry.id===priorityRow)-Number(a.entry.id===priorityRow)) : labelGroups[labelView],
    [labelGroups,labelView,priorityRow]);
  const undoEntry=lastConfirmed?.draft===draftId && !savedPaperId
    ? allEntries.find(e=>e.id===lastConfirmed.id && e.barcode===lastConfirmed.barcode && e.confirmed) : undefined;
  // Quick Review is a single queue of unresolved labels, independent of list tabs.
  const quickSheet=focusedReport?focusedReport.sheetId:"";
  const quickItems=useMemo(()=>pendingBatch(allEntries,quickSheet,priorityRow),[allEntries,quickSheet,priorityRow]);
  const outsideCount=quickSheet?allEntries.filter(e=>!e.confirmed && e.sheetId!==quickSheet).length:0;
  function reviewRemaining(){
    setFocusSheet("");
    setPriorityRow("");
    setReviewMode("quick");
    setLabelView("review");
    setWorkStage("review");
  }
  const quickReviewOpen=!!session && productionStep==="work" && workStage==="review" && reviewMode==="quick" && !!selectedRecipe && !loading;
  const scanStage=useMemo(()=>{
    if(!rawStage) return null;
    const page=rawStage.elapsed ? reports.find(p=>p.sheetId===rawStage.sheetId) ?? rawStage : rawStage;
    return {...page,...sheetSummary(page.detections,page.sheetId,page.elapsed?allEntries:undefined)};
  },[rawStage,allEntries,reports]);
  const sheetMarkers=useMemo(()=>scanStage?sheetMarkerLayout(scanStage.detections,{width:scanStage.width,height:scanStage.height},scanImageLayout):[],
    [scanStage,scanImageLayout]);
  useEffect(()=>setExpandedStatus(null),[rawStage?.sheetId,rawStage?.elapsed]);
  useEffect(()=>{if(workStage!=="review"){setFocusSheet("");setPriorityRow("");}},[workStage]);
  useEffect(()=>{setLastConfirmed(null);},[draftId]);
  function reviewSheet(page:SheetScanStage){
    watching.current=false;
    const first=sheetRows(allEntries,page.sheetId).find(e=>!e.confirmed);
    if(first){
      setSelectedId(first.recipeId ?? selectedId);
      setPriorityRow(first.id);setFocusSheet(page.sheetId);setReviewMode("quick");
      setLabelView("review");
      setWorkStage("review");
      setMessage("");
      scroll.current?.scrollTo({y:0,animated:false});
    }
    setScanStage(null);
  }

  useEffect(() => {
    if (!entries.length) return;
    Animated.sequence([
      Animated.timing(totalsPulse, { toValue: 0.975, duration: 110, useNativeDriver: true }),
      Animated.spring(totalsPulse, { toValue: 1, speed: 18, bounciness: 5, useNativeDriver: true })
    ]).start();
  }, [entries, totalsPulse]);


  useEffect(() => {
    if (!scanStage || scanStage.elapsed || scanStage.total || scanImageLayout.height <= 0) {
      sheetLaserY.stopAnimation();
      sheetLaserY.setValue(0);
      return;
    }
    sheetLaserY.setValue(0);
    const sweep = Animated.loop(Animated.sequence([
      Animated.timing(sheetLaserY, {
        toValue: Math.max(0, scanImageLayout.height - 3),
        duration: 1200,
        isInteraction: false,
        useNativeDriver: true
      }),
      Animated.timing(sheetLaserY, { toValue: 0, duration: 0, isInteraction: false, useNativeDriver: true })
    ]));
    sweep.start();
    return () => sweep.stop();
  }, [scanStage?.photoNumber, scanStage?.uri, scanStage?.total, scanStage?.elapsed, scanImageLayout.height, sheetLaserY]);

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
      setEntries([]); setEmptySheets([]); setReports([]); setSavedPaperId(null); setRoutes({});setSelectedId(""); setSelectedIds([]); setGrnCodes([]); setExcluded([]);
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
        const resolved = resolveRecipeProfiles(row, profiles, trainingProfiles);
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
      learn();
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
  }, [session?.user?.id,learn]);

  useFocusEffect(useCallback(() => {
    if(!queueRunning.current) void loadRecipes();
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
        return { ...entry, confirmed: false, autoConfirmed: false, reviewReason: !verified.ok?verified.reason:"Active prices changed. Check the printed label and confirm it against the active price." };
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

  // A dismissed OCR suggestion was never a physical row. Only close that
  // gap, leaving real deleted stickers in place for pairing validation.
  function shiftSuggestion(entry:LabelEntry,undo:boolean){
    if(!entry.reviewReason?.startsWith("Possible missed") || !entry.sheetRow) return;
    const row=entry.sheetRow;
    const shift=(n:number)=>adjustSuggestionRow(n,row,undo);
    setEntries(current=>current.map(e=>e.sheetId===entry.sheetId && e.sheetColumn===entry.sheetColumn && e.sheetRow
      ? {...e,sheetRow:shift(e.sheetRow)} : e));
    setReports(current=>current.map(p=>p.sheetId!==entry.sheetId?p:{...p,detections:p.detections.map((d,i)=>
      i+1===entry.sheetOrder?{...d,dismissed:!undo}:d.column===entry.sheetColumn && !d.dismissed?{...d,row:shift(d.row)}:d)}));
  }

  function markReviewed(entry:LabelEntry,confirmed:boolean){
    if(!entry.fromPhoto) return;
    setReports(current=>current.map(p=>p.sheetId!==entry.sheetId?p:{...p,detections:p.detections.map((d,i)=>
      i+1===entry.sheetOrder?{...d,barcode:entry.barcode,state:confirmed?"verified":"review",
        reason:confirmed?"Confirmed":"Check corrected label"}:d)}));
  }

  async function recoverTap(left:number,top:number){
    const page=scanStage;
    if(!rawStage || !page?.elapsed || !selectedRecipe || savedPaperId || retryLock.current) return;
    const scale=Math.min(scanImageLayout.width/page.width,scanImageLayout.height/page.height);
    if(!scale) return;
    const x=(left-scanImageLayout.width/2)/scale+page.width/2;
    const y=(top-scanImageLayout.height/2)/scale+page.height/2;
    if(x<0 || y<0 || x>=page.width || y>=page.height) return;
    const guess=page.detections.findIndex(d=>!d.dismissed && d.state==="possible" &&
      x>=d.bounds.x-d.bounds.width*.35 && x<=d.bounds.x+d.bounds.width*2.6 &&
      y>=d.bounds.y-d.bounds.width*1.52 && y<=d.bounds.y+d.bounds.height+2/scale);
    if(guess>=0){
      const candidate=allEntries.find(e=>e.sheetId===page.sheetId && e.sheetOrder===guess+1);
      const marker=page.detections[guess];
      if(candidate && !queueRunning.current && !candidate.barcode){
        retryLock.current=true;setRetrying(true);
        try{
          const hit=await retryAt(page.uri,page.width,page.height,page.detections.filter((d,i)=>i!==guess&&!d.dismissed),x,y);
          if(hit?.barcode&&owners.has(hit.barcode.slice(2,6))){
            const repaired=scanEntry(hit,{state:"review",reason:"Check recovered barcode"},owners,selectedRecipe,{
              id:candidate.id,sheetId:page.sheetId,sheetColumn:marker.column,sheetRow:marker.row,
              sheetOrder:guess+1,sheetY:hit.bounds.y+hit.bounds.height/2
            });
            if(repaired){
              setEntries(rows=>rows.map(r=>r.id===candidate.id?repaired:r));
              setReports(pages=>pages.map(p=>p.sheetId!==page.sheetId?p:{...p,detections:p.detections.map((d,i)=>
                i!==guess?d:{...d,bounds:hit.bounds,barcode:hit.barcode,state:"review",reason:"Check recovered barcode"})}));
              return;
            }
          }
        }catch{/* Keep the original crop available in Review. */}
        finally{retryLock.current=false;setRetrying(false);}
      }
      if(candidate){
        watching.current=false;setReviewMode("quick");setPriorityRow(candidate.id);setFocusSheet(page.sheetId);setSelectedId(candidate.recipeId ?? selectedId);setWorkStage("review");setLabelView("review");
        setScanStage(null);setMessage("");return;
      }
    }
    if(queueRunning.current){Alert.alert("Scanning remaining sheets","Try this unmarked area after the scan finishes.");return;}
    retryLock.current=true;
    setRetrying(true);
    try {
      const hit=await retryAt(page.uri,page.width,page.height,page.detections.filter(d=>!d.dismissed),x,y);
      if(!hit){Alert.alert("Already marked","Tap the bars of an unmarked sticker.");return;}
      await recoverSticker(hit,owners,(uri,digits,cancel)=>readStickerDetail(uri,digits,cancel,true));
      const mark=inspectRead(hit,owners,new Set(catalog.map(p=>String(p.item_code))),true);
      const order=recoveredPosition(page.detections,hit);
      const entry=scanEntry(hit,mark,owners,selectedRecipe,{
        id:String(nextId),sheetId:page.sheetId,sheetColumn:hit.column,sheetRow:hit.row,
        sheetY:hit.bounds.y+hit.bounds.height/2,sheetOrder:order
      });
      if(!hit.barcode){
        const add=await new Promise<boolean>(resolve=>Alert.alert("Barcode unreadable","Add to Review to rescan or choose the product?",[
          {text:"Cancel",style:"cancel",onPress:()=>resolve(false)},
          {text:"Add to Review",onPress:()=>resolve(true)}
        ],{cancelable:false}));
        if(!add) return;
      }
      const currentPage=reports.find(p=>p.sheetId===page.sheetId) ?? rawStage;
      const detections=currentPage.detections.map(d=>!d.dismissed && d.column===hit.column && d.row>=hit.row ? {...d,row:d.row+1}:d);
      detections.splice(order-1,0,{...hit,...mark});
      setExcluded(current=>current.map(value=>value.startsWith("Sheet "+page.photoNumber+" · #")
        ? value.replace(/#(\d+)/,(_,n)=>"#"+(+n>=order?+n+1:n)):value));
      const updated={...currentPage,detections,total:detections.length,checked:detections.length};
      setReports(current=>current.map(p=>p.sheetId===page.sheetId?updated:p));
      setScanStage(updated);setRemoved(null);
      if(!page.total) setEmptySheets(current=>current.filter(item=>item.id!==page.sheetId));
      setEntries(current=>insertSheetEntry(current,page.sheetId,hit,order,entry));
      if(entry){
        setNextId(n=>n+1);
        setSelectedId(entry.recipeId ?? selectedId);
        setLabelView(entry.confirmed?"confirmed":"review");
        setMessage(entry.confirmed?"Sticker verified":"Recovered sticker · Check in Review");
      } else {
        setExcluded(current=>current.concat(`Sheet ${page.photoNumber} · #${order} · ${hit.barcode} · ${mark.reason}`));
        setMessage(mark.reason);
      }
    } catch {
      Alert.alert("Couldn’t read this area","Try a closer photo of just the missing sticker.");
    } finally { retryLock.current=false; setRetrying(false); }
  }

  function removeSheet(page:SheetScanStage){
    if(queueRunning.current)return;
    Alert.alert("Remove sheet "+page.photoNumber+"?","Removes all of its labels from this draft.",[
      {text:"Cancel",style:"cancel"},{text:"Remove",style:"destructive",onPress:()=>{
        const keep=reports.filter(r=>r.sheetId!==page.sheetId);
        const renumber=(n:number)=>n>page.photoNumber?n-1:n;
        setReports(keep.map(r=>({...r,photoNumber:renumber(r.photoNumber),photoTotal:keep.length})));
        setEmptySheets(current=>current.filter(e=>e.id!==page.sheetId).map(e=>({...e,number:renumber(e.number)})));
        setExcluded(current=>current.filter(e=>!e.startsWith("Sheet "+page.photoNumber+" ·"))
          .map(e=>e.replace(/^Sheet (\d+)/,(_,n)=>"Sheet "+renumber(Number(n)))));
        setEntries(current=>current.filter(e=>e.sheetId!==page.sheetId));
        setRemoved(null);setScanStage(null);setAccepted("");setMessage("Sheet removed");
      }}
    ]);
  }

  function cancelScan(){
    if(retryLock.current) return;
    watching.current=false;setScanStage(null);
    if(queueRunning.current){
      setWorkStage("review");setLabelView("review");setFocusSheet("");
    }
  }

  async function processSheetAssets(assets: ImagePicker.ImagePickerAsset[],deep=false) {
    if (!selectedRecipe || !assets.length) {
      setSheetScanning(false);
      return;
    }
    queueRunning.current=true;watching.current=true;completedCount.current=0;
    let report:SheetScanStage | undefined;
    try {
      const additions: LabelEntry[] = [];
      let imageBarcodeCount = 0;
      const rejected: string[] = [];
      stopScan.current=false;
      setStopping(false);

      const saved=new Set(catalog.map(profile=>String(profile.item_code)));
      const completed:SheetScanStage[]=[];
      const fingerprints=new Set(reports.map(p=>p.fingerprint));
      let skipped=0;
      const scanSessionId = String(Date.now());
      for (let index = 0; index < assets.length; index++) {
        if(stopScan.current){setMessage("Scan stopped · Completed sheets kept");return;}
        const asset = assets[index];
        const fingerprint=await photoKey(asset.uri);
        if(fingerprints.has(fingerprint)){skipped++;continue;}
        fingerprints.add(fingerprint);
        const start=Date.now();
        let stage:SheetScanStage={
          fingerprint,sheetId:"Sheet "+scanSessionId+"-"+(index+1),start,tile:0,checked:0,
          uri: asset.uri, width: asset.width, height: asset.height,
          photoNumber: reports.length+completed.length+1, photoTotal: reports.length+assets.length,
          detections: [], activeBounds: null, activeBarcode: "", current: 0, total: 0
        };
        const update=(change:Partial<SheetScanStage>)=>{
          stage={...stage,...change};
          setLiveStage(stage);if(watching.current)setScanStage(stage);
        };
        setLiveStage(stage);if(watching.current)setScanStage(stage);
        const detected = await scanTask(()=>scanAndCropSheetLabels(
          asset.uri, asset.width, asset.height,
          (progress: SheetScanProgress) => {
            if(progress.phase==="stickers"){
              update({retry:progress.method==="text"?"Reading sticker text…":"Checking for missed stickers…"});
            } else if(progress.phase==="recovery"){
              update({retry:`Rechecking areas · ${progress.completed+1} / ${progress.total}`});
            } else if(progress.phase==="detected"){
              update({uri:progress.uri,width:progress.width,height:progress.height,retry:undefined,
                detections:progress.detections.map(item=>({...item,...inspectRead(item,owners,saved,false)})),
                total:progress.detections.length});
            } else if(progress.phase==="checked"){
              const mark=inspectRead(progress.label,owners,saved,true);
              update({checked:progress.label.scanOrder,activeBounds:null,
                detections:stage.detections.map((item,i)=>i===progress.label.scanOrder-1 ? {...item,barcode:progress.label.barcode,...mark}:item)});
            } else {
              update({activeBounds:progress.bounds,activeBarcode:progress.barcode,current:progress.current});
            }
          },
          undefined,
          Number(asset.exif?.Orientation ?? 1),
          {
            visualRecovery:true,
            fastScan:!deep,
            fastRecover:label=>recoverSticker(label,owners,async()=>"",()=>stopScan.current),
            recover:label=>recoverSticker(label,owners,(uri,digits,cancel)=>readStickerDetail(uri,digits,cancel,true),()=>stopScan.current),
            checkStickers:ok=>update({stickerCheckFailed:!ok}),
            metrics:metrics=>update({metrics}),
            cancelled:()=>stopScan.current,
            tile:tile=>update({tile,retry:undefined}),
            include:barcode=>!("error" in routeLabel(barcode,owners)),
            accept:(barcode,text)=>{
              const result=routeLabel(barcode,owners);
              return !("error" in result) && verifiedReading(barcode,result.recipe,text);
            }
          }
        ));
        if(stopScan.current) { setMessage("Scan stopped · Completed sheets kept"); return; }
        const elapsed=((Date.now()-start)/1000).toFixed(1);
        completed.push({...stage,elapsed,activeBounds:null,activeBarcode:""});completedCount.current=completed.length;
        imageBarcodeCount += detected.length;
        const sheetId=stage.sheetId;
        const newEntries:LabelEntry[]=[];const newExcluded:string[]=[];
        for (const item of detected) {
          const mark=stage.detections[item.scanOrder-1];
          const entry=scanEntry(item,mark,owners,selectedRecipe,{
            id:sheetId+"-"+item.scanOrder,sheetId,sheetColumn:item.column,sheetRow:item.row,
            sheetY:item.bounds.y + item.bounds.height / 2,sheetOrder:item.scanOrder
          });
          if(entry) newEntries.push(entry);
          else newExcluded.push(`Sheet ${stage.photoNumber} · #${item.scanOrder} · ${item.barcode || "Unreadable"} · ${mark.reason}`);
        }
        recordScan(owner,sheetId,Number(elapsed),deep,stage.detections);
        // Append only this completed sheet. Reviews made while scanning
        // must never be overwritten by the queue's original snapshot.
        additions.push(...newEntries);rejected.push(...newExcluded);
        const done=completed[completed.length-1];
        setReports(current=>[...current,done].map((p,i,all)=>({...p,photoNumber:i+1,photoTotal:all.length})));
        report=completed.find(p=>!p.total || p.detections.some(d=>d.state!=="verified")) ?? done;
        if(!detected.length) setEmptySheets(current=>current.concat({id:sheetId,number:stage.photoNumber}));
        setExcluded(current=>current.concat(newExcluded));
        setEntries(current=>current.concat(newEntries));
        setSavedPaperId(null);
      }
      if(skipped) Alert.alert("Duplicate photos skipped",skipped+" already scanned in this batch.");
      if(!completed.length){setMessage("Already scanned");return;}
      if (!additions.length) {
        setMessage(imageBarcodeCount
          ? "No usable labels. Check the scan results."
          : "No EAN-13 barcodes were detected in the selected photos. Try rotating or cropping the images, then scan again.");
        return;
      }
      if(watching.current){
        setSelectedId((additions.find(item => !item.confirmed) ?? additions[0]).recipeId ?? selectedId);
        setLabelView(additions.some(item => !item.confirmed) ? "review" : "confirmed");
      }
      setSavedPaperId(null);
      const needsEditing = additions.filter(item => !item.confirmed).length;
      setMessage(watching.current ? new Set(additions.map(e=>e.recipeId)).size+" papers · "+additions.length + " labels · " + needsEditing + " to review · " + rejected.length + " excluded" : completed.length + " sheets scanned");
    } catch (error) {
      setMessage(error instanceof Error ? "Photo scan failed: " + error.message : "Photo scan failed. Use the individual barcode scanner instead.");
    } finally {
      queueRunning.current=false;setLiveStage(null);setSheetScanning(false);setStopping(false);
      if(watching.current)setScanStage(report?{...report,photoTotal:reports.length+completedCount.current}:null);
      watching.current=false;
    }
  }

  async function scanSheetPhoto(source: "camera" | "library") {
    if (!selectedRecipe || sheetScanning || retryLock.current) return;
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
        setGuided(true);return;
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
    } catch (error) {
      setSheetScanning(false);
      setMessage(error instanceof Error ? error.message : "Could not open the selected photos.");
    }
  }

  function cancelPhotoEditing() {
    setPhotoEditorAssets([]);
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
    if(queueRunning.current)return;
    setDraftId("");setRemoved(null);setAccepted("");setOffline([]);
    setEntries([]); setEmptySheets([]); setNextId(1); setExcluded([]); setSavedPaperId(null);
    setReports([]); setMessage(""); resetLabelFields(); setWorkStage("details");
    setRecipeQuery(""); setRatesOpen(false); setGrnOpen(loaded && recipes.length === 0); setGrnSearch(""); setGrnCodes([]);
    setRoutes({});setSelectedId(""); setSelectedIds([]);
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
    const inferred = inferOutputValues(decoded.barcode, recipe);
    const matched = Boolean(inferred.weight && inferred.unit && inferred.printed);
    const autoConfirmed = matched;
    const entry: LabelEntry = {
      id: String(nextId), recipeId: recipe.id,
      barcode: decoded.barcode,
      ...inferred,
      matchedProfileId: inferred.profileId || undefined,
      kind: isInput ? "input" : "normal",
      sheetId: (batchId.trim() || "Manual entry") + "-" + (recipe.issue?.code ?? recipe.id),
      sheetColumn: 1,
      sheetRow: nextId,
      sheetY: nextId,
      sheetOrder: nextId,
      confirmed: matched,
      autoConfirmed,
      reviewReason: matched ? undefined : "Check the active price and printed weight."
    };
    setSavedPaperId(null);
    setEntries(current => [...current, entry]);
    setNextId(n => n + 1);
    setMessage(matched ? "Label confirmed" : "Weight or price needs review");
    resetLabelFields();
  }

  function editLabel(entry: LabelEntry) {
    if(entry.recipeId) setSelectedId(entry.recipeId);
    setSavedPaperId(null);
    setBarcode(entry.barcode);
    setWeight(entry.weight);
    setUnit(entry.unit);
    setPrinted(entry.printed);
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
      setMessage("Enter unit price (BD/kg).");
      return;
    }
    const inferred = inferManualValues(existing.barcode, existing.fromPhoto?editRecipe(selectedRecipe,decoded.code):selectedRecipe, weight, unit, stickerText(existing), Boolean(existing.fromPhoto&&existing.photoUri));
    if(!inferred.matched){
      setMessage(inferred.reason);
      return;
    }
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
    if(inferred.matched && !selectedRecipe.reviewGrn?.[decoded.code])recordCorrection(owner,updated);
    setEntries(current => current.map(item => item.id === editingId ? updated : item));
    setSavedPaperId(null);
    setMessage(inferred.matched
      ? "Matched · Confirm label"
      : inferred.reason);
    setEditModalVisible(false);
    setEditingId(null);
    resetLabelFields();
  }

  function applyCorrection(entry:LabelEntry,idea:Suggestion){
    const corrected=applySuggestion(entry,idea,owners);
    if(!corrected){ Alert.alert("Check sticker","The active prices no longer match. Review this sticker again.");return; }
    recordCorrection(owner,corrected);
    markReviewed(corrected,false);
    setEntries(current=>current.map(item=>item.id===entry.id ? corrected : item));
    setSelectedId(corrected.recipeId ?? selectedId);
    setPriorityRow(entry.id);
    setLabelView("review");
    setMessage("Suggestion applied · check the photo and confirm");
    setSavedPaperId(null);
  }

  function replaceSticker(row:LabelEntry){
    const recipe=chosen.find(r=>r.id===row.recipeId);
    if(!recipe || (row.confirmed && !verifyProductionLabel(row,recipe).ok)){
      Alert.alert("Check product","Choose an active price and check the weight.");return;
    }
    setEntries(current=>current.map(item=>item.id===row.id ? row : item));
    if(!row.reviewReason?.startsWith("Barcode checked"))recordCorrection(owner,row);
    markReviewed(row,row.confirmed);
    setSelectedId(recipe.id);
    if(row.confirmed){
      setLastConfirmed({draft:draftId,id:row.id,barcode:row.barcode});
      setRecentRates(current=>({...current,[reviewPriceKey(row,recipe)]:row.unit}));
    }else setPriorityRow(row.id);
    setLabelView(row.confirmed && !queueEntries.some(e=>e.id!==row.id && !e.confirmed)?"confirmed":"review");
    setSavedPaperId(null);
    setMessage(row.confirmed?"Manual label confirmed":"Check printed values before confirming");
  }

  function correctBarcode(entry:LabelEntry, raw:string) {
    const result=routeLabel(raw,owners);
    if("error" in result) { Alert.alert("Check barcode",result.error); return; }
    // Acknowledging the same EAN must keep the existing OCR and price evidence.
    if(entry.reviewReason?.startsWith("Conflicting reads") && result.barcode===entry.barcode){
      replaceSticker({...entry,reviewReason:"Barcode checked · verify printed values",confirmed:false,autoConfirmed:false});
      return;
    }
    const corrected=scanEntry({barcode:result.barcode,photoUri:entry.photoUri,ocrText:entry.ocrText,smartText:entry.smartText},
      {state:"review",reason:"Check corrected barcode"},owners,result.recipe,{
        id:entry.id,sheetId:entry.sheetId,sheetColumn:entry.sheetColumn,sheetRow:entry.sheetRow,
        sheetOrder:entry.sheetOrder,sheetY:entry.sheetY
      });
    if(!corrected) return;
    recordCorrection(owner,corrected);
    markReviewed(corrected,false);
    setEntries(current=>current.map(item=>item.id===entry.id ? corrected : item));
    setSelectedId(result.recipe.id);
    setPriorityRow(entry.id);
    setLabelView("review");
    setSavedPaperId(null);
  }

  function confirmLabel(entry: LabelEntry) {
    const recipe=chosen.find(r=>r.id===entry.recipeId) ?? selectedRecipe;
    if (!recipe) return;
    const validation = verifyProductionLabel(entry, recipe, "photo");
    if (!validation.ok) { setMessage(validation.reason); return; }
    const checkedPhotoTotal="photoKey" in validation?validation.photoKey:undefined;
    if(checkedPhotoTotal){
      Alert.alert("Check the sticker total", "Does this sticker show "+formatKg(validation.grams)+" kg at "+
        formatMoney(validation.unit)+" BD/kg and a total of "+formatMoney(validation.printed)+" BD?",[
          {text:"Cancel",style:"cancel"},{text:"Confirm "+formatMoney(validation.printed)+" BD",onPress:saveConfirmed}
        ]);
      return;
    }
    saveConfirmed();
    function saveConfirmed(){
      if(!validation.ok || !recipe)return;
      // Persist the freshly decoded barcode values before confirming. This also
      // repairs stale values already present in an older in-progress paper.
      setEntries(current => current.map(item => item.id === entry.id
        ? { ...item, checkedPhotoTotal, weight: formatKg(validation.grams), unit: formatMoney(validation.unit), printed: formatMoney(validation.printed), matchedProfileId: validation.profileId, kind: validation.code === recipe.issue?.code ? "input" : "normal", confirmed: true, autoConfirmed: false, reviewReason: undefined }
        : item));
      setSavedPaperId(null);
      markReviewed(entry,true);
      setLastConfirmed({draft:draftId,id:entry.id,barcode:entry.barcode});
      setRecentRates(current=>({...current,[reviewPriceKey(entry,recipe)]:formatMoney(validation.unit)}));
      if(entry.fromPhoto && entry.photoUri && !entry.manualPlu && validation.profileId){
        learn({profile_id:validation.profileId,barcode:entry.barcode,weight_grams:validation.grams,
          total_price_fils:validation.printed,unit:validation.unit});
      }
      setMessage("Label confirmed");
    }
  }

  function reopenLabel(entry:LabelEntry){
    if(savedPaperId || !entry.confirmed) return;
    const row=reopenReviewLabel(entry);
    setEntries(current=>current.map(item=>item.id===entry.id && item.confirmed?reopenReviewLabel(item):item));
    markReviewed(row,false);
    setLastConfirmed(null);
    setPriorityRow(row.id);
    if(!focusedReport || row.sheetId!==focusedReport.sheetId) setFocusSheet("");
    setSelectedId(row.recipeId??selectedId);
    setLabelView("review");
    setMessage("Confirmation undone");
    setSavedPaperId(null);
  }

  function closeQuickReview(){
    setReviewMode("list");
    setLabelView(reviewTab(queueEntries));
  }

  function restoreRemovedLabel(){
    if(!removed) return;
    const {entry,index}=removed;
    shiftSuggestion(entry,true);
    setEntries(current=>[...current.slice(0,index),entry,...current.slice(index)]);
    setRemoved(null);
    setSelectedId(entry.recipeId??selectedId);
    if(focusedReport && entry.sheetId!==focusedReport.sheetId) setFocusSheet("");
    setPriorityRow(entry.id);
    setLabelView(reviewTab([entry]));
  }

  function renderReviewItem({entry,number}:ReviewItem,move?:(delta:number)=>void,quick=false,single=false){
    const recipe=recipeMap.get(entry.recipeId??"")??selectedRecipe;
    if(!recipe) return null;
    const report=reports.find(p=>p.sheetId===entry.sheetId);
    return <ReviewCard key={entry.id+"-"+entry.barcode} owners={owners} replace={replaceSticker}
      apply={idea=>applyCorrection(entry,idea)} entry={entry}
      number={focusedReport || quick?entry.sheetOrder??number:number}
      sheetNumber={focusedReport || quick?report?.photoNumber:undefined}
      recipe={recipe} quick={quick} single={single}
      preferredRate={recentRates[reviewPriceKey(entry,recipe)]} move={move}
      correct={raw=>correctBarcode(entry,raw)} edit={()=>editLabel(entry)} confirm={()=>confirmLabel(entry)}
      reopen={savedPaperId?undefined:()=>reopenLabel(entry)}
      remove={()=>{
        shiftSuggestion(entry,false);
        setRemoved({entry,index:allEntries.indexOf(entry)});
        if(lastConfirmed?.id===entry.id) setLastConfirmed(null);
        setEntries(current=>current.filter(item=>item.id!==entry.id));
        setSavedPaperId(null);
      }}/>;
  }

  function clearPaper() {
    if(queueRunning.current)return;
    Alert.alert("Clear this entire batch?", "This clears labels for every selected recipe. Saved papers stay in your account.", [
      { text: "Cancel", style: "cancel" },
      { text: "Clear", style: "destructive", onPress: () => {
        setRemoved(null);setLastConfirmed(null);setAccepted("");setEntries([]); setEmptySheets([]); setExcluded([]); setReports([]); setMessage(""); setNextId(1); setSavedPaperId(null);
      }}
    ]);
  }

  const paperDetails: ProductionPaperDetails = {
    productionDate: paperDate,
    plant: paperPlant,
    staffName: paperStaff,
    reference: paperReference
  };
  const today=todayDate();
  const audit=useMemo(()=>workStage==="summary"
    ? auditBatch(groups,reports,paperDate,today,archive)
    : {errors:[],warnings:[]},[workStage,groups,reports,paperDate,today,archive]);
  const warnings=[...audit.warnings,...(auditStatus==="failed"?["Previous papers unavailable · check duplicates manually"]:[])];
  const auditKey=warnings.length?JSON.stringify([warnings,paperDate,allEntries.map(e=>[e.id,e.barcode,e.weight,e.unit,e.confirmed])]):"";
  const canFinalize = !sheetScanning && workStage==="summary" && loaded && auditStatus!=="loading" && !audit.errors.length &&
    (!warnings.length || accepted===auditKey) && available && !emptySheets.length && !excluded.length && papers.length > 0 &&
    papers.every(group => group.ready && group.entries.every(e =>
      owners.get(e.manualPlu ?? e.barcode.slice(2,6))?.id===group.recipe.id)) &&
    papers.reduce((count, group) => count + group.entries.length, 0) === allEntries.length;

  function payloads(ownerId: string) {
    return papers.map(group => buildProductionPaperPayload(group.entries, group.recipe, group.totals, paperDetails, ownerId));
  }

  async function saveProductionPaper() {
    if (!canFinalize || !session?.user || !supabase || savingLock.current || savingPaper || savedPaperId) return;
    savingLock.current=true;
    setSavingPaper(true);
    setMessage("Saving…");
    try {
      const { data, error } = await supabase.from("meat_production_papers")
        .insert(payloads(session.user.id)).select("id");
      if (error) throw new Error(error.message);
      setSavedPaperId(data?.map(row => row.id).join(",") || "saved");
      ++saveVersion.current;
      void discard(draftId);
      setDraftId("");
      setMessage(papers.length + " production paper(s) saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save the production paper.");
    } finally {
      savingLock.current=false;setSavingPaper(false);
    }
  }

  async function exportProductionPdf() {
    if (!selectedRecipe || !totals || !session?.user || !canFinalize) return;
    try {
      payloads(session.user.id);
      const html = buildBatchHtml(papers, paperDetails);
      const file = await Print.printToFileAsync({ html, width: 595, height: 842, textZoom: 100 });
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

  const priceList=(r:ProductionRecipe,code:string)=>[
    ...(r.priceVersions[code]??[]).map(v=>formatMoney(v.unitPriceFils)+" BD/kg"),
    ...(r.training?.[code]??[]).map(v=>formatMoney(v.unitPriceFils)+" · Learning")
  ].join(" / ");
  const editingEntry = entries.find(item => item.id === editingId) ?? null;
  const editingCode = editingEntry?.barcode.slice(2,6) ?? "";
  const editSource=editingEntry?.fromPhoto && selectedRecipe?editRecipe(selectedRecipe,editingCode):selectedRecipe;
  const editingTotal=editingEntry&&editSource
    ? inferManualValues(editingEntry.barcode,editSource,weight,unit).printed : "";
  const editingRates = editSource?.priceVersions[editingCode] ?? [];


  return (
    <View style={[styles.page, {paddingTop: insets.top}]}>
      <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.masthead}>
          <AlhelliSeal />
          <View style={styles.headingCopy}>
            <Text style={styles.eyebrow}>ALHELLI</Text>
            <Text style={styles.title}>{productionStep === "recipe" ? "Select products" : productionStep === "work" ? "Production batch" : "Production"}</Text>
          </View>
          {session && <Pressable accessibilityLabel="Refresh recipes" disabled={loading || sheetScanning || savingPaper} onPress={() => void loadRecipes()} style={styles.reloadButton}>
            {loading ? <ActivityIndicator color={colors.green}/> : <Ionicons name="refresh" size={20} color={colors.green}/>}
          </Pressable>}
        </View>
        <View style={styles.mastheadRule} />
        {liveStage && <View style={[styles.notice,{gap:8}]}>
          <Text style={styles.noticeTitle}>{stopping?"Stopping after current operation":"Scanning sheet "+liveStage.photoNumber+" / "+liveStage.photoTotal}</Text>
          <View style={styles.sheetTools}>
            <Pressable style={[styles.historyButton,{flex:1,marginTop:0}]} onPress={()=>{watching.current=true;setScanStage(liveStage);}}>
              <Text style={styles.historyButtonText}>View scan</Text>
            </Pressable>
            {!!reports.length && <Pressable style={styles.historyButton} onPress={()=>{watching.current=false;setScanStage(reports[reports.length-1]);}}><Text style={styles.historyButtonText}>Completed ({reports.length})</Text></Pressable>}
            <Pressable style={styles.historyButton} disabled={stopping} onPress={()=>{stopScan.current=true;setStopping(true);}}>
              <Text style={styles.historyButtonText}>Stop</Text>
            </Pressable>
          </View>
        </View>}

        {!configured ? (
          <View style={styles.notice}>
            <Text style={styles.noticeTitle}>Cloud connection not configured</Text>
            <Text style={styles.body}>Add the Supabase project URL and publishable key to the Android app environment before using recipes.</Text>
          </View>
        ) : !session ? (
          <View style={styles.panel}>
            <Text style={styles.sectionTitle}>Staff sign-in</Text>
            <TextInput style={styles.input} placeholder="Email address" placeholderTextColor={colors.muted} autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
            <TextInput style={styles.input} placeholder="Password" placeholderTextColor={colors.muted} secureTextEntry value={password} onChangeText={setPassword} />
            <Pressable style={styles.primaryButton} onPress={handleSignIn} disabled={signingIn}>
              {signingIn ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Sign in</Text>}
            </Pressable>
          </View>
        ) : null}

        {session && (
          <>
            {shift&&productionStep==="recipe"&&<View style={{backgroundColor:colors.ink,padding:16,borderRadius:22,gap:14,marginBottom:12}}>
              <Text style={{color:"#D5FC73",fontSize:11,letterSpacing:1.5,fontWeight:"900"}}>BUILD A BATCH</Text>
              <View style={{flexDirection:"row",gap:8}}>{["Recipes","GRN only"].map((value,i)=><Pressable key={value} onPress={()=>setGrnOpen(i===1)} accessibilityRole="tab" accessibilityState={{selected:grnOpen===(i===1)}} style={{flex:1,padding:12,borderRadius:14,backgroundColor:grnOpen===(i===1)?"#D5FC73":"#2B385B"}}>
                <Text style={{color:grnOpen===(i===1)?colors.ink:"white",fontWeight:"800"}}>{value} · {i?grnCodes.length:selectedIds.length}</Text>
              </Pressable>)}</View>
              <View style={styles.navRow}>
               <Pressable onPress={()=>router.push("/recipe-manager")} hitSlop={9}><Text style={{color:"white",fontWeight:"700"}}>Manage recipes ↗</Text></Pressable>
               <Pressable onPress={()=>router.push("/production-history")} hitSlop={9}><Text style={{color:"white",fontWeight:"700"}}>Saved papers ↗</Text></Pressable>
              </View>
            </View>}
            {productionStep!=="work" && drafts.length>0 && <View style={styles.panel}>
              <Text style={styles.sectionTitle}>On this device · {drafts.length} drafts</Text>
              {drafts.map(item=><View key={item.id} style={styles.navRow}>
                <Pressable style={{flex:1,paddingVertical:9}} onPress={()=>void resume(item.id)}>
                  <Text style={styles.recipeName}>{item.date} · {item.count} labels</Text>
                  <Text style={styles.historyButtonText}>Resume · {new Date(item.updated).toLocaleString()}</Text>
                </Pressable>
                <Pressable accessibilityLabel="Delete draft" style={{padding:12}} onPress={()=>Alert.alert("Delete this draft?","Removes its local labels and photos.",[
                  {text:"Cancel",style:"cancel"},{text:"Delete",style:"destructive",onPress:()=>void discard(item.id)}
                ])}><Ionicons name="trash-outline" color={colors.danger} size={19}/></Pressable>
              </View>)}
            </View>}
            {productionStep === "home" && (
              <View style={styles.recipeList}>
                <Pressable accessibilityRole="button" onPress={startProduction} style={styles.launch}>
                  <Ionicons name="scan-outline" size={27} color="#fff"/>
                  <View style={styles.headingCopy}>
                    <Text style={styles.launchTitle}>Create production paper</Text>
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
                    if (pulse) { router.navigate("/(tabs)"); return; }
                    setProductionStep("home");
                  }} style={styles.backStep}><Ionicons name="arrow-back" size={18} color={colors.green} /><Text style={styles.historyButtonText}>Back</Text></Pressable>
                  <Text style={styles.historyButtonText}>{automatic ? "All recipes + GRN" : chosen.length+" selected"}</Text>
                </View>
                {loaded && <Pressable accessibilityRole="radio" accessibilityState={{checked:automatic}}
                  onPress={()=>{setSelectedIds([]);setGrnCodes([]);setRoutes({});}}
                  style={[styles.menuRow,automatic && styles.picked]}>
                  <Ionicons name={automatic?"radio-button-on":"radio-button-off"} size={24} color={colors.green}/>
                  <View style={styles.headingCopy}><Text style={styles.recipeName}>Mixed sheets</Text>
                    <Text style={styles.recipeMeta}>Scan once · Separate recipe papers + GRN</Text></View>
                </Pressable>}
                {shared.map(code=><View key={code} style={styles.setupBox}>
                  <Text style={styles.recipeName}>Choose paper for PLU {code}</Text>
                  {chosen.filter(r=>scanProducts(r).some(p=>p.code===code)).map(r=>
                    <Pressable key={r.id} style={[styles.menuRow,routes[code]===r.id&&styles.picked]} onPress={()=>setRoutes(old=>({...old,[code]:r.id}))}>
                      <Ionicons name={routes[code]===r.id?"radio-button-on":"radio-button-off"} size={20} color={colors.green}/>
                      <Text style={styles.recipeName}>{r.name}</Text>
                    </Pressable>)}
                </View>)}
                {loaded && (!shift||grnOpen) && <View style={styles.setupBox}>
                  <Pressable style={styles.navRow} onPress={() => setGrnOpen(open => !open)} accessibilityRole="button" accessibilityState={{expanded:grnOpen}}>
                    <Ionicons name="list-outline" size={20} color={colors.green}/>
                    <Text style={[styles.recipeName,styles.headingCopy]}>GRN products only</Text>
                    {!!grnCodes.length && <Text style={styles.historyButtonText}>{grnCodes.length}</Text>}
                    <Ionicons name={grnOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.green}/>
                  </Pressable>
                  {!automatic && grn && !grnOpen && <Text style={[styles.recipeMeta,{marginBottom:8}]} numberOfLines={2}>{grn.outputs.map(p => p.name).join(", ")}</Text>}
                  {grnOpen && <>
                    {grnProducts.length > 0 && <>
                      <TextInput value={grnSearch} onChangeText={setGrnSearch} style={styles.input} placeholder="Name or PLU" placeholderTextColor={colors.muted}/>
                      <View style={styles.navRow}>
                        <Pressable disabled={!matches.length} hitSlop={6} onPress={() => setGrnCodes(current => [...new Set([...current,...matches.map(p => String(p.item_code))])])}>
                          <Text style={styles.historyButtonText}>{query ? "Select matches" : "Select all"}</Text>
                        </Pressable>
                        <Pressable hitSlop={6} onPress={() => { setGrnCodes([]); setGrnSearch(""); }}><Text style={styles.historyButtonText}>Clear</Text></Pressable>
                      </View>
                    </>}
                    {matches.map(product => {
                      const code = String(product.item_code);
                      const checked = grnCodes.includes(code);
                      return <Pressable key={code} style={[styles.productLink,{gap:10,padding:8},checked && styles.picked]} accessibilityRole="checkbox" accessibilityState={{checked}}
                        onPress={() => setGrnCodes(current => current.includes(code) ? current.filter(c => c !== code) : [...current, code])}>
                        <Ionicons name={pulse ? (checked ? "checkmark-circle" : "ellipse-outline") : (checked ? "checkbox" : "square-outline")} size={22} color={checked ? colors.green : colors.muted}/>
                        <Text style={[styles.recipeName, styles.headingCopy]}>{cleanRecipeProductName(product.product_name)}</Text>
                        <Text style={styles.historyButtonText}>{code}</Text>
                      </Pressable>;
                    })}
                    {!matches.length && <Text style={styles.body}>{query ? "No matching GRN products." : "No verified GRN products"}</Text>}
                    <View style={{flexDirection:"row",gap:8}}>
                    <Pressable style={[styles.historyButton,styles.headingCopy]} onPress={() => router.push({pathname:"/(tabs)/learning",params:{requestKey:String(Date.now()),fromGrn:"manage"}} as any)}>
                      <Ionicons name="pricetag-outline" size={19} color={colors.green}/><Text style={styles.historyButtonText}>Products</Text>
                    </Pressable>
                    <Pressable style={[styles.historyButton,styles.headingCopy]} onPress={() => router.push({pathname:"/(tabs)/learning",params:{requestKey:String(Date.now()),fromGrn:"1"}} as any)}>
                      <Ionicons name="add-circle-outline" size={19} color={colors.green}/><Text style={styles.historyButtonText}>New product</Text>
                    </Pressable>
                    </View>
                    {!!grnProducts.length && <Pressable style={styles.navRow} onPress={() => {setGrnSearch(""); setGrnOpen(false);}}><Text style={styles.historyButtonText}>Done</Text><Ionicons name="checkmark" size={20} color={colors.green}/></Pressable>}
                  </>}
                </View>}
                {!!staleCodes.length && loaded && <Pressable onPress={() => setGrnCodes(codes => codes.filter(c => !staleCodes.includes(c)))}>
                  <Text style={styles.errorText}>Remove unavailable GRN products ({staleCodes.join(", ")})</Text>
                </Pressable>}
                {!automatic && !!conflicts.length && <Text style={styles.errorText}>PLU {conflicts.join(", ")} is selected twice. Keep each PLU on one paper.</Text>}
                {loaded && selectedRecipes.length !== selectedIds.length && <Pressable onPress={() => setSelectedIds(selectedRecipes.map(r => r.id))}><Text style={styles.errorText}>Remove unavailable recipe selections</Text></Pressable>}
                {(!shift||!grnOpen)&&<>
                {loaded && recipes.length > 0 && <Text style={[styles.groupLabel,{marginBottom:10}]}>RECIPES</Text>}
                {loading ? <ActivityIndicator color={colors.green} /> : recipes.length ? (
                  <View style={styles.recipeList}>
                    {pulse && <>
                      <TextInput style={[styles.input,{backgroundColor:colors.surface,marginTop:0}]} accessibilityLabel="Search recipes" value={recipeQuery} onChangeText={setRecipeQuery} placeholder="Recipe or PLU" placeholderTextColor={colors.muted}/>
                      {!filteredRecipes.length && <Text style={styles.body}>No matching recipes</Text>}
                    </>}
                    {filteredRecipes.map(recipe => {
                      const checked = selectedIds.includes(recipe.id);
                      const products = recipe.outputs.map(product => product.code);
                      return <Pressable key={recipe.id} accessibilityRole="checkbox" accessibilityState={{checked}}
                        onPress={() => setSelectedIds(ids => ids.includes(recipe.id) ? ids.filter(id => id !== recipe.id) : [...ids, recipe.id])}
                        style={[styles.menuRow,shift&&{borderRadius:16,borderLeftWidth:5,borderLeftColor:checked?colors.brand:colors.line},checked && styles.picked]}>
                        <Ionicons name={pulse ? (checked ? "checkmark-circle" : "ellipse-outline") : (checked ? "checkbox" : "square-outline")} size={24} color={checked ? colors.green : colors.muted}/>
                        <View style={styles.headingCopy}>
                          <Text style={styles.recipeName}>{recipe.name}</Text>
                          <Text style={styles.recipeMeta}>IN {recipe.issue?.code}   /   OUT {products.join(" · ")}</Text>
                        </View>
                      </Pressable>;
                    })}
                  </View>
                ) : (
                  <View style={styles.emptyRecipe}>
                    <Text style={styles.body}>{loaded ? "No input recipes" : "Could not load recipes. Tap refresh above."}</Text>
                    <Pressable style={styles.primaryButton} onPress={() => router.push("/recipe-manager" as any)}>
                      <Ionicons name="add" size={18} color="#fff" /><Text style={styles.primaryText}>Create a recipe</Text>
                    </Pressable>
                  </View>
                )}</>}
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
                <Text style={styles.body}>Draft kept. Refresh prices before continuing.</Text>
                {offline.length>0 && <Text style={styles.recipeMeta}>{offline.map(r=>r.name).join(" · ")}</Text>}
                <Text style={styles.recipeName}>{paperDate} · {allEntries.length} labels</Text>
                {allEntries.map(e=><Text key={e.id} style={styles.recipeMeta}>{e.barcode || "Check sticker"} · {e.weight || "—"} kg · {e.confirmed?"Confirmed":"Review"}</Text>)}
                <Pressable onPress={() => void loadRecipes()} style={styles.primaryButton}><Ionicons name="refresh" size={18} color="#fff" /><Text style={styles.primaryText}>Refresh active prices</Text></Pressable>
                <Pressable disabled={sheetScanning} onPress={() => setProductionStep("recipe")} style={styles.historyButton}><Text style={styles.historyButtonText}>Choose another recipe</Text></Pressable>
              </View>
            )}
            {productionStep === "work" && !loading && selectedRecipe && !savingPaper && (
              <>
                {focusedReport ?
                  <Pressable accessibilityRole="button" style={styles.stageBack} onPress={()=>setScanStage(focusedReport)}>
                    <Ionicons name="scan-outline" size={18} color={colors.brand}/>
                    <Text style={styles.stageBackText}>View sheet {focusedReport.photoNumber}</Text>
                  </Pressable> :
                <View style={styles.panel}>
                  <View style={styles.panelHeader}>
                    <View style={{flex:1}}><Text style={styles.sectionTitle}>Batch</Text>
                      {!savedPaperId && <Text style={[styles.recipeMeta,localStatus.includes("failed") && {color:colors.danger}]}>{localStatus}</Text>}
                    </View>
                    <Pressable disabled={sheetScanning} onPress={() => { setProductionStep("recipe"); }} accessibilityRole="button" accessibilityLabel="Change selected recipe">
                      <Text style={styles.historyButtonText}>Batches</Text>
                    </Pressable>
                  </View>
                  {(!automatic || papers.length>0) && visibleGroups.length > 1 && visibleGroups.map(group => (
                    <Pressable key={group.recipe.id} accessibilityRole="radio" accessibilityState={{checked:group.recipe.id === active?.recipe.id}} style={[styles.recipeOption, group.recipe.id === active?.recipe.id && styles.picked]} onPress={() => { setSelectedId(group.recipe.id); setLabelView(reviewTab(group.entries)); }}>
                      <Ionicons name={group.recipe.id === active?.recipe.id ? "radio-button-on" : "radio-button-off"} size={18} color={colors.green}/>
                      <View style={{flex:1}}>
                        <Text style={styles.recipeName}>{group.recipe.name}</Text>
                        <Text style={styles.recipeMeta}>{group.entries.length} labels · {!group.entries.length ? "No paper" : group.ready ? "Ready" : "Check labels"}</Text>
                      </View>
                    </Pressable>
                  ))}
                  {!!emptySheets.length && <View>
                    {emptySheets.map(item=><Text style={[styles.body,{color:colors.amber}]} key={item.id}>Sheet {item.number} · No labels found · rescan</Text>)}
                    <Pressable style={styles.historyButton} onPress={()=>setEmptySheets([])}><Text style={styles.historyButtonText}>Acknowledge empty sheets</Text></Pressable>
                  </View>}
                  {!!excluded.length && <View>
                    <Text style={styles.errorText}>Excluded labels</Text>
                    {excluded.map((value,i) => <Text style={styles.errorText} key={i}>{value}</Text>)}
                    <Pressable style={styles.historyButton} onPress={() => setExcluded([])}><Text style={styles.historyButtonText}>Confirm exclusions</Text></Pressable>
                  </View>}
                  <Pressable style={styles.navRow} onPress={() => setRatesOpen(open => !open)} accessibilityState={{expanded:ratesOpen}}>
                    <Text style={[styles.recipeName,styles.headingCopy]}>Active prices</Text>
                    <Ionicons name={ratesOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.green}/>
                  </Pressable>
                  {ratesOpen && <>
                  {selectedRecipe.issue && !selectedRecipe.priceVersions[selectedRecipe.issue.code]?.length && !selectedRecipe.training?.[selectedRecipe.issue.code]?.length && <Text style={styles.recipeMeta}>Input from outputs · zero waste</Text>}
                  {selectedRecipe.issue && (!!selectedRecipe.priceVersions[selectedRecipe.issue.code]?.length || !!selectedRecipe.training?.[selectedRecipe.issue.code]?.length) && <Text style={styles.recipeMeta}>Input: {selectedRecipe.issue.name} · PLU {selectedRecipe.issue.code} · {priceList(selectedRecipe,selectedRecipe.issue.code)}</Text>}
                  {selectedRecipe.outputs.map(output => (
                    <Text key={output.code} style={styles.recipeMeta}>Output: {output.name} · PLU {output.code} · {priceList(selectedRecipe,output.code)}</Text>
                  ))}
                  </>}
                </View>}
                {shift?<View style={{padding:14,borderRadius:20,backgroundColor:colors.ink,gap:12,marginVertical:10}}>
                  <View style={styles.navRow}><Text style={{color:"white",fontWeight:"800",fontSize:16,flex:1}}>{automatic && (workStage==="scan" || !papers.length) ? "Mixed sheets" : selectedRecipe.name}</Text><Text style={{color:"#D5FC73",fontWeight:"700"}}>{entries.length} labels</Text></View>
                  <View style={{flexDirection:"row",gap:6}}>{steps.map((step,i)=><Pressable key={step.key} accessibilityRole="tab" accessibilityState={{selected:workStage===step.key}} disabled={!!savedPaperId&&step.key!=="summary"} onPress={()=>setWorkStage(step.key)} style={{flex:1,alignItems:"center",gap:6,paddingVertical:8,borderRadius:12,backgroundColor:step.key===workStage?"#D5FC73":"#293657"}}>
                    <Ionicons name={i===0?"scan-outline":i===1?"search":i===2?"create-outline":"receipt-outline"} size={19} color={step.key===workStage?colors.ink:"white"}/>
                    <Text style={{color:step.key===workStage?colors.ink:"white",fontWeight:"700",fontSize:11}}>{["Capture","Verify","Details","Paper"][i]}</Text>
                  </Pressable>)}</View>
                </View>:<View style={styles.workflowRail}>
                  {steps.map((step, index) => (
                    <Pressable key={step.key} accessibilityRole="tab" accessibilityState={{selected:workStage===step.key}} disabled={!!savedPaperId && step.key !== "summary"} onPress={() => setWorkStage(step.key)} style={[styles.workflowStep, workStage === step.key && styles.workflowStepActive, index < 3 && styles.workflowStepDivider]}>
                      <Text style={[styles.workflowNumber, workStage === step.key && styles.workflowTextActive]}>{step.number}</Text>
                      <Text style={[styles.workflowLabel, workStage === step.key && styles.workflowTextActive]}>{step.label}</Text>
                    </Pressable>
                  ))}
                </View>}

                {workStage === "details" && (
                <View style={styles.panel}>
                  <Text style={styles.sectionTitle}>Details</Text>
                  <TextInput style={styles.input} value={paperDate} onChangeText={value => { setPaperDate(value); setSavedPaperId(null); }} placeholder="Production date (YYYY-MM-DD)" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperPlant} onChangeText={value => { setPaperPlant(value); setSavedPaperId(null); }} placeholder="Plant / Section" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperStaff} onChangeText={value => { setPaperStaff(value); setSavedPaperId(null); }} placeholder="Staff name" placeholderTextColor={colors.muted} />
                  <TextInput style={styles.input} value={paperReference} onChangeText={value => { setPaperReference(value); setSavedPaperId(null); }} placeholder="Document reference (optional)" placeholderTextColor={colors.muted} />
                  <Pressable style={styles.stageContinue} onPress={() => setWorkStage(pulse ? "summary":"scan")}><Text style={styles.stageContinueText}>{pulse?"Totals":"Next"}</Text><Ionicons name="arrow-forward" size={17} color="#fff"/></Pressable>
                </View>
                )}

                {workStage === "scan" && (
                <View style={styles.panel}>
                  <Text style={styles.sectionTitle}>Scan sheets</Text>
                  <View style={styles.photoRow}>
                    <Pressable style={[styles.photoButton, sheetScanning && styles.photoButtonDisabled]} onPress={() => void scanSheetPhoto("camera")} disabled={sheetScanning}>
                      {sheetScanning ? <ActivityIndicator color={colors.green} size="small" /> : <Ionicons name="camera-outline" size={pulse?24:18} color={colors.green} />}
                      <Text style={styles.photoButtonText}>{sheetScanning ? "Scanning…" : "Camera"}</Text>
                    </Pressable>
                    <Pressable style={[styles.photoButton, sheetScanning && styles.photoButtonDisabled]} onPress={() => void scanSheetPhoto("library")} disabled={sheetScanning}>
                      <Ionicons name="images-outline" size={pulse?24:18} color={colors.green} />
                      <Text style={styles.photoButtonText}>Gallery</Text>
                    </Pressable>
                  </View>
                  {reports.length>0 && <Pressable onPress={()=>setScanStage(reports[0])} style={styles.historyButton}>
                    <Text style={styles.historyButtonText}>Scan results · {reports.length} {reports.length===1?"sheet":"sheets"}</Text>
                    <Ionicons name="chevron-forward" color={colors.brand} size={18}/>
                  </Pressable>}
                  <Text style={styles.manualEntryTitle}>Single label</Text>
                  {selectedRecipe.issue && <TextInput style={styles.input} value={batchId} onChangeText={setBatchId} placeholder="Batch reference" placeholderTextColor={colors.muted}/>}
                  <View style={styles.barcodeRow}>
                    <TextInput style={[styles.input, styles.barcodeInput]} value={barcode} onChangeText={setBarcode} keyboardType="number-pad" maxLength={13} placeholder="13-digit barcode" placeholderTextColor={colors.muted} />
                    <Pressable style={styles.cameraButton} onPress={() => void openCamera()}>
                      <Ionicons name="barcode-outline" size={20} color="#fff" />
                      <Text style={styles.cameraText}>Scan</Text>
                    </Pressable>
                  </View>
                  <Pressable style={styles.primaryButton} onPress={addLabel}>
                    <Ionicons name="add" size={18} color="#fff" />
                    <Text style={styles.primaryText}>Add label</Text>
                  </Pressable>
                  <View style={styles.intakeFooter}><Text style={styles.intakeCount}>{allEntries.length} labels · {papers.length} {papers.length===1?"paper":"papers"}</Text><Pressable style={styles.stageContinue} onPress={reviewRemaining}><Text style={styles.stageContinueText}>Review ({allEntries.filter(e=>!e.confirmed).length})</Text><Ionicons name="arrow-forward" size={17} color="#fff"/></Pressable></View>
                </View>
                )}

                {workStage === "summary" && (
                <Animated.View style={[styles.panel, { transform: [{ scale: totalsPulse }] }]}>
                  <View style={styles.panelHeader}>
                    <Text style={styles.sectionTitle}>Batch summary</Text>
                    <Text style={styles.count}>{papers.length} {papers.length===1?"paper":"papers"}</Text>
                  </View>
                  <View style={styles.notice}>
                    <Text style={[styles.noticeTitle,{color:canFinalize?colors.green:colors.amber}]}>
                      {auditStatus==="loading"?"Checking recent papers…":canFinalize?"Production checks passed":"Check before finishing"}
                    </Text>
                    <Text style={styles.recipeMeta}>{reports.length} sheets · {allEntries.filter(e=>e.confirmed).length}/{allEntries.length} confirmed</Text>
                    {audit.errors.map(error=><Text key={error} style={styles.errorText}>{error}</Text>)}
                    {!!(excluded.length+emptySheets.length) && <Text style={styles.errorText}>Check skipped labels and empty sheets above</Text>}
                    {warnings.map(w=><Text key={w} style={[styles.body,{color:colors.amber}]}>{w}</Text>)}
                    {!!warnings.length && !savedPaperId && <Pressable accessibilityRole="checkbox" accessibilityState={{checked:accepted===auditKey}}
                      style={styles.historyButton} onPress={()=>setAccepted(accepted===auditKey?"":auditKey)}>
                      <Ionicons name={accepted===auditKey?"checkbox":"square-outline"} size={20} color={colors.brand}/>
                      <Text style={styles.historyButtonText}>I checked these warnings</Text>
                    </Pressable>}
                    {!!reports.length && !savedPaperId && <Pressable style={styles.historyButton} onPress={()=>setScanStage(reports[0])}>
                      <Text style={styles.historyButtonText}>Inspect sheets</Text></Pressable>}
                  </View>
                  {papers.map(({recipe: selectedRecipe, totals, counts, entries: paperEntries}) => <View style={styles.paperBlock} key={selectedRecipe.id}>
                  <Text style={styles.recipeName}>{selectedRecipe.name}</Text>

                  {selectedRecipe.issue && <View style={styles.totalRow}>
                    <View style={{flex:1}}>
                      <Text style={styles.totalLabel}>{selectedRecipe.issue.name} · PLU {selectedRecipe.issue.code}</Text>
                      {totals.standaloneGrams > 0 && <Text style={styles.outputMeta}>
                        {totals.batches > 0 ? formatKg(totals.issueGrams - totals.standaloneGrams) + " kg paired + " : ""}
                        {formatKg(totals.standaloneGrams)} kg from outputs
                      </Text>}
                    </View>
                    <Text style={styles.totalValue}>{formatKg(totals.issueGrams)} kg</Text>
                  </View>}
                  {selectedRecipe.outputs.filter(output => counts[output.code] || (!automatic && selectedRecipe.issue)).map(output => (
                    <View style={styles.totalRow} key={output.code}>
                      <View style={{flex:1}}>
                        <Text style={styles.outputName}>{output.name}</Text>
                        <Text style={styles.outputMeta}>PLU {output.code} · {counts[output.code] ?? 0} {counts[output.code]===1?"label":"labels"}</Text>
                      </View>
                      <Text style={styles.totalValue}>{formatKg(totals?.outputGrams[output.code] ?? 0)} kg</Text>
                    </View>
                  ))}
                  {selectedRecipe.issue && <View style={styles.totalRow}><Text style={styles.totalLabel}>Wastage</Text><Text style={styles.totalValue}>{formatKg(totals?.wastageGrams ?? 0)} kg</Text></View>}
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>Output</Text><Text style={styles.totalValue}>{formatKg(totals?.finishedGrams ?? 0)} kg</Text></View>
                  {selectedRecipe.issue && <View style={styles.totalRow}><Text style={styles.totalLabel}>Output + waste</Text><Text style={styles.totalValue}>{formatKg((totals?.finishedGrams ?? 0) + (totals?.wastageGrams ?? 0))} kg</Text></View>}
                  <View style={styles.totalRow}><Text style={styles.totalLabel}>Value</Text><Text style={styles.totalValue}>{formatMoney(totals?.finishedValueFils ?? 0)} BD</Text></View>
                  <IssuePanel issues={totals.issues} entries={paperEntries} sheets={reports}
                    open={id=>{setSelectedId(selectedRecipe.id);setIssueId(id);}}/>
                  </View>)}
                  <View style={styles.paperActions}>
                    <Pressable style={[styles.paperActionPrimary, (!canFinalize || savingPaper || !!savedPaperId) && styles.actionDisabled]} onPress={() => void saveProductionPaper()} disabled={!canFinalize || savingPaper || !!savedPaperId}>
                      {savingPaper ? <ActivityIndicator color="#fff" size="small" /> : <Ionicons name="cloud-upload-outline" size={17} color="#fff" />}
                      <Text style={styles.paperActionPrimaryText}>{savedPaperId ? "Saved to cloud" : "Save " + papers.length + (papers.length===1 ? " paper":" papers")}</Text>
                    </Pressable>
                    <Pressable style={[styles.paperActionSecondary, !canFinalize && styles.actionDisabled]} onPress={() => void exportProductionPdf()} disabled={!canFinalize}>
                      <Ionicons name="document-text-outline" size={17} color={colors.green} />
                      <Text style={styles.paperActionSecondaryText}>Export PDF</Text>
                    </Pressable>
                  </View>
                  {savedPaperId ? <Pressable style={styles.stageBack} onPress={() => pulse ? startProduction() : setProductionStep("home")}><Text style={styles.stageBackText}>Start a new batch</Text></Pressable> :
                  <Pressable style={styles.stageBack} onPress={() => setWorkStage(pulse ? "details":"review")}><Ionicons name="arrow-back" size={16} color={colors.brand}/><Text style={styles.stageBackText}>{pulse?"Batch details":"Labels"}</Text></Pressable>}
                </Animated.View>
                )}

                {workStage === "review" && (
                <View style={styles.panel}>
                  <View style={styles.panelHeader}>
                    <Text style={styles.sectionTitle}>{focusedReport?"Sheet "+focusedReport.photoNumber:"Labels"}</Text>
                    {focusedReport ? <Pressable style={{paddingVertical:10}} onPress={()=>{setFocusSheet("");setLabelView(reviewTab(entries));}}>
                      <Text style={styles.historyButtonText}>All labels</Text>
                    </Pressable> : <Pressable disabled={sheetScanning} onPress={clearPaper}><Text style={styles.clearText}>Clear batch</Text></Pressable>}
                  </View>
                  <View style={{flexDirection:"row",gap:6,marginBottom:8}}>
                    {(["quick","list"] as const).map(view=><Pressable key={view} accessibilityRole="button"
                      accessibilityState={{selected:reviewMode===view}} onPress={()=>setReviewMode(view)}
                      style={[styles.labelQueueTab,reviewMode===view && styles.labelQueueTabActive,{flex:1,minHeight:44,flexDirection:"row",gap:5}]}>
                      <Ionicons name={view==="quick"?"scan-outline":"list-outline"} size={17} color={reviewMode===view?colors.brand:colors.muted}/>
                      <Text style={[styles.labelQueueTabText,reviewMode===view && styles.labelQueueTabTextActive]}>{view==="quick"?"Quick review":"List view"}</Text>
                    </Pressable>)}
                  </View>
                  {undoEntry && <Pressable accessibilityRole="button" style={styles.historyButton} onPress={()=>reopenLabel(undoEntry)}>
                    <Text style={styles.historyButtonText}>Undo last confirmation</Text>
                  </Pressable>}
                  {removed && <Pressable style={styles.historyButton} onPress={restoreRemovedLabel}><Text style={styles.historyButtonText}>Undo label removal</Text></Pressable>}
                  <View style={styles.labelQueueTabs}>
                    {([
                      { key: "review" as const, title: "Review", count: labelGroups.review.length },
                      { key: "unconfirmed" as const, title: "Pending", count: labelGroups.unconfirmed.length },
                      { key: "confirmed" as const, title: "Confirmed", count: labelGroups.confirmed.length }
                    ]).map(tab => (
                      <Pressable key={tab.key} accessibilityRole="tab" accessibilityState={{selected:labelView === tab.key}} onPress={() => setLabelView(tab.key)}
                        style={[styles.labelQueueTab, labelView === tab.key && styles.labelQueueTabActive]}>
                        <Text style={[styles.labelQueueTabText, labelView === tab.key && styles.labelQueueTabTextActive]}>{tab.title}</Text>
                        <Text style={[styles.queueCount,labelView===tab.key && styles.labelQueueTabTextActive]}>{tab.count}</Text>
                      </Pressable>
                    ))}
                  </View>
                  {!quickReviewOpen && (queueEntries.length === 0 ? <Text style={styles.emptyText}>No labels</Text> :
                    visibleLabels.length === 0 ? <Text style={styles.emptyText}>{labelView==="review"?"Review complete":"No labels here"}</Text> :
                    visibleLabels.map(item=>renderReviewItem(item)))}
                  <Pressable style={styles.stageContinue} onPress={() => setWorkStage(pulse ? "details":"summary")}><Text style={styles.stageContinueText}>{pulse?"Batch details":"Totals"}</Text><Ionicons name="arrow-forward" size={17} color="#fff"/></Pressable>
                </View>
                )}
              </>
            )}
          </>
        )}
        {!!learningNote && <Text style={styles.message}>{learningNote}</Text>}
        {!!message && <Text style={styles.message}>{message}</Text>}
      </ScrollView>
      {session && productionStep === "recipe" && loaded && (
        <View style={styles.actionDock}>
          {!!conflicts.length && <Text style={styles.errorText}>{automatic?"Choose paper for PLU ":"Duplicate PLU "}{conflicts.join(", ")}</Text>}
                    <Pressable disabled={!available || !chosen.length} style={[styles.primaryButton, styles.continueButton, (!available || !chosen.length) && {backgroundColor:pulse?colors.muted:"#615F58"}]} onPress={() => {
                      const start = () => {
                        setDraftId("draft-"+Date.now());setPaperDate(todayDate());setPaperReference("");setPaperStaff("");setAccepted("");setRemoved(null);setOffline([]);
                        setSelectedId(chosen[0].id); setReports([]); setEntries([]); setEmptySheets([]); setExcluded([]); setNextId(1); resetLabelFields();
                        setMessage(""); setSavedPaperId(null); setWorkStage(steps[0].key); setProductionStep("work");
                      };
                      start();
                    }}><Text style={styles.primaryText}>{automatic && chosen.length ? "Scan mixed sheets" : chosen.length ? (pulse?"Scan labels (":"Continue (") + chosen.length + ")" : "Select products or recipes"}</Text></Pressable>
        </View>
      )}

      {guided && <GuidedCamera cancel={()=>{setGuided(false);setSheetScanning(false);}}
        accept={photo=>{setGuided(false);setPhotoEditorAssets([photo]);}}/>}
      {photoEditorAssets.length > 0 && <SheetEditor photos={photoEditorAssets} cancel={cancelPhotoEditing}
        scan={(photos,deep) => { setPhotoEditorAssets([]); void processSheetAssets(photos,deep); }} />}

      {issueEntry && !editModalVisible && !scanStage && <Modal visible animationType="fade"
        onRequestClose={()=>setIssueId("")}>
        <SafeAreaProvider>
          <SafeAreaView style={{flex:1,backgroundColor:colors.canvas,paddingHorizontal:12}}>
            <View style={[styles.editHeader,{paddingHorizontal:0,paddingVertical:12,flexWrap:"wrap"}]}>
              <Pressable accessibilityRole="button" accessibilityLabel="Back to summary" hitSlop={10} onPress={()=>setIssueId("")}>
                <Ionicons name="arrow-back" size={24} color={colors.ink}/>
              </Pressable>
              <Text style={[styles.editTitle,{flex:1,fontSize:18}]}>Review label</Text>
              {issueSheet && <Pressable accessibilityRole="button" style={styles.historyButton}
                onPress={()=>{watching.current=false;setScanStage(issueSheet);}}>
                <Ionicons name="images-outline" size={16} color={colors.brand}/>
                <Text style={styles.historyButtonText}>View sheet {issueSheet.photoNumber}</Text>
              </Pressable>}
            </View>
            {renderReviewItem({entry:issueEntry,number:entries.findIndex(e=>e.id===issueId)+1},undefined,true,true)}
          </SafeAreaView>
        </SafeAreaProvider>
      </Modal>}

      {quickReviewOpen && <Modal visible animationType="fade" presentationStyle="fullScreen"
        statusBarTranslucent navigationBarTranslucent onRequestClose={closeQuickReview}>
        <SafeAreaProvider>
          <SafeAreaView style={{flex:1,backgroundColor:colors.canvas}}>
            {!!learningNote&&<Text style={styles.message}>{learningNote}</Text>}
            <QuickReviewQueue key={(quickSheet||"batch")+":"+priorityRow}
              items={quickItems} recipes={recipeMap}
              title={focusedReport?"Sheet "+focusedReport.photoNumber:"All products"}
              outsideCount={outsideCount} reviewRemaining={reviewRemaining}
              scanning={sheetScanning} close={closeQuickReview} done={closeQuickReview}
              undo={undoEntry?()=>reopenLabel(undoEntry):undefined}
              restoreRemoved={removed?restoreRemovedLabel:undefined}
              renderItem={(item,move)=>renderReviewItem(item,move,true)}/>
          </SafeAreaView>
        </SafeAreaProvider>
      </Modal>}

      <Modal visible={!!scanStage} animationType="fade" onRequestClose={cancelScan}>
        <View style={[styles.sheetScanScreen,{paddingTop:insets.top+14,paddingBottom:insets.bottom+16}]}>
          <View style={styles.sheetScanHeader}>
            <Text style={[styles.sheetScanTitle,{flex:1}]} numberOfLines={1} adjustsFontSizeToFit>Sheet {scanStage?.photoNumber} / {scanStage?.photoTotal}</Text>
            {scanStage && (scanStage.elapsed ?
              <Text style={styles.sheetScanSubtitle}>Scanned · {scanStage.elapsed}s</Text> :
              stopping?<Text style={styles.sheetScanSubtitle}>Cancelling…</Text>:<SheetClock start={scanStage.start}/>)}
            <Pressable accessibilityLabel={scanStage?.elapsed?"Close results":"Scan in background"} style={{padding:10,marginLeft:10}} onPress={cancelScan}>
              <Ionicons name="close" size={27} color="#fff" />
            </Pressable>
          </View>
          {scanStage && (
            <View style={styles.sheetScanBody}>
              <View
                key={scanStage.uri+scanStage.photoNumber}
                style={[styles.sheetImageFrame, { aspectRatio: scanStage.width / scanStage.height }]}
              >
              <ZoomSurface key={scanStage.sheetId} enabled={!!scanStage.elapsed}
                onLayout={setScanImageLayout} onTap={!savedPaperId && !retrying?(x,y)=>void recoverTap(x,y):undefined}>
                <Image source={{ uri: scanStage.uri }} style={StyleSheet.absoluteFillObject} resizeMode="contain"
                  onLoad={()=>setSheetImage({uri:scanStage.uri,failed:false})}
                  onError={()=>setSheetImage({uri:scanStage.uri,failed:true})}/>
                {(sheetImage.uri!==scanStage.uri || sheetImage.failed) && <View pointerEvents="none" style={[StyleSheet.absoluteFillObject,{justifyContent:"center",alignItems:"center"}]}>
                  {sheetImage.uri===scanStage.uri?<Text style={{color:"white"}}>Sheet image unavailable</Text>:<ActivityIndicator color="white"/>}
                </View>}
                {sheetMarkers.map(({index,mask})=>{
                  const d=scanStage.detections[index];
                  const active=scanStage.activeBarcode===d.barcode &&
                    scanStage.activeBounds?.x===d.bounds.x && scanStage.activeBounds?.y===d.bounds.y;
                  const {color}=scanColors[d.state];
                  return <Animated.View key={"mask-"+index} style={[styles.barcodeMask,{
                    left:mask.x,top:mask.y,width:mask.width,height:mask.height,
                    borderColor:color,backgroundColor:color+"30",borderStyle:d.state==="possible"?"dashed":"solid"
                  },active && {opacity:sheetMaskAnim,borderWidth:3}]}/>;
                })}
                {sheetMarkers.map(({index,number,badge})=>{
                  const d=scanStage.detections[index];
                  const {color}=scanColors[d.state];
                  return <View key={"number-"+index} accessible accessibilityLabel={`Label ${number} · ${d.reason}`}
                    style={[styles.barcodeMaskTag,{left:badge.x,top:badge.y,width:badge.width,height:badge.height,backgroundColor:color},
                      issueEntry?.sheetId===scanStage.sheetId && issueEntry.sheetOrder===number &&
                        {borderWidth:2,borderColor:"#fff",backgroundColor:"#70e8ff",transform:[{scale:1.35}]}]}>
                    <Text numberOfLines={1} adjustsFontSizeToFit style={styles.barcodeMaskText}>{number}</Text>
                  </View>;
                })}
                {!scanStage.elapsed && !scanStage.total && <Animated.View style={[styles.sheetScanLaser,{opacity:sheetMaskAnim,transform:[{translateY:sheetLaserY}]}]}/>}
              </ZoomSurface>
              </View>
              <View style={styles.legend}>
                {counters.map(state=>{
                  const {color,label}=scanColors[state];
                  const count=scanStage.counts[state];
                  const open=expandedStatus===state && count>0;
                  const title=state==="review"?"Review":label;
                  return <Pressable key={state} accessibilityRole="button" accessibilityLabel={title+" "+count}
                    accessibilityState={{expanded:open}} disabled={!scanStage.elapsed || !count}
                    onPress={()=>setExpandedStatus(open?null:state)}
                    style={[styles.legendItem,{borderColor:open?color:"transparent"}]}>
                    <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.counter,{color}]}>{count}</Text>
                    <Text numberOfLines={1} adjustsFontSizeToFit style={{color,fontSize:12,fontWeight:"600"}}>{title}</Text>
                  </Pressable>;
                })}
              </View>
              {scanStage.elapsed ? <>
                {expandedStatus && !!scanStage.counts[expandedStatus] &&
                  <ScrollView style={{width:"100%",maxHeight:78,flexGrow:0}}>
                    {scanStage.detections.map((d,i)=>d.dismissed || d.state!==expandedStatus?null:
                      <Text key={i} style={{color:scanColors[d.state].color,fontSize:13,lineHeight:20,marginBottom:4}}>
                        #{i+1} · {d.barcode || "Unreadable"} · {d.reason}
                      </Text>)}
                  </ScrollView>}
                {scanStage.metrics && <Text style={styles.sheetScanSubtitle}>{scanStage.metrics.mode==="fast"?"Fast · ":scanStage.metrics.mode==="deep"?"Deep · ":""}Detection {(scanStage.metrics.detectionMs/1000).toFixed(1)}s · Stickers {(scanStage.metrics.stickerCheckMs/1000).toFixed(1)}s · Labels {(scanStage.metrics.labelMs/1000).toFixed(1)}s · {scanStage.metrics.nativeReads} barcode passes</Text>}
                {scanStage.metrics?.labelOcrReads!==undefined && <Text style={styles.sheetScanSubtitle}>Label OCR {scanStage.metrics.labelOcrReads} · {((scanStage.metrics.labelOcrMs??0)/1000).toFixed(1)}s · Recovery {((scanStage.metrics.labelRecoveryMs??0)/1000).toFixed(1)}s</Text>}
                {scanStage.stickerCheckFailed && <Text style={{color:"#FFD052"}}>Sticker check unavailable · inspect sheet</Text>}
                <View style={styles.sheetTools}>
                  {scanStage.photoTotal>1 && <Pressable accessibilityLabel="Previous sheet" disabled={retrying || scanStage.photoNumber===1}
                    style={styles.reportButton} onPress={()=>(watching.current=false,setScanStage(reports[scanStage.photoNumber-2]))}>
                    <Ionicons name="chevron-back" size={20} color={scanStage.photoNumber===1?"#687689":"white"}/>
                  </Pressable>}
                  <Text style={styles.sheetHint} numberOfLines={2} adjustsFontSizeToFit>{retrying?"Checking sticker…":sheetScanning?"Scanning remaining sheets":!scanStage.total?"No barcodes found":
                    savedPaperId?"Scan results":scanStage.counts.possible?"Tap an orange sticker to fix it":"Tap an unmarked barcode to retry"}</Text>
                  {scanStage.photoTotal>1 && <Pressable accessibilityLabel="Next sheet" disabled={retrying || scanStage.photoNumber>=reports.length}
                    style={styles.reportButton} onPress={()=>(watching.current=false,setScanStage(reports[scanStage.photoNumber]))}>
                    <Ionicons name="chevron-forward" size={20} color={scanStage.photoNumber>=reports.length?"#687689":"white"}/>
                  </Pressable>}
                  {!savedPaperId && <Pressable accessibilityLabel="Remove this sheet" disabled={retrying || sheetScanning} style={styles.reportButton} onPress={()=>removeSheet(scanStage)}>
                    <Ionicons name="trash-outline" color="#FF919B" size={19}/>
                  </Pressable>}
                </View>
                <Pressable accessibilityRole="button" style={[styles.reviewSheet,{opacity:retrying ? 0.55 : 1}]} disabled={retrying}
                  onPress={()=>scanStage.pending && !savedPaperId ? reviewSheet(scanStage) : cancelScan()}>
                  <Text style={{color:"white",fontSize:17,fontWeight:"800"}}>{savedPaperId?"Done":scanStage.action}</Text>
                </Pressable>
              </> : <>
                <Text style={styles.sheetScanStatus}>{scanStage.retry ?? (scanStage.total ?
                  `Checking label ${scanStage.current} of ${scanStage.total}` : `Checking areas · ${scanStage.tile} / 9`)}</Text>
                <View style={styles.sheetScanProgressTrack} accessibilityRole="progressbar">
                  <View style={[styles.sheetScanProgressFill,{width:`${scanStage.total ? 25+75*scanStage.checked/scanStage.total : 25*scanStage.tile/9}%`}]}/>
                </View>
                <Pressable style={[styles.reviewSheet,{marginTop:9}]} onPress={cancelScan}>
                  <Text style={{color:"white",fontWeight:"700"}}>{reports.length?"Review completed sheets":"Continue in background"}</Text>
                </Pressable>
                <Pressable disabled={stopping} onPress={()=>{stopScan.current=true;setStopping(true);}} style={{padding:10}}><Text style={{color:"#FF919B",fontWeight:"700"}}>{stopping?"Stopping…":"Stop scan"}</Text></Pressable>
              </>}
            </View>
          )}
        </View>
      </Modal>

      <Modal visible={editModalVisible} animationType="slide" presentationStyle="fullScreen" onRequestClose={cancelLabelEdit}>
        <View style={[styles.editScreen,{paddingTop:insets.top+12,paddingBottom:insets.bottom}]}>
          <View style={styles.editHeader}>
            <Pressable onPress={cancelLabelEdit} hitSlop={10}><Ionicons name="arrow-back" size={24} color={colors.ink} /></Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.editTitle}>Edit production label</Text>
            </View>
          </View>
          <ScrollView contentContainerStyle={styles.editContent} keyboardShouldPersistTaps="handled">
            {editingEntry?.photoUri ? <Image source={{ uri: editingEntry.photoUri }} style={styles.editStickerPreview} resizeMode="contain" /> : null}
            <View style={styles.editInstructions}>
              <Ionicons name="information-circle-outline" size={20} color={colors.green} />
              <Text style={styles.editInstructionsText}>{editingEntry?.barcode}{editingTotal?" · Total "+editingTotal+" BD":""}</Text>
            </View>
            {editingEntry && <>
              {selectedRecipe && (editingRates.length > 1 || !!selectedRecipe.training?.[editingCode]?.length) && <>
                <Text style={styles.editFieldLabel}>Printed price · BD/kg</Text>
                <View style={{flexDirection:"row",flexWrap:"wrap",gap:8}}>
                  {editingRates.map(rate=>{
                    const value=formatMoney(rate.unitPriceFils);
                    const training=selectedRecipe.training?.[editingCode]?.some(v=>v.id===rate.id);
                    const picked=parseLabelAmount(unit)===rate.unitPriceFils;
                    return <Pressable key={rate.id} accessibilityRole="radio" accessibilityState={{checked:picked}}
                      style={[styles.confirmRate,picked && {backgroundColor:colors.greenSoft,borderColor:colors.green}]}
                      onPress={()=>{
                        const values=inferOutputValues(editingEntry.barcode,{
                          ...selectedRecipe,priceVersions:{[editingCode]:[rate]}
                        });
                        setUnit(value);
                        if(!weight.trim()&&!training)setWeight(values.weight);
                        setMessage(values.weight ? "" : "Check the printed weight for this price.");
                      }}>
                      <Text style={{color:picked?colors.green:colors.ink,fontWeight:"700"}}>{value}{training?" · Learning":""}</Text>
                    </Pressable>;
                  })}
                </View>
              </>}
              <Text style={styles.editFieldLabel}>Label weight (kg)</Text>
              <TextInput style={styles.input} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="Weight" placeholderTextColor={colors.muted} />
              <Text style={styles.editFieldLabel}>Unit price (BD/kg)</Text>
              <TextInput style={styles.input} value={unit} onChangeText={setUnit} keyboardType="decimal-pad" placeholder="Unit price" placeholderTextColor={colors.muted} />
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
        <View style={[styles.cameraScreen,{paddingTop:insets.top+12,paddingBottom:insets.bottom}]}>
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
            <Pressable style={styles.cancelCamera} onPress={() => setCameraOpen(false)}><Text style={styles.cancelText}>Cancel scanning</Text></Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const getStyles=screenStyles(({colors,spacing,radius,type,pulse})=>StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.canvas },
  reloadButton: { width:44, height:44, alignItems:"center", justifyContent:"center", ...(pulse ? {backgroundColor:colors.blueSoft,width:42,height:42,borderRadius:14,alignItems:'center',justifyContent:'center'} as const : {}) },
  launch: { flexDirection:"row", alignItems:"center", gap:12, padding:16, borderRadius:12, backgroundColor:colors.brand },
  launchTitle: { color:"#fff", fontSize:16, fontWeight:"800" },
  menuRow: { flexDirection:"row", alignItems:"center", gap:12, minHeight:58, padding:14, borderRadius:10, borderWidth:1, borderColor:colors.line, backgroundColor:colors.surface, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },
  picked: { borderColor:colors.green, backgroundColor:colors.greenSoft, ...(pulse ? {backgroundColor:colors.greenSoft,borderWidth:1.5} as const : {}) },
  groupLabel: { color:colors.muted, fontSize:11, fontWeight:"800", letterSpacing:1.3, marginTop:16, marginBottom:2 },
  setupBox: { marginTop:4, paddingHorizontal:14, paddingVertical:6, borderRadius:10, borderColor:colors.line, borderWidth:1, backgroundColor:colors.surface, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },
  navRow: { flexDirection:"row", justifyContent:"space-between", alignItems:"center", minHeight:44, gap:8 },
  productLink: { flexDirection:"row", alignItems:"center", minHeight:48, borderTopWidth:1, borderTopColor:colors.line, marginTop:5, ...(pulse ? {borderRadius:12} as const : {}) },
  actionDock: { paddingHorizontal:16, paddingVertical:10, backgroundColor:colors.surface, borderTopColor:colors.line, borderTopWidth:1, ...(pulse ? {borderTopLeftRadius:20,borderTopRightRadius:20} as const : {}) },
  continueButton: { marginTop:0, borderRadius:9, paddingHorizontal:10, paddingVertical:10, ...(pulse ? {borderRadius:15,minHeight:49} as const : {}) },
  workflowRail: { flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.ink, marginBottom: 16, backgroundColor: colors.surface, ...(pulse ? {backgroundColor:colors.blueSoft,borderTopWidth:0,borderBottomWidth:0,borderRadius:18,padding:4,gap:3} as const : {}) },
  workflowStep: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 6, gap: 3, ...(pulse ? {borderRadius:12,minHeight:44,flexDirection:"row"} as const : {}) },
  workflowStepActive: { backgroundColor: colors.brand },
  workflowStepDivider: { borderRightWidth: 1, borderRightColor: colors.line, ...(pulse ? {borderRightWidth:0} as const : {}) },
  workflowNumber: { color: colors.muted, fontFamily: type.mono, fontSize: 9, ...(pulse ? {fontSize:10} as const : {}) },
  workflowLabel: { color: colors.ink, fontSize: 10, fontWeight: "800", ...(pulse ? {fontSize:12} as const : {}) },
  workflowTextActive: { color: "#FFFFFF" },
  stageContinue: { minHeight: 47, backgroundColor: colors.brand, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: 14, marginTop: 16, ...(pulse ? {borderRadius:15,minHeight:49} as const : {}) },
  stageContinueText: { color: "#FFFFFF", fontSize: 12, fontWeight: "800", ...(pulse ? {fontSize:15} as const : {}) },
  stageBack: { flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 12, marginTop: 5 },
  stageBackText: { color: colors.brand, fontSize: 11, fontWeight: "800" },
  timing: {color:colors.green,fontVariant:["tabular-nums"],fontSize:12,fontWeight:"700",marginVertical:8,lineHeight:18},
  intakeFooter: { borderTopWidth: 1, borderTopColor: colors.line, marginTop: 15, paddingTop: 12 },
  intakeCount: { color: colors.muted, fontSize: 10, fontWeight: "800" },
  masthead: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 12, ...(pulse ? {borderBottomWidth:0,paddingBottom:16} as const : {}) },
  mastheadRule: { height: 2, backgroundColor: colors.ink, marginBottom: 12, ...(pulse ? {display:'none'} as const : {}) },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 44 },
  eyebrow: { color: colors.brand, fontSize: 8, fontWeight: "900", letterSpacing: 1.2, marginBottom: 3, ...(pulse ? {fontSize:10,letterSpacing:1.6} as const : {}) },
  headingCopy: { flex: 1 },
  title: { color: colors.ink, fontFamily: type.display, fontSize: 25, lineHeight: 30, fontWeight: "700", ...(pulse ? {fontWeight:'800',letterSpacing:-0.7,fontSize:25,lineHeight:31} as const : {}) },
  panel: { backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: colors.brand, borderRadius: 0, padding: 14, marginBottom: 15, ...(pulse ? {borderRadius:18,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,borderLeftWidth:1,borderLeftColor:colors.line} as const : {}) },
  panelHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 13 },
  sectionTitle: { color: colors.ink, fontFamily: type.display, fontSize: 18, fontWeight: "700" },
  body: { color: colors.muted, fontSize: 12, lineHeight: 19, marginTop: 7, marginBottom: 12 },
  notice: { backgroundColor: colors.amberSoft, padding: 16, borderRadius: radius.lg, ...(pulse ? {borderRadius:12} as const : {}) },
  noticeTitle: { color: colors.ink, fontWeight: "700", fontSize: 14 },
  input: { minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: 0, paddingHorizontal: 12, color: colors.ink, fontSize: 14, marginTop: 9, backgroundColor: pulse ? colors.surface : "#FFFDF7", ...(pulse ? {borderRadius:14,minHeight:50,backgroundColor:colors.canvas,borderColor:colors.line} as const : {}) },
  primaryButton: { minHeight: 48, borderRadius: 9, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, marginTop: 12, ...(pulse ? {borderRadius:15,minHeight:49} as const : {}) },
  primaryText: { flexShrink:1, textAlign:"center", color: "#fff", fontWeight: "700", fontSize: 14, ...(pulse ? {fontSize:15} as const : {}) },
  recipeList: { gap: 10 },
  historyButton: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 8, borderRadius: radius.md, backgroundColor: colors.greenSoft },
  historyButtonText: { flexShrink:1, color: colors.green, fontSize: 12, fontWeight: "800" },
  backStep: { minHeight:44, flexDirection: "row", alignItems: "center", gap: 6 },
  emptyRecipe: { paddingTop: 8 },
  manualEntryTitle: { color: colors.ink, fontSize: 12, fontWeight: "800", marginTop: 16, marginBottom: 4 },
  recipeOption: { flexDirection: "row", alignItems: "center", padding: 13, borderRadius: 0, borderWidth: 0, borderBottomWidth: 1, borderColor: colors.line, backgroundColor: colors.surface },
  recipeName: { color: colors.ink, fontSize: 15, fontWeight: "700" },
  recipeMeta: { color: pulse ? colors.muted : "#58574F", fontSize: 12, lineHeight: 17, marginTop: 4 },
  barcodeRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  barcodeInput: { flex: 1 },
  photoRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  photoButton: { flex: 1, minHeight: 44, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.greenSoft, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 8, ...(pulse ? {minHeight:68,flexDirection:'column',borderRadius:14,borderWidth:0} as const : {}) },
  photoButtonDisabled: { opacity: 0.6 },
  photoButtonText: { color: colors.green, fontSize: 11, fontWeight: "700", ...(pulse ? {fontSize:14} as const : {}) },
  cameraButton: { marginTop: 9, backgroundColor: colors.brand, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.md, flexDirection: "row", alignItems: "center", gap: 6 },
  cameraText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  helper: { color: colors.muted, fontSize: 11, lineHeight: 17, marginTop: 10 },
  count: { color: colors.muted, fontSize: 11, fontWeight: "600" },
  paperActions: { flexDirection: "row", gap: 8, marginTop: 15 },
  paperActionPrimary: { flex: 1, minHeight: 46, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 10, ...(pulse ? {borderRadius:15,minHeight:49} as const : {}) },
  paperActionPrimaryText: { color: "#fff", fontSize: 12, fontWeight: "700" },
  paperActionSecondary: { flex: 1, minHeight: 46, borderRadius: radius.md, backgroundColor: colors.greenSoft, borderWidth: 1, borderColor: colors.line, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7, paddingHorizontal: 10, ...(pulse ? {borderRadius:15,minHeight:49} as const : {}) },
  paperActionSecondaryText: { color: colors.green, fontSize: 12, fontWeight: "700" },
  actionDisabled: { opacity: 0.45 },
  paperBlock: { marginBottom:18,paddingTop:8,borderTopWidth:1,borderTopColor:colors.line },
  outputName: { fontSize:13,color:colors.ink,fontWeight:"600",lineHeight:18 },
  outputMeta: { fontSize:11,color:colors.muted,marginTop:2 },
  totalRow: { alignItems:"center",flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  totalLabel: { color: colors.muted, fontSize: 12, flex: 1 },
  totalValue: { color: colors.ink, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"], ...(pulse ? {fontSize:15} as const : {}) },
  errorText: { color: colors.danger, fontSize: 11, lineHeight: 16, marginTop: 5 },
  emptyText: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  clearText: { color: colors.danger, fontSize: 12, fontWeight: "700" },
  labelQueueTabs: { flexDirection:"row",gap:3,backgroundColor:colors.canvas,padding:3,borderRadius:radius.md,marginBottom:8 },
  labelQueueTab: { flex:1,minHeight:48,justifyContent:"center",alignItems:"center",borderRadius:radius.sm },
  labelQueueTabActive: { backgroundColor:colors.brand },
  labelQueueTabText: { textAlign:"center", color: colors.muted, fontSize: 11, fontWeight: "700" },
  labelQueueTabTextActive: { color:"#fff" },
  queueCount: { color:colors.ink,fontWeight:"800",fontSize:15,fontVariant:["tabular-nums"] },
  message: { color: colors.green, fontSize: 12, lineHeight: 18, paddingHorizontal: 3, marginBottom: 12 },
  sheetScanScreen: { flex: 1, backgroundColor: "#0c1727", paddingTop: Platform.OS === "android" ? 38 : 54 },
  sheetScanHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingBottom: 16 },
  sheetScanTitle: { color: "#fff", fontSize: 18, fontWeight: "800" },
  sheetScanSubtitle: { color: "#B9C9BE", fontSize: 12, marginTop: 5 },
  sheetScanBody: { flex: 1, paddingHorizontal: 14, justifyContent: "center", alignItems: "center" },
  sheetImageFrame: { position: "relative", width:"100%", flexShrink:1, overflow: "hidden", borderRadius: 14, backgroundColor: "#182b43" },
  barcodeMask:{position:"absolute",borderWidth:2,borderRadius:4},
  barcodeMaskTag:{position:"absolute",alignItems:"center",justifyContent:"center",borderRadius:5,borderWidth:1,borderColor:"#091722",zIndex:2},
  barcodeMaskText:{fontSize:12,fontWeight:"900",color:"#091722",includeFontPadding:false},
  legend:{width:"100%",flexDirection:"row",gap:6,marginTop:13,marginBottom:8},
  legendItem:{flex:1,minWidth:0,alignItems:"center",paddingVertical:9,paddingHorizontal:2,gap:2,borderRadius:12,borderWidth:1,backgroundColor:"#203247"},
  counter:{fontWeight:"800",fontSize:25,fontVariant:["tabular-nums"]},
  sheetTools:{width:"100%",flexDirection:"row",gap:6,alignItems:"center",marginBottom:9},
  sheetHint:{flex:1,textAlign:"center",fontSize:12,color:"#C3D2E2"},
  reviewSheet:{width:"100%",minHeight:54,borderRadius:14,backgroundColor:"#087660",alignItems:"center",justifyContent:"center"},
  reportButton:{backgroundColor:"#203247",borderRadius:12,minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"},
  sheetScanLaser: { position: "absolute", top: 0, left: 0, right: 0, height: 3, backgroundColor: "#35E68B", shadowColor: "#35E68B", shadowOpacity: 1, shadowRadius: 10, elevation: 5 },
  sheetScanStatus: { color: "#fff", fontSize: 14, fontWeight: "700", textAlign: "center", marginTop: 20 },
  sheetScanProgressTrack: { width: "100%", height: 6, borderRadius: 6, backgroundColor: "#34443A", marginTop: 18, overflow: "hidden" },
  sheetScanProgressFill: { height: 6, borderRadius: 6, backgroundColor: "#35E68B" },
  confirmRate: {minHeight:44,paddingHorizontal:14,justifyContent:"center",borderWidth:1,borderColor:colors.line,borderRadius:radius.sm,backgroundColor:colors.surface},
  editScreen: { flex: 1, backgroundColor: colors.canvas, paddingTop: Platform.OS === "android" ? 36 : 54 },
  editHeader: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  editTitle: { color: colors.ink, fontFamily: type.display, fontSize: 21, fontWeight: "700" },
  editContent: { padding: spacing.lg, paddingBottom: 40 },
  editStickerPreview: { width: "100%", height: 190, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, marginBottom: 14 },
  editInstructions: { flexDirection: "row", gap: 9, padding: 13, borderRadius: radius.md, backgroundColor: colors.greenSoft, marginBottom: 12, alignItems: "flex-start" },
  editInstructionsText: { flex: 1, color: colors.ink, fontSize: 12, lineHeight: 18 },
  editFieldLabel: { color: colors.ink, fontSize: 12, fontWeight: "700", marginTop: 11 },
  editActions: { flexDirection: "row", gap: 10, marginTop: 20 },
  editCancelButton: { flex: 1, minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  editCancelText: { color: colors.ink, fontSize: 13, fontWeight: "700" },
  editSaveButton: { flex: 1.4, minHeight: 48, borderRadius: radius.md, backgroundColor: colors.brand, alignItems: "center", justifyContent: "center" },
  editSaveText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  editError: { color: colors.danger, fontSize: 12, marginTop: 12 },
  cameraScreen: { flex: 1, backgroundColor: "#0c1727", paddingTop: Platform.OS === "android" ? 38 : 54 },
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
  cancelCamera: { paddingHorizontal: 20, paddingVertical: 12, borderRadius: 14, backgroundColor: "#263C31", marginTop: 16 },
  cancelText: { color: "#fff", fontWeight: "700" },
}));
