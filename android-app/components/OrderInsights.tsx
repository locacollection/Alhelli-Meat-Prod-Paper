import {Ionicons} from "@expo/vector-icons";
import {Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {screenStyles,useAppearance} from "../providers/appearance";
import {displayOrderDate,yesterdayOrderDate,type DeliveryCheck,type DeliveryStatus} from "../lib/meat-order";

import type {SmartRecommendation} from "../lib/order-analytics";

const deliveryLabels:Record<DeliveryStatus,string>={
  matched:"Matched",short:"Delivered less",extra:"Delivered more","not-received":"Not received",
  unplanned:"No recorded order",none:"No delivery","no-history":"No yesterday record","not-entered":"Not recorded",
  "not-comparable":"Not comparable",invalid:"Check entry"
};
export function OrderDeliveryHistory({checks,date,dates,onDateChange}:{checks:DeliveryCheck[];date:string;dates:string[];onDateChange:(date:string)=>void}){
  const {mode,colors}=useAppearance(),s=styles(mode),index=dates.indexOf(date);
  const variations=checks.filter(c=>["short","extra","not-received","unplanned"].includes(c.status)).length;
  return <ScrollView contentContainerStyle={s.content}>
    <View style={s.dateRow}>
      <Pressable accessibilityLabel="Older delivery date" disabled={index<0||index===dates.length-1} onPress={()=>onDateChange(dates[index+1])} style={[s.nav,index<0||index===dates.length-1?{opacity:.3}:null]}>
        <Ionicons name="chevron-back" size={22} color={colors.ink}/>
      </Pressable>
      <View style={{flex:1,alignItems:"center"}}><Text style={s.name}>{displayOrderDate(date)}</Text><Text style={s.muted}>Order date: {displayOrderDate(yesterdayOrderDate(date))}</Text></View>
      <Pressable accessibilityLabel="Newer delivery date" disabled={index<=0} onPress={()=>onDateChange(dates[index-1])} style={[s.nav,index<=0?{opacity:.3}:null]}>
        <Ionicons name="chevron-forward" size={22} color={colors.ink}/>
      </Pressable>
    </View>
    <View style={s.summary}><Text style={s.name}>{variations} delivery {variations===1?"variation":"variations"}</Text><Text style={s.muted}>Recorded requests vs actual receipts. Manual group orders may not appear in the app.</Text></View>
    {checks.map(row=>{
      const normal=["short","extra","not-received","unplanned"].includes(row.status);
      const color=normal?colors.blue:row.status==="matched"?colors.green:row.status==="invalid"?colors.danger:colors.muted;
      return <View key={row.product.id} style={s.card}>
        <View style={s.head}><Text style={[s.name,{flex:1}]}>{row.product.name}</Text>
          <Text style={[s.badge,{color,backgroundColor:normal?colors.blueSoft:row.status==="matched"?colors.greenSoft:colors.canvas}]}>{deliveryLabels[row.status]}</Text>
        </View>
        <View style={s.twoCol}>
          <View style={s.metric}><Text style={s.muted}>Recorded order</Text><Text style={s.number}>{row.ordered}</Text></View>
          <View style={s.metric}><Text style={s.muted}>Actual received</Text><Text style={s.number}>{row.received?row.received.value===null?"Invalid":row.received.value+" "+row.received.unit:"—"}</Text></View>
        </View>
        {row.difference!==null&&<Text style={[s.muted,{color}]}>Difference: {row.difference>0?"+":""}{row.difference} {row.received?.unit}</Text>}
        {row.status==="not-comparable"&&<Text style={s.muted}>Different units or cuts; no numerical difference calculated.</Text>}
      </View>;
    })}
  </ScrollView>;
}

export function RecommendedOrders({rows,date,smart,onModeChange,onEdit,onApply}:{rows:SmartRecommendation[];date:string;smart:boolean;onModeChange:(smart:boolean)=>void;onEdit:(key:string,kind:"target"|"count",value:string)=>void;onApply:(key:string)=>void}){
  const {mode,colors}=useAppearance(),s=styles(mode);
  return <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
    <View style={s.summary}><Text style={s.name}>{displayOrderDate(date)}</Text><Text style={s.muted}>Target stock − actual remaining stock. No shortage carry-forward.</Text>
      <View style={s.twoCol}>{[true,false].map(value=><Pressable key={String(value)} accessibilityRole="button" accessibilityState={{selected:smart===value}} onPress={()=>onModeChange(value)} style={[s.mode,smart===value&&{backgroundColor:colors.greenSoft,borderColor:colors.green}]}><Text style={[s.name,{color:smart===value?colors.green:colors.muted}]}>{value?"Smart":"Fixed target"}</Text></Pressable>)}</View>
    </View>
    {rows.map(row=>{
      const label=row.field.id==="leg"?" · Leg":row.field.id==="shoulder"?" · Shoulder":"";
      return <View key={row.key} style={s.card}>
        <Text style={s.name}>{row.product.name}{label}</Text>
        <View style={s.twoCol}>
          <View style={s.metric}><Text style={s.muted}>{smart?"Minimum target":"Target stock"} ({row.field.unit})</Text>
            <TextInput accessibilityLabel={row.product.name+label+" target stock"} style={s.input} value={row.targetInput} placeholder="Set target" placeholderTextColor={colors.muted} keyboardType={row.field.unit==="pcs"?"number-pad":"decimal-pad"} maxLength={10} selectTextOnFocus onChangeText={value=>onEdit(row.key,"target",value)}/>
          </View>
          <View style={s.metric}><Text style={s.muted}>Actual remaining ({row.field.unit})</Text>
            {row.needsCount?<TextInput accessibilityLabel={row.product.name+label+" actual remaining stock"} style={s.input} value={row.countInput} placeholder="Count stock" placeholderTextColor={colors.muted} keyboardType={row.field.unit==="pcs"?"number-pad":"decimal-pad"} maxLength={10} selectTextOnFocus onChangeText={value=>onEdit(row.key,"count",value)}/>
            :<Text style={s.number}>{row.remaining===null?"—":row.remaining+" "+row.field.unit}</Text>}
          </View>
        </View>
        {smart&&<View style={s.forecast}><Text style={s.muted}>{row.learningNote}</Text>{row.forecast&&<Text style={[s.name,{color:colors.green}]}>Learned target: {row.forecast.target} {row.field.unit}{row.effectiveTarget!==row.forecast.target?" · Using "+row.effectiveTarget+" "+row.field.unit:""}</Text>}</View>}
        <View style={s.result}>
          <View style={{flex:1,gap:2}}>
            <Text style={s.muted}>Recommended order</Text>
            <Text style={[s.recommend,{color:row.recommended===null?colors.muted:colors.green}]}>{row.recommended===null?"—":row.recommended+" "+row.field.unit}</Text>
          </View>
          <Pressable accessibilityLabel={"Use recommendation for "+row.product.name+label} disabled={row.recommended===null} style={[s.apply,row.recommended===null&&{opacity:.4}]} onPress={()=>onApply(row.key)}><Ionicons name="checkmark" size={17} color="#fff"/><Text style={s.applyText}>Use</Text></Pressable>
        </View>
        {row.reason&&<Text style={[s.muted,{color:row.reason.startsWith("Invalid")||row.reason.startsWith("Correct")?colors.danger:colors.muted}]}>{row.reason}</Text>}
        {row.needsCount&&<Text style={s.muted}>Count in the order unit; kg and pieces are not automatically converted.</Text>}
      </View>;
    })}
  </ScrollView>;
}
const styles=screenStyles(({colors,radius})=>StyleSheet.create({
  content:{paddingHorizontal:14,paddingBottom:28,gap:10},
  dateRow:{flexDirection:"row",alignItems:"center",gap:8},
  nav:{width:44,height:44,alignItems:"center",justifyContent:"center",backgroundColor:colors.surface,borderRadius:radius.md,borderWidth:1,borderColor:colors.line},
  summary:{padding:11,gap:4,backgroundColor:colors.blueSoft,borderRadius:radius.md},
  name:{fontWeight:"800",fontSize:14,color:colors.ink},
  muted:{fontSize:12,color:colors.muted,lineHeight:17},
  card:{borderWidth:1,borderColor:colors.line,borderRadius:radius.lg,backgroundColor:colors.surface,padding:12,gap:10},
  head:{flexDirection:"row",alignItems:"center",gap:6},
  badge:{fontSize:10,fontWeight:"800",padding:5,borderRadius:radius.sm,maxWidth:"47%"},
  twoCol:{flexDirection:"row",gap:10},
  metric:{flex:1,minWidth:0,gap:4},
  number:{fontSize:15,fontWeight:"700",color:colors.ink,fontVariant:["tabular-nums"]},
  input:{minHeight:42,borderColor:colors.line,borderWidth:1,borderRadius:radius.sm,backgroundColor:colors.canvas,paddingHorizontal:8,color:colors.ink,fontSize:15,fontWeight:"700"},
  mode:{flex:1,minHeight:40,alignItems:"center",justifyContent:"center",backgroundColor:colors.surface,borderRadius:radius.sm,borderWidth:1,borderColor:colors.line},
  forecast:{backgroundColor:colors.canvas,borderRadius:radius.sm,padding:8,gap:3},
  result:{flexDirection:"row",alignItems:"center",gap:8,borderTopWidth:1,borderColor:colors.line,paddingTop:9},
  recommend:{fontSize:21,fontWeight:"800",fontVariant:["tabular-nums"]},
  apply:{minWidth:76,minHeight:42,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:4,paddingHorizontal:10,borderRadius:radius.md,backgroundColor:colors.green},
  applyText:{color:"#fff",fontWeight:"800",fontSize:13}
}));
