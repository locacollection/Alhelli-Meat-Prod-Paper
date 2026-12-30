import {LabelRepair} from "./LabelRepair";
import {printedEans,suggestSticker,type Suggestion} from "../lib/smart-scan";
import { useState,useMemo,useRef } from "react";
import {ZoomSurface} from "./ZoomSurface";
import {SafeAreaProvider,SafeAreaView} from "react-native-safe-area-context";
import { Alert, Image, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { screenStyles, useAppearance } from "../providers/appearance";
import {barcodeReviewError,applyPriceChoice,priceChoices,quickReviewPhotoHeight} from "../lib/quick-review";
import { shortIssue } from "../lib/review-display";
import { checkOtherTotal,checkRate,checkTotal,printEvidence,stickerText,printWarning,decodeBarcode, formatKg, formatMoney, verifyProductionLabel, type LabelEntry, type LabelIssue, type ProductionRecipe, fixed3 } from "../lib/production-core";

export function IssuePanel({issues,entries,sheets,open}:{
  issues:LabelIssue[];entries:LabelEntry[];sheets:{sheetId:string;photoNumber:number}[];
  open:(id:string)=>void;
}) {
  const {mode,colors}=useAppearance();
  const s=styles(mode);
  const [expanded,setExpanded]=useState(false);
  if (!issues.length) return null;
  const rows=new Map(entries.map((entry,i)=>[entry.id,{entry,number:i+1}]));
  const groups=new Map<string,Set<string>>();
  for(const issue of issues){
    const reason=issue.reason.replace(/^Label \d+: /,"");
    const ids=groups.get(reason)??new Set<string>();
    ids.add(issue.entryId);
    groups.set(reason,ids);
  }
  return <View style={s.issues}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)} style={s.row}>
      <Ionicons name="alert-circle-outline" size={18} color={colors.amber}/>
      <Text style={[s.heading,{flex:1}]}>Needs attention</Text>
      <Text style={s.link}>{expanded?"Less":"Details"}</Text>
      <Ionicons name={expanded?"chevron-up":"chevron-down"} size={15} color={colors.brand}/>
    </Pressable>
    {[...groups].map(([reason,ids])=>
      <View key={reason} style={s.issue}>
        <Text style={s.reason}>{shortIssue(reason)}</Text>
        {expanded && shortIssue(reason)!==reason && <Text style={s.detail}>{reason}</Text>}
        {[...ids].map(id=>{
          const row=rows.get(id);
          if(!row)return null;
          const sheet=sheets.find(p=>p.sheetId===row.entry.sheetId);
          const location=sheet?"Sheet "+sheet.photoNumber+" · #"+(row.entry.sheetOrder??row.number):"#"+row.number;
          return <Pressable key={id} accessibilityRole="button" accessibilityLabel={"Review label "+location}
            onPress={()=>open(id)} style={[s.row,{minHeight:44,flexWrap:"wrap"}]}>
            <Text style={s.link}>Review label</Text>
            <Text style={s.detail}>{location}</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.brand}/>
          </Pressable>;
        })}
      </View>)}
  </View>;
}

