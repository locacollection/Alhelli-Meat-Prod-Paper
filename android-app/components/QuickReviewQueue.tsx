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
  title:string;
  scanning:boolean;
  outsideCount:number;
  reviewRemaining:()=>void;
  close:()=>void;
  done:()=>void;
  undo?:()=>void;
  restoreRemoved?:()=>void;
};

export function QuickReviewQueue({items,recipes,renderItem,title,scanning,outsideCount,reviewRemaining,close,done,undo,restoreRemoved}:Props){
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
  const filtered=filter==="all"?items:categories.filter(({item,category})=>item.entry.id===cursor.id || category===filter).map(({item})=>item);
  // When correcting the last item in a filtered group, return to all remaining
  // labels instead of displaying a misleading completion screen.
  const activeFilter=filtered.length || filter==="all" ? filter : "all";
  const rows=activeFilter===filter ? filtered : items;
  const active=reviewCursor(rows,cursor);
  useEffect(()=>{
    if(active.id!==cursor.id || active.index!==cursor.index) setCursor(active);
    if(activeFilter!==filter) setFilter(activeFilter);
  },[active.id,active.index,cursor.id,cursor.index,activeFilter,filter]);

  const move=(delta:number)=>setCursor(current=>moveReviewCursor(rows,current,delta));
  return <View style={{flex:1,minHeight:0,backgroundColor:c.canvas,paddingHorizontal:12}}>
    <View style={{flexDirection:"row",alignItems:"center",gap:10,minHeight:48,flexShrink:0}}>
      <View style={{flex:1}}>
        <Text style={{fontSize:19,fontWeight:"800",color:c.ink}}>Quick review</Text>
        <Text numberOfLines={1} style={{color:c.muted,fontSize:12}}>{title} · {items.length} remaining</Text>
      </View>
      {restoreRemoved && <Pressable accessibilityRole="button" accessibilityLabel="Undo label removal" onPress={restoreRemoved} style={{padding:10}}>
        <Text style={{color:c.brand,fontWeight:"700"}}>Restore</Text>
      </Pressable>}
      {undo && <Pressable accessibilityRole="button" accessibilityLabel="Undo last confirmation" onPress={undo} style={{padding:10}}>
        <Ionicons name="arrow-undo-outline" size={21} color={c.brand}/>
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="Close quick review and open list view" onPress={close}
        style={{padding:10,flexDirection:"row",alignItems:"center",gap:5}}>
        <Ionicons name="list-outline" size={22} color={c.brand}/>
        <Text style={{fontWeight:"700",color:c.brand,fontSize:13}}>List</Text>
      </Pressable>
    </View>
    {rows.length>0 && (activeFilter!=="all" || Object.values(grouped).filter(group=>group.length).length>2) && <View style={{flexShrink:0,marginTop:4}}>
    <ScrollView horizontal style={{height:40,flexGrow:0,flexShrink:0}} keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:6}}>

      {reviewFilters.map(f=>{
        const count=f.key===activeFilter?rows.length:grouped[f.key].length;
        return <Pressable key={f.key} accessibilityRole="button" accessibilityState={{selected:f.key===activeFilter}}
          onPress={()=>{setFilter(f.key);setCursor({id:"",index:0});}}
          disabled={!count} style={{minHeight:36,paddingHorizontal:12,justifyContent:"center",borderRadius:10,
            backgroundColor:f.key===activeFilter?c.blueSoft:c.canvas,opacity:count?1:0.45,borderWidth:1,borderColor:f.key===activeFilter?c.brand:c.line}}>
          <Text style={{color:f.key===activeFilter?c.brand:c.muted,fontWeight:"700",fontSize:12}}>{f.label} · {count}</Text>
        </Pressable>;
      })}
    </ScrollView>
    </View>}
    {!!rows.length ? <>
      {(rows.length>1 || activeFilter!=="all") && <View style={{flexDirection:"row",alignItems:"center",gap:8,flexShrink:0,marginVertical:6}}>
        <Pressable accessibilityLabel="Previous label" accessibilityRole="button" disabled={rows.length<2} onPress={()=>move(-1)}
          style={{width:48,minHeight:46,borderRadius:10,backgroundColor:c.blueSoft,alignItems:"center",justifyContent:"center",opacity:rows.length<2?0.4:1}}>
          <Ionicons name="chevron-back" size={20} color={c.brand}/>
        </Pressable>
        <View style={{flex:1,alignItems:"center",gap:3}}>
          <Text style={{fontWeight:"800",color:c.ink,fontVariant:["tabular-nums"]}}>{active.index+1} / {rows.length}</Text>

        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Skip to next label without confirming" disabled={rows.length<2} onPress={()=>move(1)}
          style={{minHeight:46,paddingHorizontal:12,borderRadius:10,backgroundColor:c.blueSoft,flexDirection:"row",alignItems:"center",gap:4,opacity:rows.length<2?0.4:1}}>
          <Text style={{fontWeight:"700",color:c.brand,fontSize:13}}>Skip</Text>
          <Ionicons name="chevron-forward" size={18} color={c.brand}/>
        </Pressable>
      </View>}
      <View style={{flex:1,minHeight:0}}>
        {renderItem(rows[active.index],move)}
      </View>
    </> : <>
      <View style={{flex:1,justifyContent:"center",alignItems:"center",gap:10,padding:16}}>
        <Ionicons name={scanning?"scan-outline":"checkmark-circle-outline"} size={56} color={c.green}/>
        <Text style={{color:c.ink,fontSize:21,fontWeight:"800"}}>{outsideCount?"Sheet reviewed":scanning?"Waiting for more labels":"Review complete"}</Text>
      </View>
      <Pressable accessibilityRole="button" onPress={outsideCount?reviewRemaining:done}
        style={{minHeight:54,flexShrink:0,marginVertical:8,borderRadius:12,backgroundColor:c.green,justifyContent:"center",alignItems:"center"}}>
        <Text style={{color:"white",fontSize:16,fontWeight:"800"}}>{outsideCount?"Review remaining labels ("+outsideCount+")":"Done"}</Text>
      </Pressable>
    </>}
  </View>;
}
