import {useCallback,useEffect,useRef,useState} from "react";
import {ActivityIndicator,Alert,AppState,Keyboard,Linking,Modal,Pressable,ScrollView,Share,StyleSheet,Text,TextInput,View} from "react-native";
import {useFocusEffect} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {SafeAreaProvider,SafeAreaView,useSafeAreaInsets} from "react-native-safe-area-context";
import {screenStyles,useAppearance} from "../../providers/appearance";
import {OrderDeliveryHistory,RecommendedOrders} from "../../components/OrderInsights";
import {OrderStockChecks} from "../../components/OrderStockChecks";
import {OrderProductEditor} from "../../components/OrderProductEditor";
import {OrderFormatEditor,OrderMessageText} from "../../components/OrderFormatEditor";
import {bahrainDate,blankOrderData,buildOrderMessage,cleanOrderInput,copyPreviousRequests,deliveryChecks,displayOrderDate,displayUnit,fieldKey,fieldsFor,
  orderRecommendations,orderStatus,previousOrder,productsForOrder,putOrderProduct,quantity,replaceOrderCatalog,saveOrderValues,setOrderDisplayUnit,setOrderPlanningValue,shareOrderText,stockChecks,whatsappOrderUrl,
  type DailyOrder,type OrderData,type OrderFormat,type OrderProduct,type OrderUnit,type OrderValues} from "../../lib/meat-order";
import {loadOrders,storeOrders} from "../../lib/order-storage";

const empty:OrderValues={};