type CardProps = {
  entry:LabelEntry; recipe:ProductionRecipe; number:number;
  owners:Map<string,ProductionRecipe>; apply:(idea:Suggestion)=>void;
  replace:(row:LabelEntry)=>void;
  correct:(raw:string)=>void; edit:()=>void; confirm:()=>void; remove:()=>void;
  single?:boolean; quick?:boolean; sheetNumber?:number; preferredRate?:string; move?:(delta:number)=>void; reopen?:()=>void;
};
export function ReviewCard({replace,owners,apply,entry,recipe,number,correct,edit,confirm,remove,single=false,quick=false,sheetNumber,preferredRate,move,reopen}:CardProps) {
  const {mode,colors}=useAppearance();
  const s=styles(mode);
  const [large,setLarge]=useState(false);
  const [details,setDetails]=useState(false);
  const [raw,setRaw]=useState(entry.barcode);
  const [typing,setTyping]=useState(false);
  const [repairOpen,setRepairOpen]=useState(false);
  const [showPrices,setShowPrices]=useState(false);
  const [reviewHeight,setReviewHeight]=useState(0);
  const moveRef=useRef(move);
  moveRef.current=move;
  const swipe=useMemo(()=>PanResponder.create({
    onMoveShouldSetPanResponder:(_,g)=>!!moveRef.current && Math.abs(g.dx)>24 && Math.abs(g.dx)>Math.abs(g.dy)*1.5,
    onPanResponderRelease:(_,g)=>{if(Math.abs(g.dx)>55) moveRef.current?.(g.dx<0?1:-1);}
  }),[]);
  const invalid=!entry.manualPlu && "error" in decodeBarcode(entry.barcode,recipe);
  const possible=entry.reviewReason?.startsWith("Possible missed");
  const conflict=entry.reviewReason?.startsWith("Conflicting reads");
  const idea=useMemo(()=>entry.photoUri && !conflict && (invalid || !entry.weight || !entry.unit || !entry.printed)
    ? suggestSticker(entry,owners) : null,[entry,owners,conflict,invalid]);
  const check=useMemo(()=>verifyProductionLabel(entry,recipe,"photo"),[entry,recipe]);
  const choices=useMemo(()=>quick && !check.ok?priceChoices(entry,recipe,preferredRate):[],[quick,check.ok,entry,recipe,preferredRate]);
  const code=entry.manualPlu ?? entry.barcode.slice(2,6);
  const product=recipe.issue?.code===code ? recipe.issue : recipe.outputs.find(p=>p.code===code);
  const evidence=useMemo(()=>printEvidence(stickerText(entry)),[entry.ocrText,entry.smartText]);
  const issue=check.ok&&"visualIssue" in check?check.visualIssue:null;
  const checkBarcodeTotal=issue===checkTotal||issue===checkOtherTotal;
  const checkUnit=issue===checkRate;
  const visual=check.ok&&entry.fromPhoto&&!entry.confirmed&&!possible&&!conflict&&
    (issue||!evidence.weight.length||!evidence.unit.length);
  const warning=!check.ok ? check.reason : visual?(issue?issue+" OCR read "+(checkUnit?evidence.unit:evidence.printed).map(formatMoney).join(" / ")+".":"Compare the displayed values with the photo, then tap Confirm."):entry.reviewReason;
  const valueFields=[
    {title:"Weight",value:check.ok?formatKg(check.grams):entry.weight,unit:"kg",field:"weight" as const},
    {title:"Price",value:check.ok?formatMoney(check.unit):entry.unit,unit:"BD/kg",field:"unit" as const},
    {title:"Total",value:check.ok?formatMoney(check.printed):entry.printed,unit:"BD",field:"printed" as const}
  ];
  const blocked=warning===printWarning;
  const training=recipe.training?.[code]?.find(v=>v.id===entry.matchedProfileId||
    (evidence.unit.length===1&&v.unitPriceFils===evidence.unit[0]));
  const inactive=!training&&!checkUnit&&evidence.unit.length===1&&!!product&&!recipe.reviewGrn?.[code]&&
    !recipe.priceVersions[code]?.some(rate=>rate.unitPriceFils===evidence.unit[0]);
  const values=valueFields.map(({title,value,unit,field})=>{
    const common=choices.length && choices.every(c=>c[field]===choices[0][field])?choices[0][field]:"";
    const readings=evidence[field],shown=value||common;
    const uncertain=(field==="printed"&&checkBarcodeTotal)||(field==="unit"&&checkUnit);
    const mismatch=!uncertain&&(readings.some(n=>n!==fixed3(shown))||(field==="unit"&&inactive));
    const matched=!uncertain&&!mismatch&&!conflict&&check.ok&&(!entry.fromPhoto||readings.length===1);
    return {title,value:shown,unit,matched,mismatch,readings};
  });
  const barcodeError=barcodeReviewError(raw,owners);
  const alternatives=conflict?printedEans([entry.smartText,entry.ocrText].join("\n")).filter(n=>n!==entry.barcode && !barcodeReviewError(n,owners)):[];
  const canQuickConfirm=check.ok && !conflict && !possible && raw===entry.barcode;
  const wide=quick || !entry.photoUri;
  const manualPanel=entry.manualPlu || (!entry.confirmed && (entry.fromPhoto || entry.photoUri));
  const content=<>
    <View style={s.row}>
      <View style={{flex:1}}>
        <Text style={s.heading}><Text style={s.link}>{sheetNumber?("Sheet "+sheetNumber+" · "):""}#{number}  </Text>{possible?"Possible missed sticker":product?.name ?? "Unknown product"}</Text>
        <Text style={s.detail}>{entry.manualPlu?"Manual PLU "+entry.manualPlu:entry.barcode || "Unreadable"}{product?(entry.kind==="input"?" · Input":" · Output"):""}{entry.sheetColumn ? " · C"+entry.sheetColumn+" R"+(entry.sheetRow??"–"):""}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={"Remove label "+number} style={s.icon}
        onPress={single?()=>Alert.alert("Remove label #"+number+"?",entry.barcode||"Remove this sticker from the batch?",[
          {text:"Cancel",style:"cancel"},{text:"Remove",style:"destructive",onPress:remove}
        ]):remove}>
        <Ionicons name="trash-outline" color={colors.danger} size={18}/>
      </Pressable>
    </View>
    <View style={{flexDirection:wide?"column":"row",gap:10,marginVertical:8}}>
      {!!entry.photoUri && <View {...(quick?swipe.panHandlers:{})} style={quick?{width:"100%",height:quickReviewPhotoHeight(reviewHeight)}:{flex:1.55,minHeight:112}}>
        <Pressable accessibilityRole="button" accessibilityLabel="Enlarge and zoom sticker" onPress={()=>setLarge(true)}
          style={[s.photo,{flex:1}]}>
          <Image source={{uri:entry.photoUri}} resizeMode="contain" style={StyleSheet.absoluteFill}/>
          {quick && <View style={s.zoomButton}><Ionicons name="expand-outline" size={19} color={colors.ink}/></View>}
        </Pressable>
      </View>}
      <View style={[s.values,wide?{flexDirection:"row",flexWrap:"wrap"}:{flex:1}]}>
        {values.map(({title,value,unit,matched,mismatch,readings})=><View key={title} style={wide?{flex:1,minWidth:75}:undefined}>
          <Text style={s.caption}>{title} · {unit}</Text>
          <View style={{flexDirection:"row",alignItems:"center",gap:4}}>
            {(quick||mismatch) && <Ionicons name={mismatch?"close-circle":matched?"checkmark-circle":value?"alert-circle-outline":"help-circle-outline"}
              size={14} color={mismatch?colors.danger:matched?colors.green:colors.amber}/>}
            <Text style={[s.value,quick&&{fontSize:17},mismatch&&{color:colors.danger}]}>{value || "—"}</Text>
          </View>
          {mismatch&&readings.length>0&&<Text style={[s.caption,{color:colors.danger}]}>Read {readings.map(formatMoney).join(" / ")}</Text>}
        </View>)}
      </View>
    </View>
    {large && !!entry.photoUri && <Modal visible animationType="fade" onRequestClose={()=>setLarge(false)}>
      <SafeAreaProvider><SafeAreaView style={{flex:1,backgroundColor:"#0c1727"}}>
        <View style={{flexDirection:"row",alignItems:"center",padding:14,gap:10}}>
          <Text numberOfLines={2} style={{color:"white",fontSize:17,fontWeight:"700",flex:1}}>#{number} · {product?.name ?? "Sticker"}</Text>
          <Pressable accessibilityLabel="Close sticker preview" onPress={()=>setLarge(false)} style={{padding:10}}>
            <Ionicons name="close" size={26} color="white"/>
          </Pressable>
        </View>
        <View style={{flex:1,overflow:"hidden"}}>
          <ZoomSurface><Image source={{uri:entry.photoUri}} resizeMode="contain" style={StyleSheet.absoluteFillObject}/></ZoomSurface>
        </View>
      </SafeAreaView></SafeAreaProvider>
    </Modal>}
    {!!warning && <Pressable accessibilityRole="button" accessibilityState={{expanded:details}}
      onPress={()=>setDetails(!details)} style={s.warning}>
      <View style={{flexDirection:"row",alignItems:"center",gap:5}}>
        <Ionicons name="alert-circle-outline" color={colors.amber} size={17}/>
        <Text style={[s.reason,{flex:1}]}>{training&&!check.ok?"Edit · Check printed weight and training price":visual?(checkBarcodeTotal?"Check total · "+formatMoney(check.printed)+" BD from barcode":checkUnit?"Check price · "+formatMoney(check.unit)+" BD/kg on sticker":"Check photo, then confirm"):inactive?"Price "+formatMoney(evidence.unit[0])+" BD/kg is not active · check Products":blocked?"Printed values conflict · check price or rescan":possible?"Check sticker details":conflict?"Conflicting reads · check barcode":check.ok?"Check printed values":shortIssue(warning)}</Text>
        <Ionicons name={details?"chevron-up":"chevron-down"} color={colors.amber} size={16}/>
      </View>
      {details && <Text style={s.detail}>{warning}</Text>}
    </Pressable>}
    {quick && !!choices.length && <View style={s.assist}>
      <Text style={[s.heading,{marginTop:10}]}>Match printed price & weight</Text>
      {choices.slice(0,showPrices?choices.length:4).map(choice=><Pressable key={choice.key} accessibilityRole="button"
        onPress={()=>{const row=applyPriceChoice(entry,recipe,choice);if(row)replace(row);}}
        style={[s.choice,{borderColor:colors.line,backgroundColor:colors.surface}]}>
        <View style={{flex:1,gap:3}}>
          <Text style={s.value}>{choice.weight} kg · {choice.unit} BD/kg</Text>
          <Text style={s.detail}>Total {choice.printed} BD{preferredRate===choice.unit?" · Last used":""}</Text>
        </View>
        <Ionicons name="chevron-forward" size={19} color={colors.brand}/>
      </Pressable>)}
      {choices.length>4 && <Pressable style={s.row} accessibilityRole="button" onPress={()=>setShowPrices(!showPrices)}>
        <Text style={s.link}>{showPrices?"Show fewer":"Show all "+choices.length+" choices"}</Text>
      </Pressable>}
    </View>}
    {idea && (!quick || !choices.length) && <View style={s.assist}>
      <View style={s.row}>
        <Text style={[s.heading,{flex:1}]}>{invalid?idea.product:"Suggested values"}</Text>
        <Pressable accessibilityRole="button" style={s.edit} onPress={()=>apply(idea)}>
          <Text style={s.link}>Use suggestion</Text>
        </Pressable>
      </View>
      {invalid && <Text style={s.detail}>{idea.barcode}</Text>}
      <Text style={s.value}>{idea.weight} kg × {idea.unit} BD/kg · {idea.printed} BD</Text>
    </View>}
    {conflict && !entry.confirmed && <View style={{gap:5,marginVertical:6}}>
      <Text style={s.heading}>Which barcode is printed on this sticker?</Text>
      {[entry.barcode,...alternatives].filter(n=>n && !barcodeReviewError(n,owners)).map(n=>
        <Pressable key={n} accessibilityRole="button" onPress={()=>setRaw(n)}
          style={[s.choice,{borderColor:raw===n?colors.brand:colors.line,minHeight:46,marginTop:0}]}>
          <Ionicons name={raw===n?"radio-button-on":"radio-button-off"} size={18} color={colors.brand}/>
          <Text style={[s.value,{letterSpacing:1}]}>{n}</Text>
        </Pressable>)}
      <Text style={s.caption}>Compare all 13 digits or enter the printed number below.</Text>
    </View>}
    {quick && !entry.confirmed && <View style={[s.row,{flexWrap:"wrap",gap:6,marginVertical:4}]}>
      {!invalid && !entry.manualPlu && <Pressable accessibilityRole="button" style={[s.edit,{flex:1}]} onPress={edit}>
        <Ionicons name="pencil-outline" size={16} color={colors.brand}/><Text style={s.link}>Edit</Text>
      </Pressable>}
      {!entry.manualPlu && !conflict && <Pressable accessibilityRole="button" accessibilityState={{expanded:typing}} style={[s.edit,{flex:1}]}
        onPress={()=>{if(typing)setRaw(entry.barcode);setTyping(!typing);}}>
        <Ionicons name="barcode-outline" size={16} color={colors.brand}/><Text style={s.link}>{typing?"Hide":"Barcode"}</Text>
      </Pressable>}
      {manualPanel && !invalid && !possible && !entry.manualPlu && <Pressable accessibilityRole="button" accessibilityState={{expanded:repairOpen}}
        style={[s.edit,{flex:1}]} onPress={()=>setRepairOpen(!repairOpen)}>
        <Ionicons name="scan-outline" size={16} color={colors.brand}/><Text style={s.link}>{repairOpen?"Hide":"Repair"}</Text>
      </Pressable>}
    </View>}
    {manualPanel && (!quick || repairOpen || invalid || possible || entry.manualPlu) &&
      <LabelRepair key={JSON.stringify([entry.barcode,entry.manualPlu,entry.confirmed,entry.photoUri,entry.ocrText])}
        entry={entry} owners={owners} replace={replace}/>}
    {!quick && invalid && !entry.confirmed && !entry.manualPlu && !conflict && <Pressable accessibilityRole="button" style={s.row} onPress={()=>{if(typing)setRaw(entry.barcode);setTyping(!typing);}}>
      <Ionicons name="barcode-outline" size={17} color={colors.brand}/>
      <Text style={s.link}>{typing?"Hide barcode":invalid?"Enter barcode":"Correct barcode"}</Text>
    </Pressable>}
    {((typing && (invalid || quick)) || conflict) && !entry.confirmed && !entry.manualPlu && <View style={s.row}>
      <TextInput accessibilityLabel="Correct barcode" value={raw} onChangeText={value=>setRaw(value.replace(/\D/g,"").slice(0,13))}
        selectTextOnFocus={false} keyboardType="number-pad" maxLength={13} placeholder="13-digit barcode" placeholderTextColor={colors.muted}
        style={{flex:1,color:colors.ink,borderBottomWidth:1,borderColor:colors.line,minHeight:44}}/>
      {(!quick || !conflict) && <Pressable style={s.edit} onPress={()=>correct(raw)}><Text style={s.link}>Apply barcode</Text></Pressable>}
    </View>}
    {(!quick || (single && entry.confirmed)) && <View style={[s.row,{flexWrap:"wrap",marginTop:3}]}>
      {entry.confirmed && <Text style={s.done}>{entry.autoConfirmed?"Auto-confirmed":"Confirmed"}</Text>}
      {entry.confirmed && reopen && <Pressable accessibilityRole="button" style={s.edit} onPress={reopen}>
        <Ionicons name="arrow-undo-outline" size={16} color={colors.brand}/><Text style={s.link}>Reopen</Text>
      </Pressable>}
      <View style={{flex:1}}/>
      {!invalid && !entry.manualPlu && <Pressable accessibilityRole="button" style={s.edit} onPress={edit}>
        <Ionicons name="pencil-outline" size={16} color={colors.brand}/>
        <Text style={s.link}>{check.ok?"Edit":"Correct label"}</Text>
      </Pressable>}
      {!quick && !entry.confirmed && canQuickConfirm && <Pressable accessibilityRole="button" onPress={confirm} style={s.confirm}>
        <Ionicons name="checkmark" size={18} color="white"/><Text style={s.confirmText}>Confirm</Text>
      </Pressable>}
    </View>}
  </>;

  // The action dock is a sibling of the scrollable detail area. It cannot be
  // displaced by an unusually tall sticker, price choices or repair controls.
  if(quick) return <View style={s.quickFrame}>
    <ScrollView style={s.quickBody} onLayout={event=>setReviewHeight(event.nativeEvent.layout.height)}
      contentContainerStyle={{flexGrow:1}} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
      <View style={[s.card,{marginBottom:0}]}>{content}</View>
    </ScrollView>
    {!entry.confirmed && <View style={s.quickDock}>
      {conflict?<Pressable accessibilityRole="button" disabled={!!barcodeError} onPress={()=>correct(raw)}
        style={[s.confirm,{minHeight:54,justifyContent:"center",opacity:barcodeError?0.55:1}]}>
        <Text style={[s.confirmText,{fontSize:15,textAlign:"center"}]}>{barcodeError || (raw===entry.barcode?"Printed barcode matches":"Use corrected barcode")}</Text>
      </Pressable>:<Pressable accessibilityRole="button" accessibilityState={{disabled:!canQuickConfirm}}
      disabled={!canQuickConfirm} onPress={confirm}
      style={[s.confirm,{minHeight:54,justifyContent:"center",opacity:canQuickConfirm?1:0.45}]}>
      <Ionicons name="checkmark-circle-outline" size={21} color="white"/>
      <Text style={[s.confirmText,{fontSize:16}]}>{canQuickConfirm?(single?"Confirm":"Confirm & Next"):"Correct label to confirm"}</Text>
      </Pressable>}
    </View>}
  </View>;
  return <View style={s.card}>{content}</View>;
}

