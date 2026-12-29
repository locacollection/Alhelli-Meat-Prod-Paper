import {LabelRepair} from "./LabelRepair";
import {suggestSticker,type Suggestion} from "../lib/smart-scan";
import { useState,useMemo } from "react";
import {ZoomSurface} from "./ZoomSurface";
import {SafeAreaProvider,SafeAreaView} from "react-native-safe-area-context";
import { Image, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { screenStyles, useAppearance } from "../providers/appearance";
import { groupIssues, shortIssue } from "../lib/review-display";
import { decodeBarcode, formatKg, formatMoney, verifyProductionLabel, type LabelEntry, type ProductionRecipe } from "../lib/production-core";

export function IssuePanel({errors,open}:{errors:string[];open:()=>void}) {
  const {mode,colors}=useAppearance();
  const s=styles(mode);
  const [expanded,setExpanded]=useState(false);
  if (!errors.length) return null;
  return <View style={s.issues}>
    <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>setExpanded(!expanded)} style={s.row}>
      <Ionicons name="alert-circle-outline" size={18} color={colors.amber}/>
      <Text style={[s.heading,{flex:1}]}>Needs attention</Text>
      <Text style={s.link}>{expanded?"Less":"Details"}</Text>
      <Ionicons name={expanded?"chevron-up":"chevron-down"} size={15} color={colors.brand}/>
    </Pressable>
    {groupIssues(errors).map(({title,reason,labels},i)=>
      <View key={i} style={s.issue}>
        <Text style={s.reason}>{title}</Text>
        {!!labels.length && <Text style={s.numbers}>{labels.length===1?"Label":"Labels"} {labels.join(", ")}</Text>}
        {expanded && title!==reason && <Text style={s.detail}>{reason}</Text>}
      </View>)}
    <Pressable accessibilityRole="button" onPress={open} style={s.row}>
      <Text style={s.link}>Review labels</Text>
      <Ionicons name="arrow-forward" size={16} color={colors.brand}/>
    </Pressable>
  </View>;
}

