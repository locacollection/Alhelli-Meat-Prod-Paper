import {applyOrderMessage} from "../../lib/order-message-import";
import {prepareOrderImport} from "../../lib/order-import";
import {AlhelliSeal} from "../../components/AlhelliSeal";
import {useCallback,useEffect,useRef,useState} from "react";
import {ActivityIndicator,Alert,AppState,Keyboard,Linking,Modal,Pressable,ScrollView,Share,StyleSheet,Text,TextInput,View} from "react-native";
import {inLane,lanes,type Lane} from "../../lib/shift";
import {useFocusEffect,useLocalSearchParams} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {SafeAreaProvider,SafeAreaView,useSafeAreaInsets} from "react-native-safe-area-context";
import {screenStyles,useAppearance} from "../../providers/appearance";
import {OrderCalendar,StockMovementView,SupplierStatisticsView,WeeklyReportView} from "../../components/OrderAnalyticsViews";
import {OrderDeliveryHistory,RecommendedOrders} from "../../components/OrderInsights";
import {OrderStockChecks} from "../../components/OrderStockChecks";
import {OrderProductEditor} from "../../components/OrderProductEditor";
import {OrderFormatEditor,OrderMessageText} from "../../components/OrderFormatEditor";
import {bahrainDate,blankOrderData,buildOrderMessage,cleanOrderInput,copyPreviousRequests,deleteOrderFromHistory,deliveryChecks,displayOrderDate,displayUnit,fieldKey,fieldsFor,
  markOrderShare,orderStatus,previousOrder,productsForOrder,putOrderProduct,quantity,replaceOrderCatalog,saveOrderValues,setOrderDisplayUnit,setOrderPlanningValue,shareOrderText,stockChecks,whatsappOrderUrl,
  type DailyOrder,type OrderData,type OrderFormat,type OrderProduct,type OrderUnit,type OrderValues} from "../../lib/meat-order";
import {monthForOrderDate,shiftOrderDate,smartOrderRecommendations,stockMovementsForData,supplierStatistics,weeklyOrderReport} from "../../lib/order-analytics";
import {loadOrders,storeOrders} from "../../lib/order-storage";

const empty:OrderValues={};

