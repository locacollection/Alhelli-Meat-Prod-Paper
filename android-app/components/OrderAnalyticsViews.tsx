import {Ionicons} from "@expo/vector-icons";
import {Pressable,ScrollView,StyleSheet,Text,View} from "react-native";
import {displayOrderDate,type OrderData} from "../lib/meat-order";
import {monthForOrderDate,orderCalendar,productIdentity,shiftOrderMonth,type PhysicalAmount,type QuantityTotal,type StockMovement,type SupplierStats,type WeeklyOrderReport} from "../lib/order-analytics";
import {screenStyles,useAppearance} from "../providers/appearance";

const movementLabels:Record<StockMovement["status"],string>={
  complete:"Recorded","missing-opening":"No opening record","missing-count":"Incomplete stock count","mixed-unit":"Mixed units",invalid:"Check entry",inconsistent:"Check stock movement"
};
function amountText(a:PhysicalAmount){return a.state==="missing"?"—":a.state==="invalid"?"Invalid":a.value+" "+a.unit;}
function partsText(parts:PhysicalAmount[]){return parts.length?parts.map(a=>(a.label.startsWith("Display")?"Display":a.label.startsWith("Store")?"Store":a.label)+": "+amountText(a)).join("\n"):"—";}
function totalsText(items:QuantityTotal[]){return items.length?items.map(a=>a.label+": "+a.value+" "+a.unit).join("\n"):"—";}

function PeriodBar({label,subtitle,previous,next,canPrevious=true,canNext=true}:{label:string;subtitle?:string;previous:()=>void;next:()=>void;canPrevious?:boolean;canNext?:boolean}){
  const {mode,colors}=useAppearance(),s=styles(mode);
  return <View style={s.dateRow}>
    <Pressable accessibilityRole="button" accessibilityLabel="Previous period" disabled={!canPrevious} onPress={previous} style={[s.nav,!canPrevious&&s.disabled]}><Ionicons name="chevron-back" size={21} color={colors.ink}/></Pressable>
    <View style={{flex:1,alignItems:"center",gap:3}}><Text style={s.name}>{label}</Text>{subtitle&&<Text style={s.muted}>{subtitle}</Text>}</View>
    <Pressable accessibilityRole="button" accessibilityLabel="Next period" disabled={!canNext} onPress={next} style={[s.nav,!canNext&&s.disabled]}><Ionicons name="chevron-forward" size={21} color={colors.ink}/></Pressable>
  </View>;
}
export function StockMovementView({rows,date,dates,onDateChange}:{rows:StockMovement[];date:string;dates:string[];onDateChange:(date:string)=>void}){
  const {mode,colors}=useAppearance(),s=styles(mode),index=dates.indexOf(date);
  return <ScrollView contentContainerStyle={s.content}>
    <PeriodBar label={displayOrderDate(date)} previous={()=>onDateChange(dates[index+1])} next={()=>onDateChange(dates[index-1])} canPrevious={index>=0&&index<dates.length-1} canNext={index>0}/>
    <Text style={s.muted}>Opening + actual receipts − closing = estimated stock depletion. Transfers and waste may be included.</Text>
    {rows.map(row=><View key={productIdentity(row.product)} style={s.card}>
      <View style={s.head}><Text style={[s.name,{flex:1}]}>{row.product.name}</Text><Text style={[s.badge,{color:row.status==="complete"?colors.green:row.status==="invalid"||row.status==="inconsistent"?colors.amber:colors.muted,backgroundColor:row.status==="complete"?colors.greenSoft:colors.canvas}]}>{movementLabels[row.status]}</Text></View>
      <View style={s.twoCol}><View style={s.metric}><Text style={s.muted}>Opening stock</Text><Text style={s.value}>{row.opening!==null?row.opening+" "+row.unit:partsText(row.openingParts)}</Text></View>
        <View style={s.metric}><Text style={s.muted}>Actual receipts</Text><Text style={s.value}>{amountText(row.received)}</Text></View></View>
      {row.source==="counted"&&<Text style={s.muted}>Based on recorded total stock counts in {row.unit}.</Text>}
      <View style={s.twoCol}><View style={s.metric}><Text style={s.muted}>Closing stock</Text><Text style={s.value}>{row.closing!==null?row.closing+" "+row.unit:partsText(row.closingParts)}</Text></View>
        <View style={s.metric}><Text style={s.muted}>Estimated depletion</Text><Text style={[s.value,{color:colors.green}]}>{row.used!==null?row.used+" "+row.unit:"—"}</Text></View></View>
    </View>)}
  </ScrollView>;
}

