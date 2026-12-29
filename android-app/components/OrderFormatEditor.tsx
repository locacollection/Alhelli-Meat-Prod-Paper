import {useState} from "react";
import {Pressable,ScrollView,StyleSheet,Text,TextInput,View} from "react-native";
import {Ionicons} from "@expo/vector-icons";
import {screenStyles,useAppearance} from "../providers/appearance";
import {buildOrderMessage,defaultOrderFormat,formatCutOrder,validateOrderFormat,type OrderFormat,type OrderProduct} from "../lib/meat-order";

// Render paired WhatsApp bold markers without hiding unmatched literal stars.
export function OrderMessageText({message,style,selectable=false}:{message:string;style?:React.ComponentProps<typeof Text>["style"];selectable?:boolean}){
  return <Text selectable={selectable} style={style}>{message.split(/(\*[^*\n]+\*)/g).map((part,i)=>
    /^\*[^*\n]+\*$/.test(part)?<Text key={i} style={{fontWeight:"800"}}>{part.slice(1,-1)}</Text>:part)}</Text>;
}
export function OrderFormatEditor({format,products,date,save,cancel}:{
  format:OrderFormat;products:readonly OrderProduct[];date:string;save:(format:OrderFormat)=>void;cancel:()=>void;
}){
  const {mode,colors}=useAppearance(),s=styles(mode);
  const [draft,setDraft]=useState<OrderFormat>({...format});
  const [error,setError]=useState("");
  const [showPreview,setShowPreview]=useState(false);
  const single=products.find(p=>!p.fields.some(f=>f.id==="leg"));
  const split=products.find(p=>p.fields.some(f=>f.id==="leg"));
  const examples=[single,split].filter((p):p is OrderProduct=>!!p);
  let preview="",cutExamples:string[]=[];
  try{
    const valid=validateOrderFormat(draft);
    const values=split?{[split.id+":leg"]:"1",[split.id+":shoulder"]:"2"}:{};
    preview=buildOrderMessage(date,values,examples.length?examples:products.slice(0,1),valid);
    cutExamples=[formatCutOrder("1","",valid),formatCutOrder("","2",valid),formatCutOrder("1","2",valid),formatCutOrder("","",valid)];
  }catch{}
  function change(key:keyof OrderFormat,value:string){setDraft(current=>({...current,[key]:value}));setError("");}
  function submit(){
    try{save(validateOrderFormat(draft));}
    catch(e){setError(e instanceof Error?e.message:"Check the format.");}
  }
  function field(key:keyof OrderFormat,title:string,help:string,minHeight:number,maxLength:number){
    return <View style={s.card}>
      <Text style={s.heading}>{title}</Text>
      <TextInput multiline value={draft[key]} onChangeText={text=>change(key,text)} accessibilityLabel={title+" format"}
        style={[s.input,{minHeight}]} textAlignVertical="top" autoCapitalize="none" autoCorrect={false}
        maxLength={maxLength}/>
      <Text style={s.hint}>{help}</Text>
    </View>;
  }
  return <View style={{flex:1}}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
      <View style={s.toolbar}>
        <Text style={[s.hint,{flex:1}]}>Edit the wording, layout and WhatsApp styling. Keep the fields in braces to insert your order values.</Text>
        <Pressable accessibilityRole="button" onPress={()=>{setDraft({...defaultOrderFormat});setError("");}} style={s.reset}>
          <Ionicons name="refresh-outline" color={colors.brand} size={16}/><Text style={s.link}>Default</Text>
        </Pressable>
      </View>
      {field("header","Message header","{date} = selected order date.",90,400)}
      {field("product","Product block","Repeated for every product. {order} inserts the single quantity or leg/shoulder details.",160,1000)}
      {field("cuts","Both cuts","When both leg and shoulder have a quantity.",65,300)}
      {field("legOnly","Leg only","When only leg is ordered.",55,150)}
      {field("shoulderOnly","Shoulder only","When only shoulder is ordered.",55,150)}
      {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
      <Pressable accessibilityRole="button" accessibilityState={{expanded:showPreview}} onPress={()=>setShowPreview(!showPreview)} style={s.previewButton}>
        <Ionicons name="eye-outline" color={colors.brand} size={19}/><Text style={s.link}>Example preview</Text>
        <Ionicons name={showPreview?"chevron-up":"chevron-down"} color={colors.brand} size={16}/>
      </Pressable>
      {showPreview && <View style={s.card}>
        {preview?<><OrderMessageText style={s.message} message={preview}/>
          <View style={{gap:5,borderTopWidth:1,borderColor:colors.line,paddingTop:10}}>
            {cutExamples.map((value,i)=><View key={i} style={{flexDirection:"row",gap:8,alignItems:"center"}}>
              <Text style={[s.hint,{flex:1}]}>{["Leg only","Shoulder only","Both","Neither"][i]}</Text>
              <OrderMessageText style={[s.message,{flex:1}]} message={value}/>
            </View>)}
          </View>
        </>:<Text style={s.error}>Check the format placeholders first.</Text>}
      </View>}
    </ScrollView>
    <View style={s.footer}>
      <Pressable style={[s.button,{backgroundColor:colors.surface,borderColor:colors.line,borderWidth:1}]} onPress={cancel}>
        <Text style={[s.buttonText,{color:colors.ink}]}>Cancel</Text>
      </Pressable>
      <Pressable style={s.button} onPress={submit}><Ionicons name="checkmark" color="white" size={20}/><Text style={s.buttonText}>Save format</Text></Pressable>
    </View>
  </View>;
}
const styles=screenStyles(({colors,radius})=>StyleSheet.create({
  content:{padding:14,gap:12},
  toolbar:{flexDirection:"row",alignItems:"center",gap:10},
  reset:{borderColor:colors.line,borderWidth:1,backgroundColor:colors.surface,borderRadius:radius.md,paddingHorizontal:10,minHeight:44,flexDirection:"row",alignItems:"center",gap:5},
  card:{backgroundColor:colors.surface,borderColor:colors.line,borderWidth:1,borderRadius:radius.lg,padding:12,gap:8},
  heading:{color:colors.ink,fontSize:15,fontWeight:"800"},
  input:{borderColor:colors.line,borderWidth:1,borderRadius:radius.sm,padding:10,fontSize:14,lineHeight:21,color:colors.ink},
  hint:{color:colors.muted,fontSize:12,lineHeight:17},
  error:{color:colors.danger,fontSize:13,fontWeight:"700"},
  link:{color:colors.brand,fontWeight:"700",fontSize:13},
  previewButton:{flexDirection:"row",gap:8,alignItems:"center",justifyContent:"center",minHeight:44,borderWidth:1,borderColor:colors.line,borderRadius:radius.md,backgroundColor:colors.surface},
  message:{color:colors.ink,fontSize:14,lineHeight:21},
  footer:{flexDirection:"row",gap:10,padding:14,borderTopWidth:1,borderColor:colors.line,backgroundColor:colors.surface},
  button:{flex:1,minHeight:49,flexDirection:"row",alignItems:"center",justifyContent:"center",gap:6,borderRadius:radius.md,backgroundColor:colors.green},
  buttonText:{fontSize:14,fontWeight:"800",color:"white"}
}));