export default function OrdersScreen(){
  const {mode,colors}=useAppearance(),s=styles(mode),insets=useSafeAreaInsets();
  const [today,setToday]=useState(bahrainDate);
  const [data,setData]=useState<OrderData>(blankOrderData);
  const dataRef=useRef<OrderData>(data);
  const {book,products:catalogueProducts}=data;
  const [editingDate,setEditingDate]=useState<string|null>(null);
  const formDate=editingDate&&book[editingDate]?editingDate:today;
  const archived=formDate!==today;
  const products=productsForOrder(data,formDate);
  const shift=mode==="shift";
  const [lane,setLane]=useState<Lane>("Receive"),[more,setMore]=useState(false);
  const activeLane=shift?lane:"All";
  const orderFields=fieldsFor(products).filter(f=>inLane(activeLane,f));
  const intent=useLocalSearchParams<{task?:string;stamp?:string;date?:string}>();
  const handled=useRef("");
  function goLane(next:Lane){
    Keyboard.dismiss();setLane(next);setMore(false);scroll.current?.scrollTo({y:0,animated:false});
  }
  const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState(false);
  const [saving,setSaving]=useState(false),[saveError,setSaveError]=useState(false);
  const [attempted,setAttempted]=useState(false),[history,setHistory]=useState(false);
  const [catalogue,setCatalogue]=useState(false);
  const [stockDate,setStockDate]=useState<string|null>(null);
  const [insightTab,setInsightTab]=useState<"stock"|"movement"|"delivery"|"supplier"|"recommended"|"weekly">("stock");
  const [smartMode,setSmartMode]=useState(true);
  const [batch,setBatch]=useState<string|null>(null);
  const [historyMonth,setHistoryMonth]=useState(()=>monthForOrderDate(today));
  const [reportEnd,setReportEnd]=useState(today),[supplierEnd,setSupplierEnd]=useState(today);
  function openInsights(){Keyboard.dismiss();setInsightTab("stock");setStockDate(today);setReportEnd(today);setSupplierEnd(today);}
  function openHistoryInsights(date:string){
    setHistory(false);setInsightTab("movement");setStockDate(date);setSupplierEnd(date);setReportEnd(date);
  }
  const [editing,setEditing]=useState<OrderProduct|null|undefined>(undefined);
  const [preview,setPreview]=useState<DailyOrder|null>(null);
  const [formatting,setFormatting]=useState(false);
  const [sharing,setSharing]=useState(false);
  const shareBusy=useRef(false);
  const pending=useRef<Promise<void>>(Promise.resolve());
  const revision=useRef(0);
  const scroll=useRef<ScrollView>(null);
  const inputs=useRef<Record<string,TextInput|null>>({});
  const offsets=useRef<Record<string,number>>({});
  const values=book[formDate]?.values??empty;
  const status=orderStatus(values,products);
  const previous=previousOrder(book,today);
  const checks=stockChecks(book,formDate,values,products);
  const checksById=new Map(checks.map(check=>[check.product.id,check.status]));
  const reviewCount=checks.filter(check=>check.status==="review").length;
  const stockDates=[today,...Object.keys(book).filter(date=>date<today).sort((a,b)=>b.localeCompare(a))];
  const viewedDate=stockDate??today;
  const viewedChecks=viewedDate===formDate?checks:stockChecks(book,viewedDate,book[viewedDate]?.values??empty,productsForOrder(data,viewedDate));
  const viewedDeliveries=stockDate!==null&&insightTab==="delivery"?deliveryChecks(book,viewedDate,productsForOrder(data,viewedDate)):[];
  const recommendations=stockDate!==null&&insightTab==="recommended"?smartOrderRecommendations(data,today,smartMode):[];
  const movement=stockDate!==null&&insightTab==="movement"?stockMovementsForData(data,viewedDate,productsForOrder(data,viewedDate)):[];
  const supplier=stockDate!==null&&insightTab==="supplier"?supplierStatistics(book,supplierEnd):null;
  const weekly=stockDate!==null&&insightTab==="weekly"?weeklyOrderReport(data,reportEnd):null;
  const todayShare=data.shares?.[formDate],previewShare=preview?data.shares?.[preview.date]:undefined;
  const oldest=Object.keys(book).sort()[0]??today;
  const reportPeriod=(end:string,setEnd:(date:string)=>void,days:number)=>({
    previous:()=>setEnd(shiftOrderDate(end,-days)),next:()=>{const next=shiftOrderDate(end,days);setEnd(next>today?today:next);},
    canPrevious:shiftOrderDate(end,1-days)>oldest,canNext:end<today
  });
  const previewReview=preview?stockChecks(book,preview.date,preview.values,preview.products).filter(check=>check.status==="review").length:0;
  const generated=preview?buildOrderMessage(preview.date,preview.values,preview.products,data.format,preview.imported):"";
  const message=generated;

  const refreshDay=useCallback(()=>setToday(bahrainDate()),[]);
  useFocusEffect(useCallback(()=>{
    refreshDay();
    const timer=setInterval(refreshDay,15000);
    const foreground=AppState.addEventListener("change",state=>{if(state==="active")refreshDay();});
    return ()=>{clearInterval(timer);foreground.remove();};
  },[refreshDay]));
  useEffect(()=>{setAttempted(false);setPreview(null);setStockDate(null);setHistoryMonth(monthForOrderDate(today));setReportEnd(today);setSupplierEnd(today);},[today]);
  useEffect(()=>{
    if(loading||loadError||!intent.stamp||intent.stamp===handled.current)return;
    handled.current=intent.stamp;
    if(intent.task==="today"){showForm(today);goLane("Receive");}
    if(intent.task==="history"){
      const date=intent.date;
      if(date&&book[date])openHistoryOrder(date);
      else {setHistoryMonth(monthForOrderDate(date&&/^\d{4}-\d{2}-\d{2}$/.test(date)?date:today));setHistory(true);}
    }
  },[loading,loadError,intent.stamp,today]);
  async function load(){
    setLoading(true);setLoadError(false);
    try{const stored=await loadOrders();dataRef.current=stored;setData(stored);}
    catch{setLoadError(true);}
    finally{setLoading(false);}
  }
  useEffect(()=>{void load();},[]);
  function persist(next:OrderData){
    const sequence=++revision.current;
    dataRef.current=next;setData(next);setSaving(true);setSaveError(false);
    const task=storeOrders(next);
    pending.current=task;
    void task.then(()=>{
      if(revision.current===sequence){setSaving(false);setSaveError(false);}
    },()=>{
      if(revision.current===sequence){setSaving(false);setSaveError(true);}
    });
  }
  function update(next:OrderValues,target=formDate){
    const actual=bahrainDate();
    if(actual!==today){
      refreshDay();
      Alert.alert("New day","Today's order is ready. Enter the new quantities.");
      return;
    }
    const current=dataRef.current;
    persist({...current,book:saveOrderValues(current.book,target,next,productsForOrder(current,target))});
  }
  function edit(key:string,value:string){
    const next={...(dataRef.current.book[formDate]?.values??empty),[key]:cleanOrderInput(value)};
    update(next);
  }
  function editPlanning(key:string,kind:"target"|"count",value:string){
    if(bahrainDate()!==today){refreshDay();return;}
    persist(setOrderPlanningValue(dataRef.current,today,key,kind,value));
  }
  function useRecommendation(key:string){
    Keyboard.dismiss();
    if(bahrainDate()!==today){refreshDay();return;}
    const live=dataRef.current,row=smartOrderRecommendations(live,today,smartMode).find(r=>r.key===key);
    if(!row||row.recommended===null)return;
    const field=fieldKey(row.product.id,row.field.id);
    const apply=()=>{
      if(bahrainDate()!==today){refreshDay();return;}
      const latest=dataRef.current,current=smartOrderRecommendations(latest,today,smartMode).find(r=>r.key===key);
      if(!current||current.recommended===null)return;
      update({...latest.book[today]?.values,[field]:String(current.recommended)},today);
    };
    const existing=live.book[today]?.values[field];
    if(existing?.trim()&&quantity(existing,row.field.unit)!==row.recommended){
      Alert.alert("Replace order quantity?","Use "+row.recommended+" "+row.field.unit+" for "+row.product.name+"?",[
        {text:"Cancel",style:"cancel"},{text:"Use recommendation",onPress:apply}
      ]);
    }else apply();
  }
  function changeDisplayUnit(product:OrderProduct){
    const selected:OrderUnit=displayUnit(product)==="kg"?"pcs":"kg";
    const key=fieldKey(product.id,"display");
    const apply=()=>{
      if(bahrainDate()!==today){refreshDay();return;}
      const live=dataRef.current;
      persist(setOrderDisplayUnit(live,formDate,product.id,selected));
    };
    const value=dataRef.current.book[formDate]?.values[key];
    if(value?.trim() && quantity(value,displayUnit(product))!==0){
      Alert.alert("Change display unit?","The existing display balance will be cleared. Enter the new "+selected+" quantity.",[
        {text:"Cancel",style:"cancel"},{text:"Change to "+selected,onPress:apply}
      ]);
    }else apply();
  }
  function usePrevious(){
    if(!previous)return;
    Alert.alert("Use previous order?","Copy requested quantities from "+displayOrderDate(previous.date)+". Today's received quantities and balances stay unchanged.",[
      {text:"Cancel",style:"cancel"},{text:"Copy requests",onPress:()=>{
        const live=dataRef.current;
        update(copyPreviousRequests(live.book[today]?.values??empty,previous,productsForOrder(live,today)));
      }}
    ]);
  }
  function saveProduct(product:OrderProduct){
    const current=dataRef.current;
    const next=putOrderProduct(current.products,product);
    const apply=()=>{
      const live=dataRef.current;
      const date=bahrainDate();
      persist(replaceOrderCatalog(live,date,putOrderProduct(live.products,product)));
      refreshDay();setEditing(undefined);
    };
    const existing=current.book[today]?.values??empty;
    const kept=replaceOrderCatalog(current,today,next).book[today]?.values??empty;
    if(Object.keys(existing).some(k=>existing[k]?.trim() && kept[k]===undefined)){
      Alert.alert("Update product?","Changing a unit or order type clears the affected quantities for today only. Saved orders stay unchanged.",[
        {text:"Cancel",style:"cancel"},{text:"Update",onPress:apply}
      ]);
    }else apply();
  }
  function removeProduct(product:OrderProduct){
    if(dataRef.current.products.length<=1){Alert.alert("Keep one product","Add another order product first.");return;}
    Alert.alert("Remove "+product.name+"?","This removes the product and its quantities from today and future orders. Older orders stay in history.",[
      {text:"Cancel",style:"cancel"},{text:"Remove",style:"destructive",onPress:()=>{
        const live=dataRef.current;
        persist(replaceOrderCatalog(live,bahrainDate(),live.products.filter(p=>p.id!==product.id)));
        refreshDay();setEditing(undefined);
      }}
    ]);
  }
  function closeCatalogue(){
    if(editing!==undefined)setEditing(undefined);
    else setCatalogue(false);
  }
  function reset(){
    Alert.alert("Clear today's order?","All entered quantities for today will be cleared. Previous orders stay saved.",[
      {text:"Cancel",style:"cancel"},{text:"Clear",style:"destructive",onPress:()=>{update({});setAttempted(false);}}
    ]);
  }
  function saveFormat(format:OrderFormat){
    persist({...dataRef.current,format});
    setFormatting(false);
  }
  function showPreview(entry:DailyOrder){
    setPreview(entry);
  }
  function closePreview(){
    setPreview(null);
  }
  function showForm(date:string){
    goLane("All");
    Keyboard.dismiss();setHistory(false);closePreview();setAttempted(false);
    setEditingDate(date===today?null:date);
    scroll.current?.scrollTo({y:0,animated:false});
  }
  function editSaved(date:string){
    if(date===today){showForm(date);return;}
    Alert.alert("Edit "+displayOrderDate(date)+"?","Changes save automatically to this date and update Analytics.",[
      {text:"Cancel",style:"cancel"},{text:"Edit order",onPress:()=>showForm(date)}
    ]);
  }
  function openPreview(){
    Keyboard.dismiss();
    if(bahrainDate()!==today){refreshDay();return;}
    const current=dataRef.current;
    const draft=current.book[formDate]?.values??empty;
    const actualProducts=productsForOrder(current,formDate);
    const check=orderStatus(draft,actualProducts);
    if(!check.ready){
      if(activeLane!=="All"&&!orderFields.some(f=>f.key===check.invalid[0])){
        goLane("All");setAttempted(true);
        requestAnimationFrame(()=>inputs.current[check.invalid[0]]?.focus());return;
      }
      setAttempted(true);
      const first=check.invalid[0];
      scroll.current?.scrollTo({y:Math.max(0,(offsets.current[first.split(":")[0]]??0)-8),animated:true});
      inputs.current[first]?.focus();
      return;
    }
    const updated=saveOrderValues(current.book,formDate,draft,actualProducts);
    persist({...current,book:updated});
    showPreview(updated[formDate]);
  }
  function deleteHistory(entry:DailyOrder){
    Alert.alert("Delete order?","Permanently remove "+displayOrderDate(entry.date)+" from local history, stock reports and delivery statistics? WhatsApp messages are not deleted.",[
      {text:"Cancel",style:"cancel"},{text:"Delete",style:"destructive",onPress:()=>{
        const live=dataRef.current,next=deleteOrderFromHistory(live,entry.date);
        if(next!==live)persist(next);
        if(entry.date===formDate){setAttempted(false);setEditingDate(null);}
        if(preview?.date===entry.date)closePreview();
      }}
    ]);
  }
  function reviewImport(){
    Keyboard.dismiss();
    const current=dataRef.current;
    try{
      if(batch?.trim()&&!batch.trim().startsWith("SEEF1")){
        const {date,next,replacing}=applyOrderMessage(current,batch,bahrainDate());
        const entry=next.book[date];
        Alert.alert((replacing?"Replace saved order for ":"Save order for ")+displayOrderDate(date)+"?",
          (replacing?"This replaces all quantities for this date.\n\n":"")+buildOrderMessage(date,entry.values,entry.products),[
          {text:"Cancel",style:"cancel"},
          {text:replacing?"Replace":"Save",style:replacing?"destructive":"default",onPress:()=>{
            if(current!==dataRef.current){Alert.alert("History changed","Review the import again.");return;}
            persist(next);setBatch(null);showForm(date);
          }}
        ]);
        return;
      }
      const {next,added,skipped,missing}=prepareOrderImport(current,batch??"",bahrainDate());
      if(!added.length){Alert.alert("Already saved","All dates are in Order history.");return;}
      const details=["Add "+added.map(displayOrderDate).join(", "),
        skipped.length?"Keep existing "+skipped.map(displayOrderDate).join(", "):"",
        missing.length?"Unknown quantities\n"+missing.join("\n"):""].filter(Boolean).join("\n\n");
      Alert.alert("Import "+added.length+" orders?",details,[
        {text:"Cancel",style:"cancel"},
        {text:"Import",onPress:()=>{
          if(current!==dataRef.current){Alert.alert("History changed","Review the import again.");return;}
          persist(next);
          setHistoryMonth(monthForOrderDate(added[added.length-1]));
          setBatch(null);
          void pending.current.then(()=>Alert.alert("Saved to Order history",added.length+" orders added. "+skipped.length+" skipped."),()=>Alert.alert("Import not saved","Use Retry save in Order history."));
        }}
      ]);
    }catch(error){Alert.alert("Check order block",error instanceof Error?error.message:"Invalid orders");}
  }
  function openHistoryOrder(date:string){
    const entry=dataRef.current.book[date];
    if(!entry)return;
    if(!orderStatus(entry.values,entry.products).ready){editSaved(date);return;}
    setHistory(false);showPreview(entry);
  }
  function requestShare(entry:DailyOrder){
    if(shareBusy.current||sharing)return;
    const mark=dataRef.current.shares?.[entry.date];
    if(mark){
      Alert.alert("Share this order again?","Sharing was already opened "+mark.count+(mark.count===1?" time":" times")+" for this date. The app cannot confirm whether a WhatsApp message was sent.",[
        {text:"Cancel",style:"cancel"},{text:"Share again",onPress:()=>void share(entry)}
      ]);
    }else void share(entry);
  }
  async function share(entry:DailyOrder){
    if(shareBusy.current||sharing)return;
    if(entry.date===today && bahrainDate()!==today){closePreview();refreshDay();Alert.alert("Date changed","Please review today's new order.");return;}
    shareBusy.current=true;setSharing(true);
    let opened=false;
    try{
      const message=shareOrderText(buildOrderMessage(entry.date,entry.values,entry.products,dataRef.current.format,entry.imported),null);
      await pending.current;
      try{
        await Linking.openURL(whatsappOrderUrl(message));opened=true;
      }catch{
        const result=await Share.share({message,title:"Meat order · Seef Arad"},{dialogTitle:"Share meat order to WhatsApp"});
        opened=result.action===Share.sharedAction;
      }
      if(opened){
        const live=dataRef.current,next=markOrderShare(live,entry.date);
        if(next!==live){
          persist(next);
          try{await pending.current;}catch{Alert.alert("Share opened","The share history could not be saved. Use Retry save when you return.");}
        }
        closePreview();
      }
    }catch{
      Alert.alert("Could not share order","Check that the order is saved and WhatsApp is available, then try again.");
    }finally{shareBusy.current=false;setSharing(false);}
  }
  const historyEntries=Object.values(book).filter(entry=>entry.date.startsWith(historyMonth+"-"))
    .sort((a,b)=>b.date.localeCompare(a.date));
  const shareReady=!loading&&!loadError&&!sharing;
  return <View style={[s.page,{paddingTop:insets.top}]}>
    <View style={s.header}>
      <AlhelliSeal/>
      <View style={{flex:1}}>
        <Text style={s.title}>Meat order</Text>
        <Text style={s.subtitle}>Seef Arad · {displayOrderDate(formDate)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Order history" onPress={()=>{setHistoryMonth(monthForOrderDate(formDate));setHistory(true);}} disabled={loading||loadError} style={s.historyButton}>
        <Ionicons name="time-outline" size={20} color={colors.brand}/><Text style={s.link}>History</Text>
      </Pressable>
    </View>
    {loading ? <View style={s.center}><ActivityIndicator color={colors.green}/><Text style={s.subtitle}>Loading saved order…</Text></View>
    : loadError ? <View style={s.center}><Text style={s.error}>Could not read saved orders. Your data has not been overwritten.</Text><Pressable style={s.smallButton} onPress={()=>void load()}><Text style={s.link}>Retry</Text></Pressable></View>
    : <>
      {shift&&<View style={{marginHorizontal:14,marginBottom:8,borderRadius:16,padding:4,flexDirection:"row",backgroundColor:colors.ink}}>
        {lanes.map(name=><Pressable key={name} onPress={()=>goLane(name)} accessibilityRole="tab" accessibilityState={{selected:lane===name}} style={{flex:1,minHeight:42,borderRadius:12,alignItems:"center",justifyContent:"center",backgroundColor:name===lane?"#D5FC73":"transparent"}}>
         <Text style={{fontSize:12,fontWeight:"800",color:lane===name?colors.ink:"white"}}>{name}</Text>
        </Pressable>)}
      </View>}
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={s.content}>
        {shift?<View style={{flexDirection:"row",gap:8,alignItems:"center"}}>
          <View style={{flex:1,gap:6}}>
            <Text style={s.productName}>{status.ordered} to order · {status.filled}/{status.total} entered</Text>
            <View style={{height:5,borderRadius:4,backgroundColor:colors.line}}><View style={{height:5,borderRadius:4,backgroundColor:colors.brand,width:`${100*status.filled/Math.max(status.total,1)}%`}}/></View>
          </View>
          {!archived&&<Pressable style={s.smallButton} onPress={()=>setMore(v=>!v)}><Ionicons name="options-outline" size={18} color={colors.brand}/><Text style={s.link}>{more?"Close":"Actions"}</Text></Pressable>}
        </View>:<View style={s.summary}>
          <View style={s.stat}><Text style={s.statNumber}>{products.length}</Text><Text style={s.subtitle}>Products</Text></View>
          <View style={s.statDivider}/>
          <View style={s.stat}><Text style={[s.statNumber,{color:colors.green}]}>{status.ordered}</Text><Text style={s.subtitle}>Items to order</Text></View>
        </View>}
        {archived?<View style={[s.notice,{backgroundColor:colors.amberSoft}]}>
          <Text style={[s.productName,{flex:1}]}>Editing {displayOrderDate(formDate)} · Auto-save</Text>
          <Pressable style={s.smallButton} onPress={()=>showForm(today)}><Text style={s.link}>Back to today</Text></Pressable>
        </View>:(!shift||more)&&<View style={s.toolbar}>
          <Pressable style={s.smallButton} onPress={()=>{Keyboard.dismiss();setBatch("");setHistoryMonth(monthForOrderDate(today));setHistory(true);}}><Ionicons name="clipboard-outline" size={16} color={colors.brand}/><Text style={s.link}>Paste order</Text></Pressable>
          {previous && <Pressable style={s.smallButton} onPress={usePrevious}><Ionicons name="copy-outline" size={15} color={colors.brand}/><Text style={s.link}>Use previous</Text></Pressable>}
          <Pressable style={s.smallButton} onPress={()=>{Keyboard.dismiss();setEditing(undefined);setCatalogue(true);}}><Ionicons name="pricetags-outline" size={17} color={colors.brand}/><Text style={s.link}>Order products</Text></Pressable>
          <Pressable style={s.smallButton} onPress={()=>{Keyboard.dismiss();setFormatting(true);}} accessibilityLabel="Edit export format">
            <Ionicons name="document-text-outline" size={17} color={colors.brand}/><Text style={s.link}>Format</Text>
          </Pressable>
          <Pressable style={s.smallButton} onPress={openInsights} accessibilityLabel="View order insights">
            <Ionicons name="analytics-outline" size={17} color={reviewCount?colors.amber:colors.brand}/><Text style={[s.link,reviewCount>0&&{color:colors.amber}]}>Order insights{reviewCount? " ("+reviewCount+")":""}</Text>
          </Pressable>
          <Pressable style={s.smallButton} onPress={reset} accessibilityLabel="Clear today's order"><Ionicons name="refresh-outline" color={colors.danger} size={17}/><Text style={[s.link,{color:colors.danger}]}>Clear</Text></Pressable>
        </View>}
        {todayShare&&<View style={[s.notice,{backgroundColor:colors.amberSoft}]}><Ionicons name="alert-circle-outline" size={18} color={colors.amber}/><Text style={[s.subtitle,{flex:1,color:colors.ink}]}>Sharing opened {todayShare.count} {todayShare.count===1?"time":"times"} for this date. Resharing is available.</Text></View>}
        <Text style={s.subtitle}>{book[formDate]?.imported?"? = unknown · Tap No to record zero":"Blank quantities = No"}</Text>
        {saveError && <View style={s.notice}><Text style={[s.error,{flex:1}]}>Order not saved to device.</Text><Pressable onPress={()=>persist(dataRef.current)}><Text style={s.link}>Retry save</Text></Pressable></View>}
        {attempted && !status.ready && <Text style={s.error}>Check the highlighted quantities.</Text>}
        {products.map(product=>{
          const stock=checksById.get(product.id);
          const complete=!status.invalid.some(k=>k.startsWith(product.id+":"));
          const entered=product.fields.some(f=>values[fieldKey(product.id,f.id)]?.trim());
          return <View key={product.id} onLayout={e=>{offsets.current[product.id]=e.nativeEvent.layout.y;}} style={[s.card,stock==="review"&&{borderColor:colors.amber}]}>
            <View style={s.cardHeading}>
              <View style={s.codeBadge}><Text style={s.codeText}>{product.code}</Text></View>
              <Text style={[s.productName,{flex:1}]}>{product.name}</Text>
              {complete&&entered&&<Ionicons name="checkmark-circle" size={19} color={colors.green} accessibilityLabel="Product complete"/>}
            </View>
            {(stock==="zero"||stock==="review")&&<Pressable style={[s.stockMark,{backgroundColor:stock==="review"?colors.amberSoft:colors.greenSoft}]} onPress={archived?()=>openHistoryInsights(formDate):openInsights} accessibilityLabel={product.name+" "+(stock==="review"?"Check balance":"Zero balance")}>
              <Ionicons name={stock==="review"?"alert-circle-outline":"checkmark-circle-outline"} size={15} color={stock==="review"?colors.amber:colors.green}/>
              <Text style={[s.link,{color:stock==="review"?colors.amber:colors.green}]}>{stock==="review"?"Check balance · expected 0":"Zero balance"}</Text>
            </Pressable>}
            {activeLane==="Request"&&<Text style={s.subtitle}>{product.fields.filter(f=>!f.order).map(f=>{
              const value=values[fieldKey(product.id,f.id)];
              return f.label.replace(" balance","")+" "+(value?.trim()?value+" "+f.unit:book[formDate]?.imported&&value===undefined?"?":"No");
            }).join(" · ")}</Text>}
            <View style={s.fields}>{product.fields.filter(f=>inLane(activeLane,f)).map(field=>{
              const key=fieldKey(product.id,field.id),value=values[key]??"";
              const invalid=quantity(value,field.unit)===null;
              const index=orderFields.findIndex(f=>f.key===key);
              return <View key={key} style={[s.field,activeLane==="All" && product.fields.some(f=>f.id==="leg") && field.id==="store" && {flexBasis:"100%"},field.order && s.orderField]}>
                <Text style={[s.fieldLabel,field.order&&{color:colors.green,fontWeight:"800"}]}>{field.label}</Text>
                <View style={[s.inputRow,invalid&&{borderColor:colors.danger}]}>
                  <TextInput ref={ref=>{inputs.current[key]=ref;}} accessibilityLabel={product.name+" "+field.label+" "+field.unit}
                    value={value} onChangeText={value=>edit(key,value)} placeholder={book[formDate]?.imported&&values[key]===undefined?"?":"0"} placeholderTextColor={colors.muted}
                    keyboardType={field.unit==="pcs"?"number-pad":"decimal-pad"} returnKeyType={index<orderFields.length-1?"next":"done"}
                    submitBehavior="submit" onSubmitEditing={()=>{const next=orderFields[index+1];if(next)inputs.current[next.key]?.focus();else Keyboard.dismiss();}}
                    selectTextOnFocus maxLength={10} style={s.input}/>
                  {field.id==="display"?<Pressable accessibilityRole="button" accessibilityLabel={product.name+" display balance in "+field.unit+". Switch to "+(field.unit==="kg"?"pcs":"kg")}
                    onPress={()=>changeDisplayUnit(product)} style={s.unitSwitch}>
                    <Text style={s.unitSwitchText}>{field.unit}</Text><Ionicons name="swap-horizontal" size={13} color={colors.brand}/>
                  </Pressable>:<Text style={s.unit}>{field.unit}</Text>}
                  <Pressable accessibilityRole="button" accessibilityLabel={"Set "+product.name+" "+field.label+" to no "+field.unit}
                    onPress={()=>edit(key,"0")} style={[s.no,value.trim()!==""&&quantity(value,field.unit)===0&&{backgroundColor:colors.greenSoft}]}>
                    <Text style={[s.noText,value.trim()!==""&&quantity(value,field.unit)===0&&{color:colors.green}]}>No</Text>
                  </Pressable>
                </View>
                {invalid && <Text style={s.fieldError}>{field.unit==="pcs"?"Whole pieces":"Up to 3 decimals"}</Text>}
              </View>;
            })}</View>
          </View>;
        })}
      </ScrollView>
      <View style={s.footer}>
        <Text style={s.localStatus}>{saving?"Saving…":saveError?"Not saved":book[formDate]?"Saved on this device":"New daily order"}</Text>
        {shift&&(lane==="Receive"||lane==="Stock")?<View style={{flexDirection:"row",gap:8}}>
          <Pressable style={s.smallButton} onPress={openPreview}><Text style={s.link}>Preview</Text></Pressable>
          <Pressable style={[s.primary,{flex:1,backgroundColor:colors.brand}]} onPress={()=>goLane(lane==="Receive"?"Stock":"Request")}>
            <Text style={s.primaryText}>{lane==="Receive"?"Count stock":"Enter requests"}</Text><Ionicons name="arrow-forward" size={18} color="white"/>
          </Pressable>
        </View>:<Pressable disabled={!shareReady} onPress={openPreview} style={[s.primary,shift&&{backgroundColor:colors.brand},!shareReady&&{opacity:.5}]}>
          <Ionicons name="logo-whatsapp" size={22} color="white"/><Text style={s.primaryText}>{(archived?displayOrderDate(formDate)+" · ":"")+(todayShare?"Preview & resend":"Preview & share")}</Text>
          <Ionicons name="chevron-forward" size={18} color="white"/>
        </Pressable>}
      </View>
    </>}
    <Modal visible={stockDate!==null} animationType="slide" onRequestClose={()=>setStockDate(null)}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}><Text style={s.title}>Order insights</Text><Pressable style={s.close} onPress={()=>setStockDate(null)} accessibilityLabel="Close order insights"><Ionicons name="close" size={25} color={colors.ink}/></Pressable></View>
        <View style={s.insightTabs}>
          {([["stock","Stock checks"],["movement","Stock movement"],["delivery","Delivery history"],["supplier","Supplier stats"],["recommended","Recommended"],["weekly","Weekly reports"]] as const).map(([key,label])=>
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:insightTab===key}} onPress={()=>{Keyboard.dismiss();setInsightTab(key);}} style={[s.insightTab,insightTab===key&&{backgroundColor:colors.greenSoft,borderColor:colors.green}]}>
              <Text style={[s.insightText,insightTab===key&&{color:colors.green}]}>{label}</Text>
            </Pressable>)}
        </View>
        {saveError&&<View style={[s.notice,{marginHorizontal:14,marginBottom:8,backgroundColor:colors.amberSoft}]}><Text style={[s.error,{flex:1}]}>Order planning not saved to device.</Text><Pressable onPress={()=>persist(dataRef.current)}><Text style={s.link}>Retry save</Text></Pressable></View>}
        {stockDate!==null&&(insightTab==="stock"?<OrderStockChecks checks={viewedChecks} date={viewedDate} dates={stockDates} onDateChange={setStockDate}/>
          :insightTab==="movement"?<StockMovementView rows={movement} date={viewedDate} dates={stockDates} onDateChange={setStockDate}/>
          :insightTab==="delivery"?<OrderDeliveryHistory checks={viewedDeliveries} date={viewedDate} dates={stockDates} onDateChange={setStockDate}/>
          :insightTab==="supplier"&&supplier?<SupplierStatisticsView stats={supplier} period={reportPeriod(supplierEnd,setSupplierEnd,30)}/>
          :insightTab==="weekly"&&weekly?<WeeklyReportView report={weekly} period={reportPeriod(reportEnd,setReportEnd,7)}/>
          :<RecommendedOrders rows={recommendations} date={today} smart={smartMode} onModeChange={setSmartMode} onEdit={editPlanning} onApply={useRecommendation}/>)}
      </SafeAreaView></SafeAreaProvider>
    </Modal>
    <Modal visible={formatting} animationType="slide" onRequestClose={()=>setFormatting(false)}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}><Text style={s.title}>Export format</Text><Pressable style={s.close} onPress={()=>setFormatting(false)} accessibilityLabel="Close format editor"><Ionicons name="close" size={25} color={colors.ink}/></Pressable></View>
        {formatting&&<OrderFormatEditor format={data.format} products={products} date={today} save={saveFormat} cancel={()=>setFormatting(false)}/>}
      </SafeAreaView></SafeAreaProvider>
    </Modal>
    <Modal visible={catalogue} animationType="slide" onRequestClose={closeCatalogue}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}>
          <Text style={[s.title,{flex:1}]}>{editing===undefined?"Order products":editing?"Edit product":"Add product"}</Text>
          <Pressable style={s.close} onPress={closeCatalogue} accessibilityLabel={editing===undefined?"Close order products":"Back to product list"}>
            <Ionicons name={editing===undefined?"close":"arrow-back"} size={25} color={colors.ink}/>
          </Pressable>
        </View>
        {editing!==undefined ? <OrderProductEditor key={editing?.id??"new"} product={editing} products={catalogueProducts}
          save={saveProduct} cancel={()=>setEditing(undefined)}/> : <>
          <ScrollView contentContainerStyle={s.content}>
            {catalogueProducts.map(product=><View key={product.id} style={s.historyRow}>
              <View style={s.codeBadge}><Text style={s.codeText}>{product.code}</Text></View>
              <Pressable style={{flex:1,paddingVertical:5}} onPress={()=>setEditing(product)} accessibilityLabel={"Edit "+product.name}>
                <Text style={s.productName}>{product.name}</Text>
                <Text style={s.subtitle}>Display: {displayUnit(product)} · {product.fields.some(f=>f.id==="leg")?"Leg + shoulder":product.fields.find(f=>f.order)?.unit+" order"}</Text>
              </Pressable>
              <Pressable accessibilityLabel={"Edit "+product.name} onPress={()=>setEditing(product)} style={{padding:7}}>
                <Ionicons name="pencil-outline" color={colors.brand} size={19}/>
              </Pressable>
              <Pressable accessibilityLabel={"Remove "+product.name} onPress={()=>removeProduct(product)} style={{padding:7}}>
                <Ionicons name="trash-outline" color={colors.danger} size={19}/>
              </Pressable>
            </View>)}
          </ScrollView>
          <View style={s.footer}>
            <Pressable onPress={()=>setEditing(null)} style={s.primary}><Ionicons name="add" size={23} color="white"/><Text style={s.primaryText}>Add product</Text></Pressable>
          </View>
        </>}
      </SafeAreaView></SafeAreaProvider>
    </Modal>
    <Modal visible={history} animationType="slide" onRequestClose={()=>setHistory(false)}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}><Text style={s.title}>Order history</Text><Pressable style={s.close} onPress={()=>setHistory(false)} accessibilityLabel="Close order history"><Ionicons name="close" size={25} color={colors.ink}/></Pressable></View>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <Pressable style={s.smallButton} onPress={()=>setBatch(batch===null?"":null)}>
            <Text style={s.link}>{batch===null?"Import orders":"Cancel import"}</Text>
          </Pressable>
          {batch!==null&&<View style={{gap:8}}>
            <TextInput multiline value={batch} onChangeText={setBatch} accessibilityLabel="Paste order"
              placeholder="Paste WhatsApp order or SEEF1 block" placeholderTextColor={colors.ink}
              autoCorrect={false} autoCapitalize="none" textAlignVertical="top" style={[s.messageEditor,{minHeight:108,height:130}]}/>
            <Pressable disabled={loading||saving||saveError||loadError} style={s.primary} onPress={reviewImport}>
              <Text style={s.primaryText}>Review import</Text>
            </Pressable>
          </View>}
          <OrderCalendar data={data} today={today} month={historyMonth} onMonthChange={setHistoryMonth} onSelect={openHistoryOrder}/>
          {!historyEntries.length&&<Text style={s.subtitle}>No saved orders this month.</Text>}
          {saveError&&<View style={s.notice}><Text style={[s.error,{flex:1}]}>History not saved to device.</Text><Pressable onPress={()=>persist(dataRef.current)}><Text style={s.link}>Retry save</Text></Pressable></View>}
          {historyEntries.map(entry=>{
            const state=orderStatus(entry.values,entry.products),mark=data.shares?.[entry.date];
            return <View key={entry.date} style={s.historyRow}>
              <Pressable style={s.historyOpen} accessibilityRole="button" onPress={()=>openHistoryOrder(entry.date)}>
                <View style={s.headerIcon}><Ionicons name="calendar-outline" size={20} color={colors.green}/></View>
                <View style={{flex:1}}><Text style={s.productName}>{displayOrderDate(entry.date)}{entry.date===today?" · Today":""}</Text>
                  <Text style={s.subtitle}>{state.ready?state.ordered+" items to order":state.completed+"/"+entry.products.length+" products valid"}</Text>
                  {mark&&<Text style={s.subtitle}>Share opened ×{mark.count}</Text>}
                </View>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={"Edit "+displayOrderDate(entry.date)} onPress={()=>editSaved(entry.date)} style={s.historyAction}><Ionicons name="pencil-outline" size={19} color={colors.brand}/></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={"View stock and delivery history for "+displayOrderDate(entry.date)} onPress={()=>openHistoryInsights(entry.date)} style={s.historyAction}><Ionicons name="analytics-outline" size={20} color={colors.brand}/></Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={"Delete order for "+displayOrderDate(entry.date)} onPress={()=>deleteHistory(entry)} style={s.historyAction}><Ionicons name="trash-outline" size={20} color={colors.danger}/></Pressable>
            </View>;
          })}
        </ScrollView>
      </SafeAreaView></SafeAreaProvider>
    </Modal>
    <Modal visible={!!preview&&!history} animationType="slide" onRequestClose={()=>{if(!sharing){closePreview();}}}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}>
          <Text style={[s.title,{flex:1}]}>WhatsApp order</Text>
          <Pressable style={s.close} onPress={()=>{closePreview();}} disabled={sharing} accessibilityLabel="Close preview"><Ionicons name="close" size={25} color={colors.ink}/></Pressable>
        </View>
          <ScrollView contentContainerStyle={s.content}>
            {preview && <>
              <View style={s.notice}><Ionicons name="logo-whatsapp" size={20} color={colors.green}/><Text style={[s.subtitle,{flex:1}]}>Choose the Seef Arad group in WhatsApp, then tap Send.</Text></View>
              <View style={s.toolbar}>
                <Pressable disabled={sharing} style={s.smallButton} onPress={()=>editSaved(preview.date)}>
                  <Ionicons name="pencil-outline" color={colors.brand} size={17}/><Text style={s.link}>Edit order</Text>
                </Pressable>
              </View>
              {previewShare&&<View style={[s.notice,{backgroundColor:colors.amberSoft}]}><Ionicons name="alert-circle-outline" size={19} color={colors.amber}/><Text style={[s.subtitle,{flex:1,color:colors.ink}]}>Sharing was already opened {previewShare.count} {previewShare.count===1?"time":"times"} for this date.</Text></View>}
              {previewReview>0&&<View style={[s.notice,{backgroundColor:colors.amberSoft}]}><Ionicons name="alert-circle-outline" size={20} color={colors.amber}/><Text style={[s.subtitle,{flex:1,color:colors.ink}]}>{previewReview} {previewReview===1?"balance needs":"balances need"} review. Sharing is still available.</Text></View>}
              <View style={s.message}><OrderMessageText selectable style={s.messageText} message={message}/></View>
              {preview.date!==today && <Text style={s.error}>Archived order · {displayOrderDate(preview.date)}</Text>}
            </>}
          </ScrollView>
          <View style={s.footer}>
            <Pressable disabled={sharing||!preview||!message.trim()} onPress={()=>{if(preview)requestShare(preview);}} style={[s.primary,sharing&&{opacity:.6}]}>
              {sharing?<ActivityIndicator color="white"/>:<Ionicons name="logo-whatsapp" size={23} color="white"/>}
              <Text style={s.primaryText}>{sharing?"Opening…":"Share to WhatsApp"}</Text>
            </Pressable>
          </View>
      </SafeAreaView></SafeAreaProvider>
    </Modal>
  </View>;
}
const styles=screenStyles(({colors,radius})=>StyleSheet.create({
  page:{flex:1,backgroundColor:colors.canvas},
  header:{paddingHorizontal:15,paddingVertical:12,flexDirection:"row",gap:10,alignItems:"center"},
  headerIcon:{width:43,height:43,alignItems:"center",justifyContent:"center",backgroundColor:colors.greenSoft,borderRadius:radius.md},
  title:{fontSize:23,fontWeight:"800",letterSpacing:-.4,color:colors.ink},
  subtitle:{fontSize:12,color:colors.muted,marginTop:2,lineHeight:17},
  historyButton:{flexDirection:"row",alignItems:"center",gap:5,paddingVertical:11,paddingHorizontal:8,minHeight:44},
  content:{paddingHorizontal:14,paddingBottom:20,gap:10},
  summary:{flexDirection:"row",borderRadius:radius.lg,backgroundColor:colors.surface,borderColor:colors.line,borderWidth:1,paddingVertical:12},
  stat:{flex:1,alignItems:"center",justifyContent:"center",paddingHorizontal:3},
  statDivider:{width:1,backgroundColor:colors.line,marginVertical:5},
  statNumber:{fontSize:21,fontWeight:"800",color:colors.ink,fontVariant:["tabular-nums"]},
  toolbar:{flexDirection:"row",flexWrap:"wrap",gap:7},
  smallButton:{minHeight:40,borderRadius:radius.md,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,paddingHorizontal:9,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:5},
  link:{fontWeight:"700",fontSize:12,color:colors.brand},
  card:{borderRadius:radius.lg,backgroundColor:colors.surface,borderColor:colors.line,borderWidth:1,padding:11,gap:10},
  cardHeading:{flexDirection:"row",alignItems:"center",gap:7},
  codeBadge:{backgroundColor:colors.blueSoft,borderRadius:radius.sm,paddingHorizontal:7,paddingVertical:5},
  codeText:{fontSize:12,fontWeight:"800",color:colors.brand,fontVariant:["tabular-nums"]},
  productName:{fontWeight:"800",fontSize:14,color:colors.ink,flexShrink:1},
  fields:{flexDirection:"row",flexWrap:"wrap",gap:8},
  field:{flexBasis:"46%",flexGrow:1,minWidth:125,gap:4,padding:5,borderRadius:radius.sm},
  stockMark:{alignSelf:"flex-start",flexDirection:"row",alignItems:"center",gap:5,paddingHorizontal:7,paddingVertical:5,borderRadius:radius.sm},
  orderField:{backgroundColor:colors.greenSoft},
  fieldLabel:{fontSize:11,fontWeight:"700",color:colors.muted},
  inputRow:{flexDirection:"row",alignItems:"center",minHeight:43,borderWidth:1,borderColor:colors.line,backgroundColor:colors.surface,borderRadius:radius.sm,overflow:"hidden"},
  input:{flex:1,minWidth:20,fontSize:16,fontWeight:"700",paddingHorizontal:7,paddingVertical:8,color:colors.ink,fontVariant:["tabular-nums"]},
  unit:{fontSize:11,color:colors.muted,marginRight:4},
  unitSwitch:{minHeight:41,flexDirection:"row",alignItems:"center",gap:3,paddingHorizontal:5,backgroundColor:colors.blueSoft},
  unitSwitchText:{fontSize:12,color:colors.brand,fontWeight:"800"},
  no:{minHeight:41,minWidth:32,alignItems:"center",justifyContent:"center",borderLeftWidth:1,borderColor:colors.line,paddingHorizontal:3},
  noText:{fontSize:11,color:colors.muted,fontWeight:"700"},
  fieldError:{color:colors.danger,fontSize:10},
  error:{color:colors.danger,fontWeight:"600",fontSize:12,lineHeight:18},
  footer:{paddingHorizontal:14,paddingTop:8,paddingBottom:10,borderTopWidth:1,borderColor:colors.line,backgroundColor:colors.surface,gap:5},
  primary:{backgroundColor:"#087660",minHeight:52,borderRadius:radius.md,flexDirection:"row",justifyContent:"center",alignItems:"center",gap:9,paddingHorizontal:12},
  primaryText:{fontWeight:"800",color:"white",fontSize:16},
  localStatus:{textAlign:"center",fontSize:11,color:colors.muted},
  center:{flex:1,alignItems:"center",justifyContent:"center",padding:20,gap:10},
  insightTabs:{flexDirection:"row",flexWrap:"wrap",gap:5,paddingHorizontal:14,paddingBottom:10},
  insightTab:{flexBasis:"30%",flexGrow:1,minWidth:0,borderWidth:1,borderColor:colors.line,borderRadius:radius.md,backgroundColor:colors.surface,minHeight:38,paddingHorizontal:5,paddingVertical:5,alignItems:"center",justifyContent:"center"},
  insightText:{fontSize:11,fontWeight:"800",color:colors.muted,textAlign:"center"},
  modalHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:16,paddingVertical:10},
  close:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  notice:{flexDirection:"row",alignItems:"center",gap:8,padding:10,backgroundColor:colors.greenSoft,borderRadius:radius.md},
  message:{borderWidth:1,borderColor:colors.line,borderRadius:radius.lg,backgroundColor:colors.surface,padding:14},
  messageText:{fontSize:14,lineHeight:21,color:colors.ink},
  messageEditor:{minHeight:380,backgroundColor:colors.surface,borderColor:colors.line,borderWidth:1,borderRadius:radius.md,color:colors.ink,fontSize:14,lineHeight:21,padding:12},
  catalogueIcon:{width:38,height:44,alignItems:"center",justifyContent:"center"},
  historyOpen:{flex:1,flexDirection:"row",alignItems:"center",gap:8},
  historyAction:{minWidth:36,minHeight:44,alignItems:"center",justifyContent:"center"},
  historyRow:{flexDirection:"row",alignItems:"center",padding:12,gap:10,borderColor:colors.line,borderWidth:1,borderRadius:radius.md,backgroundColor:colors.surface}
}));
