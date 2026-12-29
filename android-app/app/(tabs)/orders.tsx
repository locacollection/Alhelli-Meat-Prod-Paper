import {useCallback,useEffect,useRef,useState} from "react";
import {ActivityIndicator,Alert,AppState,Keyboard,Linking,Modal,Pressable,ScrollView,Share,StyleSheet,Text,TextInput,View} from "react-native";
import {useFocusEffect} from "expo-router";
import {Ionicons} from "@expo/vector-icons";
import {SafeAreaProvider,SafeAreaView,useSafeAreaInsets} from "react-native-safe-area-context";
import {screenStyles,useAppearance} from "../../providers/appearance";
import {bahrainDate,buildOrderMessage,cleanOrderInput,displayOrderDate,fieldKey,fillOrderBlanks,orderFields,
  orderProducts,orderStatus,previousOrder,quantity,saveOrderValues,whatsappOrderUrl,
  type DailyOrder,type OrderBook,type OrderValues} from "../../lib/meat-order";
import {loadOrders,storeOrders} from "../../lib/order-storage";

const empty:OrderValues={};

export default function OrdersScreen(){
  const {mode,colors}=useAppearance(),s=styles(mode),insets=useSafeAreaInsets();
  const [today,setToday]=useState(bahrainDate);
  const [book,setBook]=useState<OrderBook>({});
  const bookRef=useRef<OrderBook>({});
  const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState(false);
  const [saving,setSaving]=useState(false),[saveError,setSaveError]=useState(false);
  const [attempted,setAttempted]=useState(false),[history,setHistory]=useState(false);
  const [preview,setPreview]=useState<DailyOrder|null>(null);
  const [sharing,setSharing]=useState(false);
  const pending=useRef<Promise<void>>(Promise.resolve());
  const revision=useRef(0);
  const scroll=useRef<ScrollView>(null);
  const inputs=useRef<Record<string,TextInput|null>>({});
  const offsets=useRef<Record<string,number>>({});
  const values=book[today]?.values??empty;
  const status=orderStatus(values);
  const previous=previousOrder(book,today);

  const refreshDay=useCallback(()=>setToday(bahrainDate()),[]);
  useFocusEffect(useCallback(()=>{
    refreshDay();
    const timer=setInterval(refreshDay,15000);
    const foreground=AppState.addEventListener("change",state=>{if(state==="active")refreshDay();});
    return ()=>{clearInterval(timer);foreground.remove();};
  },[refreshDay]));
  useEffect(()=>{setAttempted(false);setPreview(null);},[today]);
  async function load(){
    setLoading(true);setLoadError(false);
    try{const stored=await loadOrders();bookRef.current=stored;setBook(stored);}
    catch{setLoadError(true);}
    finally{setLoading(false);}
  }
  useEffect(()=>{void load();},[]);
  function persist(next:OrderBook){
    const sequence=++revision.current;
    bookRef.current=next;setBook(next);setSaving(true);setSaveError(false);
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
    persist(saveOrderValues(bookRef.current,today,next));
  }
  function edit(key:string,value:string){
    const next={...(bookRef.current[today]?.values??empty),[key]:cleanOrderInput(value)};
    update(next);
  }
  function usePrevious(){
    if(!previous)return;
    Alert.alert("Use previous order?","Copy quantities from "+displayOrderDate(previous.date)+" into today's order. Check them before sharing.",[
      {text:"Cancel",style:"cancel"},{text:"Copy quantities",onPress:()=>update({...previous.values})}
    ]);
  }
  function setBlanks(){
    const current=bookRef.current[today]?.values??empty;
    Alert.alert("Set blank quantities to No?","Use this only if all remaining blank quantities are zero. Existing amounts will stay unchanged.",[
      {text:"Cancel",style:"cancel"},{text:"Set to No",onPress:()=>update(fillOrderBlanks(current))}
    ]);
  }
  function reset(){
    Alert.alert("Clear today's order?","All entered quantities for today will be cleared. Previous orders stay saved.",[
      {text:"Cancel",style:"cancel"},{text:"Clear",style:"destructive",onPress:()=>{update({});setAttempted(false);}}
    ]);
  }
  function openPreview(){
    Keyboard.dismiss();
    if(bahrainDate()!==today){refreshDay();return;}
    const check=orderStatus(bookRef.current[today]?.values??empty);
    if(!check.ready){
      setAttempted(true);
      const first=check.invalid[0];
      scroll.current?.scrollTo({y:Math.max(0,(offsets.current[first.split(":")[0]]??0)-8),animated:true});
      inputs.current[first]?.focus();
      return;
    }
    const entry=bookRef.current[today];
    if(entry)setPreview({...entry,values:{...entry.values}});
  }
  async function share(entry:DailyOrder){
    if(sharing)return;
    if(entry.date===today && bahrainDate()!==today){setPreview(null);refreshDay();Alert.alert("Date changed","Please review today's new order.");return;}
    setSharing(true);
    try{
      const message=buildOrderMessage(entry.date,entry.values);
      // Wait for the current local draft to be saved before leaving the app.
      await pending.current;
      try{
        await Linking.openURL(whatsappOrderUrl(message));
      }catch{
        await Share.share({message,title:"Meat order · Seef Arad"},{dialogTitle:"Share meat order to WhatsApp"});
      }
      setPreview(null);
    }catch{
      Alert.alert("Could not share order","Check that the order is saved and WhatsApp is available, then try again.");
    }finally{setSharing(false);}
  }
  const historyEntries=Object.values(book).filter(e=>Object.values(e.values).some(v=>v.trim()))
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
          <View style={s.stat}><Text style={s.statNumber}>{status.completed}/{orderProducts.length}</Text><Text style={s.subtitle}>Products ready</Text></View>
          <View style={s.statDivider}/>
          <View style={s.stat}><Text style={[s.statNumber,{color:colors.green}]}>{status.ordered}</Text><Text style={s.subtitle}>Items to order</Text></View>
          <View style={s.statDivider}/>
          <View style={s.stat}><Text style={s.statNumber}>{status.filled}/{status.total}</Text><Text style={s.subtitle}>Fields entered</Text></View>
        </View>
        <View style={s.progress}><View style={[s.progressFill,{width:`${100*status.filled/status.total}%`}]}/></View>
        <View style={s.toolbar}>
          {previous && <Pressable style={s.smallButton} onPress={usePrevious}><Ionicons name="copy-outline" size={15} color={colors.brand}/><Text style={s.link}>Use previous</Text></Pressable>}
          <Pressable style={s.smallButton} onPress={setBlanks}><Ionicons name="checkmark-done-outline" size={17} color={colors.brand}/><Text style={s.link}>Blanks to No</Text></Pressable>
          <Pressable style={s.smallButton} onPress={reset} accessibilityLabel="Clear today's order"><Ionicons name="refresh-outline" color={colors.danger} size={17}/><Text style={[s.link,{color:colors.danger}]}>Clear</Text></Pressable>
        </View>
        {saveError && <View style={s.notice}><Text style={[s.error,{flex:1}]}>Order not saved to device.</Text><Pressable onPress={()=>persist(bookRef.current)}><Text style={s.link}>Retry save</Text></Pressable></View>}
        {attempted && !status.ready && <Text style={s.error}>Enter the remaining quantities or use No for zero.</Text>}
        {orderProducts.map(product=>{
          const complete=!status.invalid.some(k=>k.startsWith(product.id+":"));
          return <View key={product.id} onLayout={e=>{offsets.current[product.id]=e.nativeEvent.layout.y;}} style={s.card}>
            <View style={s.cardHeading}>
              <Text style={s.productName}>{product.name}</Text>
              {complete&&<Ionicons name="checkmark-circle" size={19} color={colors.green} accessibilityLabel="Product complete"/>}
            </View>
            <View style={s.fields}>{product.fields.map(field=>{
              const key=fieldKey(product.id,field.id),value=values[key]??"";
              const invalid=quantity(value,field.unit)===null && (value!=="" || (attempted && !field.optional));
              const index=orderFields.findIndex(f=>f.key===key);
              return <View key={key} style={[s.field,product.id==="pakistani" && field.id==="store" && {flexBasis:"100%"},field.order && s.orderField]}>
                <Text style={[s.fieldLabel,field.order&&{color:colors.green,fontWeight:"800"}]}>{field.label}{field.optional?" (optional)":""}</Text>
                <View style={[s.inputRow,invalid&&{borderColor:colors.danger}]}>
                  <TextInput ref={ref=>{inputs.current[key]=ref;}} accessibilityLabel={product.name+" "+field.label+" "+field.unit}
                    value={value} onChangeText={value=>edit(key,value)} placeholder="—" placeholderTextColor={colors.muted}
                    keyboardType={field.unit==="pcs"?"number-pad":"decimal-pad"} returnKeyType={index<orderFields.length-1?"next":"done"}
                    submitBehavior="submit" onSubmitEditing={()=>{const next=orderFields[index+1];if(next)inputs.current[next.key]?.focus();else Keyboard.dismiss();}}
                    selectTextOnFocus maxLength={10} style={s.input}/>
                  <Text style={s.unit}>{field.unit}</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={"Set "+product.name+" "+field.label+" to no "+field.unit}
                    onPress={()=>edit(key,"0")} style={[s.no,quantity(value,field.unit)===0&&{backgroundColor:colors.greenSoft}]}>
                    <Text style={[s.noText,quantity(value,field.unit)===0&&{color:colors.green}]}>No</Text>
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
    <Modal visible={history} animationType="slide" onRequestClose={()=>setHistory(false)}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}><Text style={s.title}>Order history</Text><Pressable style={s.close} onPress={()=>setHistory(false)} accessibilityLabel="Close order history"><Ionicons name="close" size={25} color={colors.ink}/></Pressable></View>
        <ScrollView contentContainerStyle={s.content}>
          {!historyEntries.length&&<Text style={s.subtitle}>No saved daily orders yet.</Text>}
          {historyEntries.map(entry=>{
            const state=orderStatus(entry.values);
            return <Pressable key={entry.date} style={s.historyRow} onPress={()=>{
              setHistory(false);
              if(entry.date===today){if(state.ready)setPreview(entry);return;}
              if(state.ready)setPreview(entry);else Alert.alert("Incomplete order","This order was saved with missing or invalid quantities.");
            }}>
              <View style={s.headerIcon}><Ionicons name="calendar-outline" size={20} color={colors.green}/></View>
              <View style={{flex:1}}><Text style={s.productName}>{displayOrderDate(entry.date)}{entry.date===today?" · Today":""}</Text>
                <Text style={s.subtitle}>{state.ready?state.ordered+" items to order":state.completed+"/"+orderProducts.length+" products ready"}</Text></View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted}/>
            </Pressable>;
          })}
        </ScrollView>
      </SafeAreaView></SafeAreaProvider>
    </Modal>
    <Modal visible={!!preview&&!history} animationType="slide" onRequestClose={()=>{if(!sharing)setPreview(null);}}>
      <SafeAreaProvider><SafeAreaView style={s.page}>
        <View style={s.modalHeader}><Text style={s.title}>WhatsApp order</Text><Pressable style={s.close} onPress={()=>setPreview(null)} disabled={sharing} accessibilityLabel="Close preview"><Ionicons name="close" size={25} color={colors.ink}/></Pressable></View>
        <ScrollView contentContainerStyle={s.content}>
          {preview && <>
            <View style={s.notice}><Ionicons name="logo-whatsapp" size={20} color={colors.green}/><Text style={[s.subtitle,{flex:1}]}>Choose the Seef Arad group in WhatsApp, then tap Send.</Text></View>
            <View style={s.message}><Text selectable style={s.messageText}>{buildOrderMessage(preview.date,preview.values)}</Text></View>
            {preview.date!==today && <Text style={s.error}>Archived order · {displayOrderDate(preview.date)}</Text>}
          </>}
        </ScrollView>
        <View style={s.footer}>
          <Pressable disabled={sharing||!preview} onPress={()=>{if(preview)void share(preview);}} style={[s.primary,sharing&&{opacity:.6}]}>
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
  progress:{height:5,borderRadius:5,backgroundColor:colors.line,overflow:"hidden"},
  progressFill:{height:"100%",backgroundColor:colors.green,borderRadius:5},
  toolbar:{flexDirection:"row",flexWrap:"wrap",gap:7},
  smallButton:{minHeight:40,borderRadius:radius.md,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line,paddingHorizontal:9,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:5},
  link:{fontWeight:"700",fontSize:12,color:colors.brand},
  card:{borderRadius:radius.lg,backgroundColor:colors.surface,borderColor:colors.line,borderWidth:1,padding:11,gap:10},
  cardHeading:{flexDirection:"row",alignItems:"center",gap:7},
  productName:{fontWeight:"800",fontSize:14,color:colors.ink,flexShrink:1},
  fields:{flexDirection:"row",flexWrap:"wrap",gap:8},
  field:{flexBasis:"46%",flexGrow:1,minWidth:125,gap:4,padding:5,borderRadius:radius.sm},
  orderField:{backgroundColor:colors.greenSoft},
  fieldLabel:{fontSize:11,fontWeight:"700",color:colors.muted},
  inputRow:{flexDirection:"row",alignItems:"center",minHeight:43,borderWidth:1,borderColor:colors.line,backgroundColor:colors.surface,borderRadius:radius.sm,overflow:"hidden"},
  input:{flex:1,minWidth:20,fontSize:16,fontWeight:"700",paddingHorizontal:7,paddingVertical:8,color:colors.ink,fontVariant:["tabular-nums"]},
  unit:{fontSize:11,color:colors.muted,marginRight:4},
  no:{minHeight:41,minWidth:32,alignItems:"center",justifyContent:"center",borderLeftWidth:1,borderColor:colors.line,paddingHorizontal:3},
  noText:{fontSize:11,color:colors.muted,fontWeight:"700"},
  fieldError:{color:colors.danger,fontSize:10},
  error:{color:colors.danger,fontWeight:"600",fontSize:12,lineHeight:18},
  footer:{paddingHorizontal:14,paddingTop:8,paddingBottom:10,borderTopWidth:1,borderColor:colors.line,backgroundColor:colors.surface,gap:5},
  primary:{backgroundColor:"#087660",minHeight:52,borderRadius:radius.md,flexDirection:"row",justifyContent:"center",alignItems:"center",gap:9,paddingHorizontal:12},
  primaryText:{fontWeight:"800",color:"white",fontSize:16},
  localStatus:{textAlign:"center",fontSize:11,color:colors.muted},
  center:{flex:1,alignItems:"center",justifyContent:"center",padding:20,gap:10},
  modalHeader:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",paddingHorizontal:16,paddingVertical:10},
  close:{width:44,height:44,alignItems:"center",justifyContent:"center"},
  notice:{flexDirection:"row",alignItems:"center",gap:8,padding:10,backgroundColor:colors.greenSoft,borderRadius:radius.md},
  message:{borderWidth:1,borderColor:colors.line,borderRadius:radius.lg,backgroundColor:colors.surface,padding:14},
  messageText:{fontSize:14,lineHeight:21,color:colors.ink},
  historyRow:{flexDirection:"row",alignItems:"center",padding:12,gap:10,borderColor:colors.line,borderWidth:1,borderRadius:radius.md,backgroundColor:colors.surface}
}));
