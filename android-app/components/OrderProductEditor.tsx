import {useState} from "react";
import {Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {screenStyles,useAppearance} from "../providers/appearance";
import {makeOrderProduct,productConfig,type OrderProduct,type ProductConfig,type OrderUnit} from "../lib/meat-order";

const initial:ProductConfig={code:"",name:"",received:"pcs",display:"kg",store:"pcs",orderUnit:"pcs",orderType:"quantity"};
export function OrderProductEditor({product,products,save,cancel}:{
  product:OrderProduct|null;products:readonly OrderProduct[];save:(product:OrderProduct)=>void;cancel:()=>void;
}){
  const {mode,colors}=useAppearance(),s=styles(mode);
  const [config,setConfig]=useState<ProductConfig>(()=>product?productConfig(product):initial);
  const [error,setError]=useState("");
  function update<K extends keyof ProductConfig>(key:K,value:ProductConfig[K]){
    setConfig(current=>({...current,[key]:value}));setError("");
  }
  function submit(){
    try{
      const result=makeOrderProduct(product?.id??"custom-"+Date.now(),config);
      if(products.some(p=>p.id!==result.id && p.code===result.code))throw Error("This product code already exists.");
      save(result);
    }catch(e){setError(e instanceof Error?e.message:"Could not save product.");}
  }
  function unitControl(label:string,key:"received"|"display"|"store"|"orderUnit"){
    return <View style={s.unitRow}><Text style={s.label}>{label}</Text><View style={s.segment}>
      {(["pcs","kg"] as OrderUnit[]).map(value=><Pressable key={value} accessibilityRole="radio" accessibilityState={{checked:config[key]===value}}
        onPress={()=>update(key,value)} style={[s.choice,config[key]===value&&s.selected]}>
        <Text style={[s.choiceText,config[key]===value&&s.selectedText]}>{value}</Text>
      </Pressable>)}
    </View></View>;
  }
  return <View style={{flex:1}}>
    <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <View style={s.card}>
        <Text style={s.label}>Product code</Text>
        <TextInput value={config.code} onChangeText={v=>update("code",v)} style={s.input}
          accessibilityLabel="Product code" keyboardType="number-pad" maxLength={12} placeholder="e.g. 7187" placeholderTextColor={colors.muted}/>
        <Text style={s.label}>Product name</Text>
        <TextInput value={config.name} onChangeText={v=>update("name",v)} style={s.input}
          accessibilityLabel="Product name" autoCapitalize="characters" maxLength={80} placeholder="e.g. KENYA MUTTON" placeholderTextColor={colors.muted}/>
      </View>
      <View style={s.card}>
        <Text style={s.heading}>Quantity units</Text>
        {unitControl("Received","received")}{unitControl("Default display unit","display")}{unitControl("Store balance","store")}
      </View>
      <View style={s.card}>
        <Text style={s.heading}>Order type</Text>
        <View style={s.segment}>
          {([["quantity","Single quantity"],["cuts","Leg + shoulder"]] as const).map(([key,label])=>
            <Pressable key={key} accessibilityRole="radio" accessibilityState={{checked:config.orderType===key}}
              onPress={()=>update("orderType",key)} style={[s.choice,{flex:1},config.orderType===key&&s.selected]}>
              <Text style={[s.choiceText,config.orderType===key&&s.selectedText]}>{label}</Text>
            </Pressable>)}
        </View>
        {config.orderType==="quantity"?unitControl("Order unit","orderUnit"):<Text style={s.label}>Leg and shoulder · pcs</Text>}
      </View>
      {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    </ScrollView>
    <View style={s.footer}>
      <Pressable style={[s.button,{backgroundColor:colors.surface,borderWidth:1,borderColor:colors.line}]} onPress={cancel}>
        <Text style={[s.buttonText,{color:colors.ink}]}>Cancel</Text>
      </Pressable>
      <Pressable style={s.button} onPress={submit}><Ionicons name="checkmark" size={20} color="white"/>
        <Text style={s.buttonText}>Save product</Text></Pressable>
    </View>
  </View>;
}
const styles=screenStyles(({colors,radius})=>StyleSheet.create({
  content:{padding:14,gap:12},
  card:{backgroundColor:colors.surface,borderColor:colors.line,borderWidth:1,borderRadius:radius.lg,padding:13,gap:10},
  label:{color:colors.muted,fontSize:13,fontWeight:"600"},
  heading:{color:colors.ink,fontSize:16,fontWeight:"800"},
  input:{minHeight:46,borderColor:colors.line,borderWidth:1,borderRadius:radius.sm,paddingHorizontal:12,fontSize:15,color:colors.ink},
  unitRow:{flexDirection:"row",alignItems:"center",justifyContent:"space-between",gap:8},
  segment:{flexDirection:"row",gap:4,backgroundColor:colors.canvas,borderRadius:radius.md,padding:3},
  choice:{minHeight:40,minWidth:58,alignItems:"center",justifyContent:"center",borderRadius:radius.sm,paddingHorizontal:10},
  selected:{backgroundColor:colors.brand},
  choiceText:{color:colors.muted,fontWeight:"700",fontSize:13},
  selectedText:{color:"white"},
  error:{color:colors.danger,fontSize:13,fontWeight:"700"},
  footer:{flexDirection:"row",gap:10,padding:14,borderTopWidth:1,borderColor:colors.line,backgroundColor:colors.surface},
  button:{flex:1,minHeight:49,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:6,borderRadius:radius.md,backgroundColor:colors.green},
  buttonText:{fontSize:14,fontWeight:"800",color:"white"}
}));
