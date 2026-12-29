import {useState} from "react";
import {Image,Pressable,Text,TextInput,View} from "react-native";
import * as Picker from "expo-image-picker";
import {Ionicons} from "@expo/vector-icons";
import {useAppearance} from "../providers/appearance";
import {scanTask} from "../lib/scan-queue";
import {rescanLabel} from "../lib/barcode-sheet";
import {validLearningBarcode} from "../lib/barcode-learning-core";
import {formatKg,formatMoney,inferOcrValues,manualProduct,printedProduct,type LabelEntry,type ProductionRecipe} from "../lib/production-core";
import {routeLabel} from "../lib/production-batch";
import {suggestSticker,applySuggestion} from "../lib/smart-scan";

type Props={entry:LabelEntry;owners:Map<string,ProductionRecipe>;replace:(row:LabelEntry)=>void};
export function LabelRepair({entry,owners,replace}:Props){
  const {colors:c}=useAppearance();
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [code,setCode]=useState(entry.manualPlu??"");
  const [profile,setProfile]=useState(entry.matchedProfileId??"");
  const [weight,setWeight]=useState(entry.manualPlu?entry.weight:"");
  const [text,setText]=useState([entry.smartText,entry.ocrText].join("\n"));
  const [photo,setPhoto]=useState(entry.photoUri);
  const [result,setResult]=useState<LabelEntry>();
  const [manual,setManual]=useState(!!entry.manualPlu && !entry.confirmed);
  const canChoose=!validLearningBarcode(entry.barcode);
  const recipe=owners.get(code);
  const rates=recipe?.priceVersions[code]??[];
  const calculated=recipe && manualProduct(recipe,code,profile,weight);
  function choose(plu:string,observed=text){
    const owner=owners.get(plu);
    if(!owner) return;
    const versions=owner.priceVersions[plu]??[];
    const hit=printedProduct(owner,plu,observed);
    setCode(plu);
    setProfile(hit?.profileId??(versions.length===1?versions[0].id:""));
    setWeight(hit?formatKg(hit.grams):"");
  }
  async function retry(camera:boolean){
    if(busy) return;
    setBusy(true);setMessage("");setResult(undefined);
    try{
      let uri=photo;
      if(camera){
        if(!(await Picker.requestCameraPermissionsAsync()).granted){setMessage("Allow camera access for a close-up.");return;}
        const shot=await Picker.launchCameraAsync({mediaTypes:["images"],quality:1});
        if(shot.canceled) return;
        uri=shot.assets[0].uri;
      }
      if(!uri) return;
      const read=await scanTask(()=>rescanLabel(uri!));
      if(!read.text && !read.barcode && !canChoose){setMessage("No new reading. Try a clearer close-up.");return;}
      if(read.conflict || (!canChoose && read.barcode && read.barcode!==entry.barcode)){
        setMessage("Conflicting barcodes. Photograph just this sticker.");return;
      }
      const barcode=read.barcode || (canChoose?"":entry.barcode);
      if(!barcode){
        setPhoto(uri);setText(read.text || (camera?"":text));setManual(true);
        if(code && (camera || !weight)) choose(code,read.text);
        setMessage("Barcode unreadable. Choose the product and check the weight.");return;
      }
      const route=routeLabel(barcode,owners);
      if("error" in route){setMessage(route.error);return;}
      const values=inferOcrValues(barcode,route.recipe,read.text);
      const row:LabelEntry={...entry,photoUri:uri,recipeId:route.recipe.id,barcode,smartText:undefined,
        manualPlu:undefined,manualEvidence:false,ocrText:read.text,confirmed:false,autoConfirmed:false,
        matchedProfileId:values.profileId,unit:values.unit,printed:values.printed,weight:values.weight,
        kind:route.recipe.issue?.code===route.code?"input":"normal",reviewReason:"Check rescanned sticker"};
      const idea=suggestSticker(row,owners);
      setPhoto(uri);setText(read.text);setManual(false);
      setResult(idea?applySuggestion(row,idea,owners)??row:row);
      setMessage(read.scanned?"Barcode detected":read.barcode?"Printed digits detected":"Check OCR results");
    }catch{setMessage("Couldn’t read the photo. Try a close-up.");}
    finally{setBusy(false);}
  }
  function useManual(){
    if(!recipe || !calculated?.ok || !canChoose) return;
    replace({...entry,photoUri:photo,barcode:"",manualPlu:code,manualEvidence:true,smartText:undefined,ocrText:text,
      recipeId:recipe.id,matchedProfileId:profile,weight:formatKg(calculated.grams),unit:formatMoney(calculated.unit),
      printed:formatMoney(calculated.printed),kind:recipe.issue?.code===code?"input":"normal",
      confirmed:true,autoConfirmed:false,reviewReason:undefined});
  }
  function button(label:string,run:()=>void,active=false,icon?:"scan-outline"|"camera-outline"){
    return <Pressable accessibilityRole="button" disabled={busy} onPress={run} style={{paddingHorizontal:10,minHeight:44,
      borderRadius:10,justifyContent:"center",alignItems:"center",flexDirection:"row",gap:5,maxWidth:"100%",
      backgroundColor:active?c.green:c.blueSoft,opacity:busy ? 0.55 : 1}}>
      {icon && <Ionicons name={icon} color={c.brand} size={17}/>}
      <Text style={{color:active?"white":c.brand,fontWeight:"700",fontSize:13,flexShrink:1}}>{label}</Text>
    </Pressable>;
  }
  const row={flexDirection:"row",flexWrap:"wrap",gap:6,alignItems:"center"} as const;
  return <View style={{gap:7,marginVertical:5}}>
    {!entry.confirmed && <View style={row}>
      {!!photo && button(busy?"Reading…":"Rescan label",()=>void retry(false),false,"scan-outline")}
      {button("Close-up",()=>void retry(true),false,"camera-outline")}
    </View>}
    {!!photo && photo!==entry.photoUri && <Image source={{uri:photo}} resizeMode="contain" style={{width:"100%",height:175}}/>}
    {!!message && <Text style={{color:c.muted,fontSize:13}}>{message}</Text>}
    {result && <View style={{gap:6}}>
      <Text style={{color:c.ink,fontWeight:"700"}}>{result.barcode} · PLU {result.barcode.slice(2,6)}</Text>
      <Text style={{color:c.ink}}>{result.weight||"—"} kg × {result.unit||"—"} BD/kg · {result.printed||"—"} BD</Text>
      <View style={row}>
        {button("Use rescan",()=>replace(result),true)}
        {button("Discard",()=>{setResult(undefined);setPhoto(entry.photoUri);setText([entry.smartText,entry.ocrText].join("\n"));setMessage("");})}
      </View>
    </View>}
    {canChoose && !result && button(manual?"Hide product entry":entry.manualPlu?"Edit product":"Choose product (PLU)",()=>setManual(!manual))}
    {manual && canChoose && !result && <>
      <View style={row}>{[...owners].map(([plu,owner])=>{
        const product=owner.issue?.code===plu?owner.issue:owner.outputs.find(p=>p.code===plu);
        return <View key={plu} style={{maxWidth:"100%"}}>{button(plu+" · "+product?.name,()=>choose(plu),plu===code)}</View>;
      })}</View>
      {!!recipe && <>
        <Text style={{color:c.muted}}>Unit price · BD/kg</Text>
        <View style={row}>{rates.map(rate=><View key={rate.id}>{button(formatMoney(rate.unitPriceFils),()=>setProfile(rate.id),profile===rate.id)}</View>)}</View>
        <TextInput accessibilityLabel="Weight in kilograms" value={weight} onChangeText={setWeight} keyboardType="decimal-pad"
          placeholder="Weight in kg" placeholderTextColor={c.muted} style={{color:c.ink,borderColor:c.line,borderWidth:1,padding:10,borderRadius:10,minHeight:46}}/>
        {calculated?.ok ? button("Confirm "+formatKg(calculated.grams)+" kg · "+formatMoney(calculated.printed)+" BD",useManual,true):
          <Text style={{color:c.amber}}>{!rates.length?"No active price":calculated?.reason}</Text>}
      </>}
    </>}
  </View>;
}
