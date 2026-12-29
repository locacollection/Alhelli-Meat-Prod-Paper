import {useEffect,useMemo,useState,type ReactNode} from "react";
import {Pressable,ScrollView,Text,View} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {useAppearance} from "../providers/appearance";
import {reviewCategory,moveReviewCursor,reviewCursor,reviewFilters,type ReviewFilter,type ReviewItem} from "../lib/quick-review";
import type {ProductionRecipe} from "../lib/production-core";

type Props={
  items:ReviewItem[];
  recipes:Map<string,ProductionRecipe>;
  renderItem:(item:ReviewItem,move:(delta:number)=>void)=>ReactNode;
  onActiveChange?:()=>void;
};

export function QuickReviewQueue({items,recipes,renderItem,onActiveChange}:Props){
  const {colors:c}=useAppearance();
  const [filter,setFilter]=useState<ReviewFilter>("all");
  const [cursor,setCursor]=useState({id:"",index:0});
  const categories=useMemo(()=>items.map(item=>({item,category:reviewCategory(item.entry,recipes.get(item.entry.recipeId??""))})),[items,recipes]);
  const grouped=useMemo(()=>{
    const groups:Record<ReviewFilter,ReviewItem[]>={all:items,barcode:[],price:[],other:[]};
    for(const {item,category} of categories) groups[category].push(item);
    return groups;
  },[categories,items]);
  // Keep an edited but not-yet-confirmed label visible even when the correction
  // changes its filter category. It disappears only on confirmation or navigation.
  const filtered=filter==="all"?items:items.filter(item=>item.entry.id===cursor.id || grouped[filter].includes(item));
  // When correcting the last item in a filtered group, return to all remaining
  // labels instead of displaying a misleading completion screen.
  const activeFilter=filtered.length || filter==="all" ? filter : "all";
  const rows=activeFilter===filter ? filtered : items;
  const active=reviewCursor(rows,cursor);
  useEffect(()=>{
    if(active.id!==cursor.id || active.index!==cursor.index) setCursor(active);
    if(activeFilter!==filter) setFilter(activeFilter);
  },[active.id,active.index,cursor.id,cursor.index,activeFilter,filter]);
  useEffect(()=>{if(active.id)onActiveChange?.();},[active.id,onActiveChange]);
  const move=(delta:number)=>setCursor(current=>moveReviewCursor(rows,current,delta));
  return <View style={{gap:8}}>
    <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:6}}>
      {reviewFilters.map(f=>{
        const count=f.key===activeFilter?rows.length:grouped[f.key].length;
        return <Pressable key={f.key} accessibilityRole="button" accessibilityState={{selected:f.key===activeFilter}}
          onPress={()=>{setFilter(f.key);setCursor({id:"",index:0});}}
          disabled={!count} style={{minHeight:42,paddingHorizontal:12,justifyContent:"center",borderRadius:10,
            backgroundColor:f.key===activeFilter?c.blueSoft:c.canvas,opacity:count?1:0.45,borderWidth:1,borderColor:f.key===activeFilter?c.brand:c.line}}>
          <Text style={{color:f.key===activeFilter?c.brand:c.muted,fontWeight:"700",fontSize:12}}>{f.label} · {count}</Text>
        </Pressable>;
      })}
    </ScrollView>
    {!!rows.length && <>
      <View style={{flexDirection:"row",alignItems:"center",gap:8}}>
        <Pressable accessibilityLabel="Previous label" accessibilityRole="button" disabled={rows.length<2} onPress={()=>move(-1)}
          style={{width:48,minHeight:46,borderRadius:10,backgroundColor:c.blueSoft,alignItems:"center",justifyContent:"center",opacity:rows.length<2?0.4:1}}>
          <Ionicons name="chevron-back" size={20} color={c.brand}/>
        </Pressable>
        <View style={{flex:1,alignItems:"center",gap:3}}>
          <Text style={{fontWeight:"800",color:c.ink,fontVariant:["tabular-nums"]}}>{active.index+1} / {rows.length}</Text>
          <Text style={{color:c.muted,fontSize:12}}>{items.length} remaining</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Skip to next label without confirming" disabled={rows.length<2} onPress={()=>move(1)}
          style={{minHeight:46,paddingHorizontal:12,borderRadius:10,backgroundColor:c.blueSoft,flexDirection:"row",alignItems:"center",gap:4,opacity:rows.length<2?0.4:1}}>
          <Text style={{fontWeight:"700",color:c.brand,fontSize:13}}>Skip</Text>
          <Ionicons name="chevron-forward" size={18} color={c.brand}/>
        </Pressable>
      </View>
      {renderItem(rows[active.index],move)}
    </>}
  </View>;
}