const styles=screenStyles(({colors,radius})=>StyleSheet.create({
  row:{flexDirection:"row",alignItems:"center",gap:6,minHeight:44},
  quickFrame:{flex:1,minHeight:0},
  quickBody:{flex:1,minHeight:0},
  quickDock:{flexShrink:0,paddingTop:8,paddingBottom:8,backgroundColor:colors.canvas},
  card:{paddingHorizontal:11,paddingTop:10,paddingBottom:7,marginBottom:12,borderRadius:radius.md,borderColor:colors.line,borderWidth:1,backgroundColor:colors.surface},
  heading:{color:colors.ink,fontWeight:"800",fontSize:14,lineHeight:19},
  icon:{width:44,height:44,alignItems:"center",justifyContent:"center",marginRight:-7},
  detail:{color:colors.muted,fontSize:12,lineHeight:17,marginTop:3},
  photo:{borderRadius:radius.sm,backgroundColor:colors.canvas,overflow:"hidden"},
  zoomButton:{position:"absolute",right:8,top:8,padding:8,borderRadius:8,backgroundColor:colors.surface},
  choice:{minHeight:62,borderWidth:1,borderRadius:radius.sm,marginTop:8,padding:10,flexDirection:"row",alignItems:"center",gap:8},
  values:{justifyContent:"space-between",gap:5},
  caption:{color:colors.muted,fontSize:11,lineHeight:15},
  value:{fontSize:15,fontWeight:"800",color:colors.ink,fontVariant:["tabular-nums"],lineHeight:19},
  assist:{borderRadius:radius.sm,backgroundColor:colors.blueSoft,paddingHorizontal:10,paddingBottom:8,marginVertical:5},
  warning:{paddingHorizontal:8,paddingVertical:9,backgroundColor:colors.amberSoft,borderRadius:radius.sm,marginBottom:4},
  reason:{color:colors.amber,fontWeight:"700",fontSize:12,lineHeight:17},
  link:{color:colors.brand,fontSize:13,fontWeight:"700"},
  edit:{minHeight:44,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:5,paddingHorizontal:9,backgroundColor:colors.blueSoft,borderRadius:radius.sm},
  confirm:{minHeight:44,flexDirection:"row",alignItems:"center",gap:5,paddingHorizontal:13,backgroundColor:colors.green,borderRadius:radius.sm},
  confirmText:{color:"white",fontWeight:"700",fontSize:13},
  done:{color:colors.green,fontSize:12,fontWeight:"700"},
  issues:{backgroundColor:colors.amberSoft,borderRadius:radius.md,paddingHorizontal:11,marginTop:10},
  issue:{paddingVertical:5},
  numbers:{color:colors.ink,fontVariant:["tabular-nums"],fontSize:13,lineHeight:19,marginTop:2}
}));