export default function OrdersScreen(){
  const {mode,colors}=useAppearance(),s=styles(mode),insets=useSafeAreaInsets();
  const [today,setToday]=useState(bahrainDate);
  const [data,setData]=useState<OrderData>(blankOrderData);
  const dataRef=useRef<OrderData>(data);
  const {book,products:catalogueProducts}=data;
  const products=productsForOrder(data,today);
  const orderFields=fieldsFor(products);
  const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState(false);
  const [saving,setSaving]=useState(false),[saveError,setSaveError]=useState(false);
  const [attempted,setAttempted]=useState(false),[history,setHistory]=useState(false);
  const [catalogue,setCatalogue]=useState(false);
  const [stockDate,setStockDate]=useState<string|null>(null);
  const [insightTab,setInsightTab]=useState<"stock"|"delivery"|"recommended">("stock");
  function openInsights(){Keyboard.dismiss();setInsightTab("stock");setStockDate(today);}
  const [editing,setEditing]=useState<OrderProduct|null|undefined>(undefined);
  const [preview,setPreview]=useState<DailyOrder|null>(null);
  const [formatting,setFormatting]=useState(false);
  const [manualMessage,setManualMessage]=useState<string|null>(null);
  const [messageDraft,setMessageDraft]=useState<string|null>(null);
  const [sharing,setSharing]=useState(false);
  const pending=useRef<Promise<void>>(Promise.resolve());
  const revision=useRef(0);
  const scroll=useRef<ScrollView>(null);
  const inputs=useRef<Record<string,TextInput|null>>({});
  const offsets=useRef<Record<string,number>>({});
  const values=book[today]?.values??empty;
  const status=orderStatus(values,products);
  const previous=previousOrder(book,today);
  const checks=stockChecks(book,today,values,products);
  const checksById=new Map(checks.map(check=>[check.product.id,check.status]));
  const reviewCount=checks.filter(check=>check.status==="review").length;
  const stockDates=[today,...Object.keys(book).filter(date=>date<today).sort((a,b)=>b.localeCompare(a))];
  const viewedDate=stockDate??today;
  const viewedChecks=viewedDate===today?checks:stockChecks(book,viewedDate,book[viewedDate]?.values??empty,productsForOrder(data,viewedDate));
  const viewedDeliveries=stockDate!==null&&insightTab==="delivery"?deliveryChecks(book,viewedDate,productsForOrder(data,viewedDate)):[];
  const recommendations=stockDate!==null&&insightTab==="recommended"?orderRecommendations(data,today):[];
  const previewReview=preview?stockChecks(book,preview.date,preview.values,preview.products).filter(check=>check.status==="review").length:0;
  const generated=preview?buildOrderMessage(preview.date,preview.values,preview.products,data.format):"";
  const message=manualMessage??generated;

  const refreshDay=useCallback(()=>setToday(bahrainDate()),[]);
  useFocusEffect(useCallback(()=>{
    refreshDay();
    const timer=setInterval(refreshDay,15000);
    const foreground=AppState.addEventListener("change",state=>{if(state==="active")refreshDay();});
    return ()=>{clearInterval(timer);foreground.remove();};
  },[refreshDay]));
  useEffect(()=>{setAttempted(false);setPreview(null);setManualMessage(null);setMessageDraft(null);setStockDate(null);},[today]);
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
  function update(next:OrderValues){
    const actual=bahrainDate();
    if(actual!==today){
      refreshDay();
      Alert.alert("New day","Today's order is ready. Enter the new quantities.");
      return;
    }
    const current=dataRef.current;
    persist({...current,book:saveOrderValues(current.book,today,next,productsForOrder(current,today))});
  }
  function edit(key:string,value:string){
    const next={...(dataRef.current.book[today]?.values??empty),[key]:cleanOrderInput(value)};
    update(next);
  }
  function editPlanning(key:string,kind:"target"|"count",value:string){
    if(bahrainDate()!==today){refreshDay();return;}
    persist(setOrderPlanningValue(dataRef.current,today,key,kind,value));
  }
  function useRecommendation(key:string){
    Keyboard.dismiss();
    if(bahrainDate()!==today){refreshDay();return;}
    const live=dataRef.current,row=orderRecommendations(live,today).find(r=>r.key===key);
    if(!row||row.recommended===null)return;
    const field=fieldKey(row.product.id,row.field.id);
    const apply=()=>{
      if(bahrainDate()!==today){refreshDay();return;}
      const latest=dataRef.current,current=orderRecommendations(latest,today).find(r=>r.key===key);
      if(!current||current.recommended===null)return;
      update({...latest.book[today]?.values,[field]:String(current.recommended)});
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
      persist(setOrderDisplayUnit(live,today,product.id,selected));
    };
    const value=dataRef.current.book[today]?.values[key];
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
    setManualMessage(null);setMessageDraft(null);setPreview(entry);
  }
  function closePreview(){
    setPreview(null);setManualMessage(null);setMessageDraft(null);
  }
  function finishMessageEdit(){
    if(messageDraft===null)return;
    if(!messageDraft.trim()){Alert.alert("Empty message","Enter the order text or cancel editing.");return;}
    Keyboard.dismiss();setManualMessage(messageDraft===generated?null:messageDraft);setMessageDraft(null);
  }
  function openPreview(){
    Keyboard.dismiss();
    if(bahrainDate()!==today){refreshDay();return;}
    const current=dataRef.current;
    const draft=current.book[today]?.values??empty;
    const actualProducts=productsForOrder(current,today);
    const check=orderStatus(draft,actualProducts);
    if(!check.ready){
      setAttempted(true);
      const first=check.invalid[0];
      scroll.current?.scrollTo({y:Math.max(0,(offsets.current[first.split(":")[0]]??0)-8),animated:true});
      inputs.current[first]?.focus();
      return;
    }
    const updated=saveOrderValues(current.book,today,draft,actualProducts);
    persist({...current,book:updated});
    showPreview(updated[today]);
  }
  async function share(entry:DailyOrder){
    if(sharing || messageDraft!==null)return;
    if(entry.date===today && bahrainDate()!==today){closePreview();refreshDay();Alert.alert("Date changed","Please review today's new order.");return;}
    setSharing(true);
    try{
      const message=shareOrderText(buildOrderMessage(entry.date,entry.values,entry.products,dataRef.current.format),manualMessage);
      // Wait for the current local draft to be saved before leaving the app.
      await pending.current;
      try{
        await Linking.openURL(whatsappOrderUrl(message));
      }catch{
        await Share.share({message,title:"Meat order · Seef Arad"},{dialogTitle:"Share meat order to WhatsApp"});
      }
      closePreview();
    }catch{
      Alert.alert("Could not share order","Check that the order is saved and WhatsApp is available, then try again.");
    }finally{setSharing(false);}
  }
  const historyEntries=Object.values(book)
    .sort((a,b)=>b.date.localeCompare(a.date));
  const shareReady=!loading&&!loadError&&!sharing;
  return <View style={[s.page,{paddingTop:insets.top}]}>
    <View style={s.header}>
      <View style={s.headerIcon}><Ionicons name="clipboard-outline" size={25} color={colors.green}/></View>
      <View style={{flex:1}}>
        <Text style={s.title}>Meat order</Text>
        <Text style={s.subtitle}>Seef Arad · {displayOrderDate(today)}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Order history" onPress={()=>setHistory(true)} disabled={loading||loadError} style={s.historyButton}>
        <Ionicons name="time-outline" size={20} color={colors.brand}/><Text style={s.link}>History</Text>
      </Pressable>
    </View>
    {loading ? <View style={s.center}><ActivityIndicator color={colors.green}/><Text style={s.subtitle}>Loading saved order…</Text></View>
    : loadError ? <View style={s.center}><Text style={s.error}>Could not read saved orders. Your data has not been overwritten.</Text><Pressable style={s.smallButton} onPress={()=>void load()}><Text style={s.link}>Retry</Text></Pressable></View>
    : <>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={s.content}>
        <View style={s.summary}>
          <View style={s.stat}><Text style={s.statNumber}>{products.length}</Text><Text style={s.subtitle}>Products</Text></View>
          <View style={s.statDivider}/>
          <View style={s.stat}><Text style={[s.statNumber,{color:colors.green}]}>{status.ordered}</Text><Text style={s.subtitle}>Items to order</Text></View>
        </View>
        <View style={s.toolbar}>
          {previous && <Pressable style={s.smallButton} onPress={usePrevious}><Ionicons name="copy-outline" size={15} color={colors.brand}/><Text style={s.link}>Use previous</Text></Pressable>}
          <Pressable style={s.smallButton} onPress={()=>{Keyboard.dismiss();setEditing(undefined);setCatalogue(true);}}><Ionicons name="pricetags-outline" size={17} color={colors.brand}/><Text style={s.link}>Order products</Text></Pressable>
          <Pressable style={s.smallButton} onPress={()=>{Keyboard.dismiss();setFormatting(true);}} accessibilityLabel="Edit export format">
            <Ionicons name="document-text-outline" size={17} color={colors.brand}/><Text style={s.link}>Format</Text>
          </Pressable>
          <Pressable style={s.smallButton} onPress={openInsights} accessibilityLabel="View order insights">
            <Ionicons name="analytics-outline" size={17} color={reviewCount?colors.amber:colors.brand}/><Text style={[s.link,reviewCount>0&&{color:colors.amber}]}>Order insights{reviewCount? " ("+reviewCount+")":""}</Text>
          </Pressable>
          <Pressable style={s.smallButton} onPress={reset} accessibilityLabel="Clear today's order"><Ionicons name="refresh-outline" color={colors.danger} size={17}/><Text style={[s.link,{color:colors.danger}]}>Clear</Text></Pressable>
        </View>
        <Text style={s.subtitle}>Blank quantities = No</Text>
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
            {(stock==="zero"||stock==="review")&&<Pressable style={[s.stockMark,{backgroundColor:stock==="review"?colors.amberSoft:colors.greenSoft}]} onPress={openInsights} accessibilityLabel={product.name+" "+(stock==="review"?"Check balance":"Zero balance")}>
              <Ionicons name={stock==="review"?"alert-circle-outline":"checkmark-circle-outline"} size={15} color={stock==="review"?colors.amber:colors.green}/>
              <Text style={[s.link,{color:stock==="review"?colors.amber:colors.green}]}>{stock==="review"?"Check balance · expected 0":"Zero balance"}</Text>
            </Pressable>}
            <View style={s.fields}>{product.fields.map(field=>{
              const key=fieldKey(product.id,field.id),value=values[key]??"";
              const invalid=quantity(value,field.unit)===null;
              const index=orderFields.findIndex(f=>f.key===key);
              return <View key={key} style={[s.field,product.fields.some(f=>f.id==="leg") && field.id==="store" && {flexBasis:"100%"},field.order && s.orderField]}>
                <Text style={[s.fieldLabel,field.order&&{color:colors.green,fontWeight:"800"}]}>{field.label}</Text>
                <View style={[s.inputRow,invalid&&{borderColor:colors.danger}]}>
                  <TextInput ref={ref=>{inputs.current[key]=ref;}} accessibilityLabel={product.name+" "+field.label+" "+field.unit}
                    value={value} onChangeText={value=>edit(key,value)} placeholder="0" placeholderTextColor={colors.muted}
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
        <Text style={s.localStatus}>{saving?"Saving…":saveError?"Not saved":book[today]?"Saved on this device":"New daily order"}</Text>
        <Pressable disabled={!shareReady} onPress={openPreview} style={[s.primary,!shareReady&&{opacity:.5}]}>
          <Ionicons name="logo-whatsapp" size={22} color="white"/><Text style={s.primaryText}>Preview & share</Text>
          <Ionicons name="chevron-forward" size={18} color="white"/>
        </Pressable>
      </View>
    </>}
    <Modal visible={stockDate!==null} animationType="slide" onRequestClose={()=>setStockDate(null)}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}><Text style={s.title}>Order insights</Text><Pressable style={s.close} onPress={()=>setStockDate(null)} accessibilityLabel="Close order insights"><Ionicons name="close" size={25} color={colors.ink}/></Pressable></View>
        <View style={s.insightTabs}>
          {([["stock","Stock checks"],["delivery","Delivery history"],["recommended","Recommended order"]] as const).map(([key,label])=>
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{selected:insightTab===key}} onPress={()=>{Keyboard.dismiss();setInsightTab(key);}} style={[s.insightTab,insightTab===key&&{backgroundColor:colors.greenSoft,borderColor:colors.green}]}>
              <Text style={[s.insightText,insightTab===key&&{color:colors.green}]}>{label}</Text>
            </Pressable>)}
        </View>
        {saveError&&<View style={[s.notice,{marginHorizontal:14,marginBottom:8,backgroundColor:colors.amberSoft}]}><Text style={[s.error,{flex:1}]}>Order planning not saved to device.</Text><Pressable onPress={()=>persist(dataRef.current)}><Text style={s.link}>Retry save</Text></Pressable></View>}
        {stockDate!==null&&(insightTab==="stock"?<OrderStockChecks checks={viewedChecks} date={viewedDate} dates={stockDates} onDateChange={setStockDate}/>
          :insightTab==="delivery"?<OrderDeliveryHistory checks={viewedDeliveries} date={viewedDate} dates={stockDates} onDateChange={setStockDate}/>
          :<RecommendedOrders rows={recommendations} date={today} onEdit={editPlanning} onApply={useRecommendation}/>)}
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
        <ScrollView contentContainerStyle={s.content}>
          {!historyEntries.length&&<Text style={s.subtitle}>No saved daily orders yet.</Text>}
          {historyEntries.map(entry=>{
            const state=orderStatus(entry.values,entry.products);
            return <Pressable key={entry.date} style={s.historyRow} onPress={()=>{
              setHistory(false);
              if(entry.date===today){if(state.ready)showPreview(entry);return;}
              if(state.ready)showPreview(entry);else Alert.alert("Incomplete order","This order was saved with invalid quantities.");
            }}>
              <View style={s.headerIcon}><Ionicons name="calendar-outline" size={20} color={colors.green}/></View>
              <View style={{flex:1}}><Text style={s.productName}>{displayOrderDate(entry.date)}{entry.date===today?" · Today":""}</Text>
                <Text style={s.subtitle}>{state.ready?state.ordered+" items to order":state.completed+"/"+entry.products.length+" products valid"}</Text></View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted}/>
            </Pressable>;
          })}
        </ScrollView>
      </SafeAreaView></SafeAreaProvider>
    </Modal>
    <Modal visible={!!preview&&!history} animationType="slide" onRequestClose={()=>{if(!sharing){if(messageDraft!==null)setMessageDraft(null);else closePreview();}}}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}>
          <Text style={[s.title,{flex:1}]}>{messageDraft!==null?"Edit message":"WhatsApp order"}</Text>
          <Pressable style={s.close} onPress={()=>{if(messageDraft!==null)setMessageDraft(null);else closePreview();}} disabled={sharing} accessibilityLabel="Close preview"><Ionicons name="close" size={25} color={colors.ink}/></Pressable>
        </View>
        {messageDraft!==null ? <>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <Text style={s.subtitle}>Changes apply to this message only. The saved quantities and reusable format stay unchanged.</Text>
            <TextInput multiline value={messageDraft} onChangeText={setMessageDraft} accessibilityLabel="Edit WhatsApp message"
              autoCapitalize="none" autoCorrect={false} textAlignVertical="top" style={s.messageEditor}/>
          </ScrollView>
          <View style={s.footer}>
            <View style={s.toolbar}>
              <Pressable style={[s.smallButton,{flex:1}]} onPress={()=>setMessageDraft(null)}><Text style={s.link}>Cancel</Text></Pressable>
              <Pressable style={[s.primary,{flex:1,minHeight:44}]} onPress={finishMessageEdit}><Ionicons name="checkmark" color="white" size={19}/><Text style={s.primaryText}>Done</Text></Pressable>
            </View>
          </View>
        </> : <>
          <ScrollView contentContainerStyle={s.content}>
            {preview && <>
              <View style={s.notice}><Ionicons name="logo-whatsapp" size={20} color={colors.green}/><Text style={[s.subtitle,{flex:1}]}>Choose the Seef Arad group in WhatsApp, then tap Send.</Text></View>
              <View style={s.toolbar}>
                <Pressable disabled={sharing} style={s.smallButton} onPress={()=>setMessageDraft(message)}>
                  <Ionicons name="pencil-outline" color={colors.brand} size={17}/><Text style={s.link}>Edit text</Text>
                </Pressable>
                {manualMessage!==null&&<Pressable disabled={sharing} style={s.smallButton} onPress={()=>setManualMessage(null)}>
                  <Ionicons name="refresh-outline" color={colors.brand} size={17}/><Text style={s.link}>Reset text</Text>
                </Pressable>}
              </View>
              {previewReview>0&&<View style={[s.notice,{backgroundColor:colors.amberSoft}]}><Ionicons name="alert-circle-outline" size={20} color={colors.amber}/><Text style={[s.subtitle,{flex:1,color:colors.ink}]}>{previewReview} {previewReview===1?"balance needs":"balances need"} review. Sharing is still available.</Text></View>}
              <View style={s.message}><OrderMessageText selectable style={s.messageText} message={message}/></View>
              {preview.date!==today && <Text style={s.error}>Archived order · {displayOrderDate(preview.date)}</Text>}
              {manualMessage!==null&&<Text style={s.subtitle}>Edited for this share only</Text>}
            </>}
          </ScrollView>
          <View style={s.footer}>
            <Pressable disabled={sharing||!preview||!message.trim()} onPress={()=>{if(preview)void share(preview);}} style={[s.primary,sharing&&{opacity:.6}]}>
              {sharing?<ActivityIndicator color="white"/>:<Ionicons name="logo-whatsapp" size={23} color="white"/>}
              <Text style={s.primaryText}>{sharing?"Opening…":"Share to WhatsApp"}</Text>
            </Pressable>
          </View>
        </>}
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
  insightTabs:{flexDirection:"row",gap:5,paddingHorizontal:14,paddingBottom:12},
  insightTab:{flex:1,minWidth:0,borderWidth:1,borderColor:colors.line,borderRadius:radius.md,backgroundColor:colors.surface,minHeight:47,paddingHorizontal:5,paddingVertical:6,alignItems:"center",justifyContent:"center"},
  insightText:{fontSize:11,fontWeight:"800",color:colors.muted,textAlign:"center"},
  modalHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:16,paddingVertical:10},
  close:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  notice:{flexDirection:"row",alignItems:"center",gap:8,padding:10,backgroundColor:colors.greenSoft,borderRadius:radius.md},
  message:{borderWidth:1,borderColor:colors.line,borderRadius:radius.lg,backgroundColor:colors.surface,padding:14},
  messageText:{fontSize:14,lineHeight:21,color:colors.ink},
  messageEditor:{minHeight:380,backgroundColor:colors.surface,borderColor:colors.line,borderWidth:1,borderRadius:radius.md,color:colors.ink,fontSize:14,lineHeight:21,padding:12},
  catalogueIcon:{width:38,height:44,alignItems:"center",justifyContent:"center"},
  historyRow:{flexDirection:"row",alignItems:"center",padding:12,gap:10,borderColor:colors.line,borderWidth:1,borderRadius:radius.md,backgroundColor:colors.surface}
}));