const variationMetrics=[["matched","Matched"],["short","Delivered less"],["extra","Delivered more"],["not-received","Not received"],["unplanned","No recorded order"],["none","No delivery"],["not-comparable","Different units/cuts"],["no-history","No prior record"],["not-entered","Receipt not recorded"],["invalid","Invalid entry"]] as const;
function DeliveryMetrics({stats,small=false}:{stats:SupplierStats["counts"];small?:boolean}){
  const {mode,colors}=useAppearance(),s=styles(mode);
  return <View style={s.metricGrid}>
    {variationMetrics.filter(([key])=>!small||stats[key]>0).map(([key,label])=>
      <View key={key} style={[s.mini,small&&{padding:5}]}><Text style={[s.miniNumber,{color:key==="matched"?colors.green:colors.ink}]}>{stats[key]}</Text><Text style={s.muted}>{label}</Text></View>)}
  </View>;
}
type PeriodProps={previous:()=>void;next:()=>void;canPrevious:boolean;canNext:boolean};
export function SupplierStatisticsView({stats,period}:{stats:SupplierStats;period:PeriodProps}){
  const {mode}=useAppearance(),s=styles(mode);
  return <ScrollView contentContainerStyle={s.content}>
    <PeriodBar label="30-day supplier overview" subtitle={displayOrderDate(stats.start)+" – "+displayOrderDate(stats.end)} {...period}/>
    <View style={s.card}><Text style={s.name}>{stats.daysRecorded}/30 recorded days</Text><DeliveryMetrics stats={stats.counts}/></View>
    <Text style={s.muted}>Differences are recorded variations, not errors. Blank receipt fields are excluded from delivery outcomes.</Text>
    {stats.products.map(row=><View key={productIdentity(row.product)} style={s.card}><Text style={s.name}>{row.product.name}</Text><DeliveryMetrics stats={row.counts} small/></View>)}
    {!stats.products.length&&<Text style={s.muted}>No orders recorded in this period.</Text>}
  </ScrollView>;
}
export function WeeklyReportView({report,period}:{report:WeeklyOrderReport;period:PeriodProps}){
  const {mode}=useAppearance(),s=styles(mode);
  return <ScrollView contentContainerStyle={s.content}>
    <PeriodBar label="Weekly report" subtitle={displayOrderDate(report.start)+" – "+displayOrderDate(report.end)} {...period}/>
    <View style={s.card}><View style={s.twoCol}><View style={s.metric}><Text style={s.muted}>Recorded days</Text><Text style={s.value}>{report.daysRecorded}/7</Text></View>
      <View style={s.metric}><Text style={s.muted}>Share handoffs</Text><Text style={s.value}>{report.sharesOpened}</Text></View></View></View>
    {report.products.map(row=><View key={productIdentity(row.product)} style={s.card}>
      <Text style={s.name}>{row.product.name}</Text>
      <View style={s.twoCol}><View style={s.metric}><Text style={s.muted}>Requested</Text><Text style={s.value}>{totalsText(row.ordered)}</Text></View>
        <View style={s.metric}><Text style={s.muted}>Received</Text><Text style={s.value}>{totalsText(row.received)}</Text></View></View>
      <View style={s.metric}><Text style={s.muted}>Estimated stock depletion ({row.validUsageDays} recorded days)</Text><Text style={s.value}>{totalsText(row.used)}</Text></View>
    </View>)}
    {!report.products.length&&<Text style={s.muted}>No saved records for this week.</Text>}
    <View style={s.card}><Text style={s.name}>Delivery outcomes</Text><DeliveryMetrics stats={report.delivery.counts}/></View>
  </ScrollView>;
}