type CardProps = {
  entry:LabelEntry; recipe:ProductionRecipe; number:number;
  owners:Map<string,ProductionRecipe>; apply:(idea:Suggestion)=>void;
  replace:(row:LabelEntry)=>void;
  correct:(raw:string)=>void; edit:()=>void; confirm:()=>void; remove:()=>void;
};
export function ReviewCard({replace,owners,apply,entry,recipe,number,correct,edit,confirm,remove}:CardProps) {
  const {mode,colors}=useAppearance();
  const s=styles(mode);
  const [large,setLarge]=useState(false);
  const [details,setDetails]=useState(false);
  const [raw,setRaw]=useState(entry.barcode);
  const [typing,setTyping]=useState(false);
  const invalid=!entry.manualPlu && "error" in decodeBarcode(entry.barcode,recipe);
  const possible=entry.reviewReason?.startsWith("Possible missed");
  const conflict=entry.reviewReason?.startsWith("Conflicting reads");
  const idea=useMemo(()=>entry.photoUri && !conflict && (invalid || !entry.weight || !entry.unit || !entry.printed)
    ? suggestSticker(entry,owners) : null,[entry,owners,conflict,invalid]);
  const check=verifyProductionLabel(entry,recipe);
  const code=entry.manualPlu ?? entry.barcode.slice(2,6);
  const product=recipe.issue?.code===code ? recipe.issue : recipe.outputs.find(p=>p.code===code);
  const warning=!check.ok ? check.reason : entry.reviewReason;
  const values=[
    ["Weight",check.ok ? formatKg(check.grams):entry.weight,"kg"],
    ["Price",check.ok ? formatMoney(check.unit):entry.unit,"BD/kg"],
    ["Total",check.ok ? formatMoney(check.printed):entry.printed,"BD"]
  ];
  const wide=!entry.photoUri;
  return <View style={s.card}>
    <View style={s.row}>
      <View style={{flex:1}}>
        <Text style={s.heading}><Text style={s.link}>#{number}  </Text>{possible?"Possible missed sticker":product?.name ?? "Unknown product"}</Text>
        <Text style={s.detail}>{entry.manualPlu?"Manual PLU "+entry.manualPlu:entry.barcode || "Unreadable"}{product?(entry.kind==="input"?" · Input":" · Output"):""}{entry.sheetColumn ? " · C"+entry.sheetColumn+" R"+(entry.sheetRow??"–"):""}</Text>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={"Remove label "+number} style={s.icon} onPress={remove}>
        <Ionicons name="trash-outline" color={colors.danger} size={18}/>
      </Pressable>
    </View>
    <View style={{flexDirection:wide?"column":"row",gap:10,marginVertical:8}}>
      {!!entry.photoUri && <Pressable accessibilityRole="button" accessibilityLabel="Enlarge and zoom sticker" onPress={()=>setLarge(true)}
        style={[s.photo,{flex:1.55,minHeight:112}]}>
        <Image source={{uri:entry.photoUri}} resizeMode="contain" style={StyleSheet.absoluteFill}/>
      </Pressable>}
      <View style={[s.values,wide?{flexDirection:"row",flexWrap:"wrap"}:{flex:1}]}>
        {values.map(([title,value,unit])=><View key={title} style={wide?{flexGrow:1}:undefined}>
          <Text style={s.caption}>{title} · {unit}</Text>
          <Text style={s.value}>{value || "—"}</Text>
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
        <Text style={[s.reason,{flex:1}]}>{possible?"Check sticker details":conflict?"Conflicting reads · check barcode":check.ok?"Check printed values":shortIssue(warning)}</Text>
        <Ionicons name={details?"chevron-up":"chevron-down"} color={colors.amber} size={16}/>
      </View>
      {details && <Text style={s.detail}>{warning}</Text>}
    </Pressable>}
    {idea && <View style={s.assist}>
      <View style={s.row}>
        <Text style={[s.heading,{flex:1}]}>{invalid?idea.product:"Suggested values"}</Text>
        <Pressable accessibilityRole="button" style={s.edit} onPress={()=>apply(idea)}>
          <Text style={s.link}>Use suggestion</Text>
        </Pressable>
      </View>
      {invalid && <Text style={s.detail}>{idea.barcode}</Text>}
      <Text style={s.value}>{idea.weight} kg × {idea.unit} BD/kg · {idea.printed} BD</Text>
    </View>}
    {(entry.manualPlu || (!entry.confirmed && (entry.fromPhoto || entry.photoUri))) &&
      <LabelRepair key={JSON.stringify([entry.barcode,entry.manualPlu,entry.confirmed,entry.photoUri,entry.ocrText])}
        entry={entry} owners={owners} replace={replace}/>}
    {invalid && <Pressable style={s.row} onPress={()=>setTyping(!typing)}>
      <Ionicons name="barcode-outline" size={17} color={colors.brand}/>
      <Text style={s.link}>{typing?"Hide barcode":"Enter barcode"}</Text>
    </Pressable>}
    {((invalid && typing) || conflict) && <View style={s.row}>
      <TextInput accessibilityLabel="Correct barcode" value={raw} onChangeText={setRaw}
        keyboardType="number-pad" maxLength={13} placeholder="13-digit barcode" placeholderTextColor={colors.muted}
        style={{flex:1,color:colors.ink,borderBottomWidth:1,borderColor:colors.line,minHeight:44}}/>
      <Pressable style={s.edit} onPress={()=>correct(raw)}><Text style={s.link}>Apply barcode</Text></Pressable>
    </View>}
    <View style={[s.row,{flexWrap:"wrap",marginTop:3}]}>
      {entry.confirmed && <Text style={s.done}>{entry.autoConfirmed?"Auto-confirmed":"Confirmed"}</Text>}
      <View style={{flex:1}}/>
      {!invalid && !entry.manualPlu && <Pressable accessibilityRole="button" style={s.edit} onPress={edit}>
        <Ionicons name="pencil-outline" size={16} color={colors.brand}/>
        <Text style={s.link}>{check.ok?"Edit":"Correct label"}</Text>
      </Pressable>}
      {!entry.confirmed && (!conflict || raw===entry.barcode) && check.ok && <Pressable accessibilityRole="button" onPress={confirm} style={s.confirm}>
        <Ionicons name="checkmark" size={18} color="white"/><Text style={s.confirmText}>Confirm</Text>
      </Pressable>}
    </View>
  </View>;
}

const styles=screenStyles(({colors,radius})=>StyleSheet.create({
  row:{flexDirection:"row",alignItems:"center",gap:6,minHeight:44},
  card:{paddingHorizontal:11,paddingTop:10,paddingBottom:7,marginBottom:12,borderRadius:radius.md,borderColor:colors.line,borderWidth:1,backgroundColor:colors.surface},
  heading:{color:colors.ink,fontWeight:"800",fontSize:14,lineHeight:19},
  icon:{width:44,height:44,alignItems:"center",justifyContent:"center",marginRight:-7},
  detail:{color:colors.muted,fontSize:12,lineHeight:17,marginTop:3},
  photo:{borderRadius:radius.sm,backgroundColor:colors.canvas,overflow:"hidden"},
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
