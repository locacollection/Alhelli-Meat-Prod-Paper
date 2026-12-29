import {Ionicons} from "@expo/vector-icons";
import {Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {screenStyles,useAppearance} from "../providers/appearance";
import {displayOrderDate,yesterdayOrderDate,type StockAmount,type StockCheck} from "../lib/meat-order";

const amountText=(amount:StockAmount|undefined)=>!amount?"—":amount.value===null?"Invalid":amount.value+" "+amount.unit;
const labels:Record<StockCheck["status"],string>={
  zero:"Zero balance",review:"Check balance","no-history":"No yesterday record",invalid:"Invalid quantity","not-applicable":"No zero-stock issue"
};

export function OrderStockChecks({checks,date,dates,onDateChange}:{checks:StockCheck[];date:string;dates:string[];onDateChange:(date:string)=>void}){
  const {mode,colors}=useAppearance(),s=styles(mode),index=dates.indexOf(date);
  const review=checks.filter(c=>c.status==="review").length,zero=checks.filter(c=>c.status==="zero").length;
  return <ScrollView contentContainerStyle={s.content}>
    <View style={s.dateRow}>
      <Pressable accessibilityLabel="Older stock check date" disabled={index<0||index===dates.length-1} onPress={()=>onDateChange(dates[index+1])} style={[s.nav,index<0||index===dates.length-1?{opacity:.3}:null]}>
        <Ionicons name="chevron-back" size={22} color={colors.ink}/>
      </Pressable>
      <View style={{flex:1,alignItems:"center"}}><Text style={s.name}>{displayOrderDate(date)}</Text><Text style={s.muted}>Compared with {displayOrderDate(yesterdayOrderDate(date))}</Text></View>
      <Pressable accessibilityLabel="Newer stock check date" disabled={index<=0} onPress={()=>onDateChange(dates[index-1])} style={[s.nav,index<=0?{opacity:.3}:null]}>
        <Ionicons name="chevron-forward" size={22} color={colors.ink}/>
      </Pressable>
    </View>
    <View style={s.totals}>
      <View style={s.stat}><Text style={[s.number,{color:colors.amber}]}>{review}</Text><Text style={s.muted}>Check balance</Text></View>
      <View style={s.stat}><Text style={[s.number,{color:colors.green}]}>{zero}</Text><Text style={s.muted}>Zero balance</Text></View>
    </View>
    {review>0&&<View style={s.warning}><Ionicons name="alert-circle-outline" color={colors.amber} size={20}/><Text style={[s.muted,{flex:1,color:colors.ink}]}>Review unexpected balances. You can still share the order.</Text></View>}
    {checks.map(check=>{
      const {product,yesterday,today,status}=check;
      const color=status==="review"?colors.amber:status==="zero"?colors.green:status==="invalid"?colors.danger:colors.muted;
      return <View key={product.id} style={[s.card,status==="review"&&{borderColor:colors.amber}]}>
        <View style={s.head}><Text style={[s.name,{flex:1}]}>{product.name}</Text><Text style={[s.status,{color,backgroundColor:status==="review"?colors.amberSoft:status==="zero"?colors.greenSoft:colors.canvas}]}>{labels[status]}</Text></View>
        <View style={s.line}><Text style={[s.muted,{flex:1}]}>{product.code}</Text><Text style={s.column}>Yesterday</Text><Text style={s.column}>Today</Text></View>
        <View style={s.line}><Text style={s.field}>Display balance</Text><Text style={s.value}>{amountText(yesterday?.display)}</Text><Text style={[s.value,status==="review"&&today.display.value!==0&&{color:colors.amber}]}>{amountText(today.display)}</Text></View>
        <View style={s.line}><Text style={s.field}>Store balance</Text><Text style={s.value}>{amountText(yesterday?.store)}</Text><Text style={[s.value,status==="review"&&today.store.value!==0&&{color:colors.amber}]}>{amountText(today.store)}</Text></View>
        <View style={s.line}><Text style={s.field}>Yesterday's order</Text><Text style={s.valueWide}>{yesterday?.order??"—"}</Text></View>
        <View style={s.line}><Text style={s.field}>Today's received</Text><Text style={s.valueWide}>{amountText(today.received)}</Text></View>
        {(status==="zero"||status==="review")&&<Text style={[s.note,{color}]}>Expected display and store balance: 0</Text>}
      </View>;
    })}
  </ScrollView>;
}
const styles=screenStyles(({colors,radius})=>StyleSheet.create({
  content:{paddingHorizontal:14,paddingBottom:24,gap:10},
  dateRow:{flexDirection:"row",alignItems:"center",gap:8},
  nav:{width:44,height:44,alignItems:"center",justifyContent:"center",backgroundColor:colors.surface,borderRadius:radius.md,borderWidth:1,borderColor:colors.line},
  name:{fontSize:14,fontWeight:"800",color:colors.ink},
  muted:{fontSize:12,color:colors.muted,lineHeight:17},
  totals:{flexDirection:"row",borderWidth:1,borderColor:colors.line,borderRadius:radius.lg,backgroundColor:colors.surface,padding:12},
  stat:{flex:1,alignItems:"center",gap:3},
  number:{fontSize:25,fontWeight:"800",fontVariant:["tabular-nums"]},
  warning:{flexDirection:"row",alignItems:"center",gap:8,backgroundColor:colors.amberSoft,borderRadius:radius.md,padding:10},
  card:{borderWidth:1,borderColor:colors.line,borderRadius:radius.lg,backgroundColor:colors.surface,padding:12,gap:8},
  head:{flexDirection:"row",alignItems:"center",gap:6},
  status:{fontSize:10,fontWeight:"800",padding:5,borderRadius:radius.sm,maxWidth:"47%"},
  line:{flexDirection:"row",alignItems:"center",gap:6},
  field:{flex:1,fontSize:12,color:colors.muted},
  column:{width:76,textAlign:"right",fontSize:11,fontWeight:"700",color:colors.muted},
  value:{width:76,textAlign:"right",fontSize:12,fontWeight:"700",color:colors.ink,fontVariant:["tabular-nums"]},
  valueWide:{flex:1,textAlign:"right",fontSize:12,fontWeight:"700",color:colors.ink},
  note:{fontSize:11,fontWeight:"700",borderTopWidth:1,borderColor:colors.line,paddingTop:8}
}));