export function OrderCalendar({data,today,month,onMonthChange,onSelect}:{data:OrderData;today:string;month:string;onMonthChange:(month:string)=>void;onSelect:(date:string)=>void}){
  const {mode,colors}=useAppearance(),s=styles(mode),slots=orderCalendar(data,month,today);
  const first=Object.keys(data.book).sort()[0]??today;
  const monthLabel=new Date(month+"-01T00:00:00Z").toLocaleDateString("en-GB",{month:"long",year:"numeric",timeZone:"UTC"});
  const rows=Array.from({length:slots.length/7},(_,i)=>slots.slice(i*7,i*7+7));
  return <View style={s.card}>
    <PeriodBar label={monthLabel} previous={()=>onMonthChange(shiftOrderMonth(month,-1))} next={()=>onMonthChange(shiftOrderMonth(month,1))}
      canPrevious={month>monthForOrderDate(first)} canNext={month<monthForOrderDate(today)}/>
    <View style={s.calendarRow}>{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(d=><Text key={d} style={[s.muted,{flex:1,textAlign:"center",fontSize:11}]}>{d}</Text>)}</View>
    {rows.map((row,i)=><View key={i} style={s.calendarRow}>{row.map((slot,j)=>{
      if(!slot)return <View key={j} style={s.day}/>;
      const color=slot.shareOpened?colors.green:slot.saved?colors.brand:colors.muted;
      return <Pressable key={j} disabled={!slot.saved} accessibilityRole="button" accessibilityLabel={displayOrderDate(slot.date)+(slot.saved?", saved order":", no saved order")+(slot.shareOpened?", share opened":"")}
        onPress={()=>onSelect(slot.date)} style={[s.day,{backgroundColor:slot.shareOpened?colors.greenSoft:slot.saved?colors.blueSoft:"transparent",borderColor:slot.today?colors.brand:"transparent"}]}>
        <Text style={[s.dayNumber,{color:slot.today?colors.brand:color}]}>{slot.day}</Text>
        {slot.saved&&<View style={[s.dot,{backgroundColor:color}]}/>}
      </Pressable>;
    })}</View>)}
    <View style={s.legend}><View style={[s.dot,{backgroundColor:colors.brand}]}/><Text style={s.muted}>Saved</Text><View style={[s.dot,{backgroundColor:colors.green,marginLeft:8}]}/><Text style={s.muted}>Share opened</Text></View>
  </View>;
}
const styles=screenStyles(({colors,radius})=>StyleSheet.create({
  content:{paddingHorizontal:14,paddingBottom:28,gap:10},
  dateRow:{flexDirection:"row",alignItems:"center",gap:6},
  nav:{height:40,width:40,alignItems:"center",justifyContent:"center",backgroundColor:colors.canvas,borderWidth:1,borderColor:colors.line,borderRadius:radius.md},
  disabled:{opacity:.3},
  card:{backgroundColor:colors.surface,borderWidth:1,borderRadius:radius.lg,borderColor:colors.line,padding:11,gap:10},
  name:{fontWeight:"800",fontSize:14,color:colors.ink},
  muted:{fontSize:11,color:colors.muted,lineHeight:16},
  value:{fontSize:15,fontWeight:"700",color:colors.ink,lineHeight:22,fontVariant:["tabular-nums"]},
  head:{flexDirection:"row",alignItems:"center",gap:8},
  badge:{fontSize:10,fontWeight:"800",borderRadius:radius.sm,padding:5,maxWidth:"47%"},
  twoCol:{flexDirection:"row",gap:10},
  metric:{flex:1,minWidth:0,gap:4},
  metricGrid:{flexDirection:"row",flexWrap:"wrap",gap:6},
  mini:{flexBasis:"30%",flexGrow:1,minWidth:90,borderRadius:radius.sm,backgroundColor:colors.canvas,padding:8,gap:3},
  miniNumber:{fontWeight:"800",fontSize:18},
  calendarRow:{flexDirection:"row",gap:4},
  day:{flex:1,aspectRatio:1,alignItems:"center",justifyContent:"center",borderRadius:radius.sm,borderWidth:1,gap:3},
  dayNumber:{fontWeight:"700",fontSize:13},
  dot:{width:6,height:6,borderRadius:4},
  legend:{flexDirection:"row",alignItems:"center",gap:5}
}));
